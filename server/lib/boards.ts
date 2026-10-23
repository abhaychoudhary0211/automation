/**
 * Owner-facing board provisioning for Zero Code / multi-relay ESP.
 *
 * Clerk JWT authenticates the owner. Mosquitto users are created via DynSec
 * (MQTT_DYNSEC_ADMIN_*) — never via bridge credentials or React.
 */
import { createHash, randomBytes } from 'node:crypto'
import { getAdminDb } from './firebaseAdmin'
import { requireHomeAccess, HttpError } from './authorize'
import { writeActivityLog } from './activity'
import {
  isDynsecConfigured,
  registerBoardMqttUser,
  revokeBoardMqttUser,
  resetBoardMqttPassword,
  sealBoardPassword,
  unsealBoardPassword,
} from './mosquittoDynsec.js'

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex')
}

export function boardTopic(boardId: string, switchId: string): string {
  return `boards/${boardId}/${switchId}`
}

export function boardStatusTopic(boardId: string): string {
  return `boards/${boardId}/status`
}

/**
 * Provision a physical board. Broker registration must succeed before Firestore
 * is marked provisioned.
 */
export async function provisionOwnerBoard(
  userId: string,
  input: {
    homeId: string
    deviceIds: string[]
    relayPins?: Record<string, number>
  },
) {
  const homeId = input.homeId.trim()
  const deviceIds = [...new Set(input.deviceIds.map((id) => id.trim()).filter(Boolean))]
  if (!homeId || deviceIds.length < 1) {
    throw new HttpError(400, 'homeId and at least one deviceId are required')
  }
  if (deviceIds.length > 8) {
    throw new HttpError(400, 'Max 8 relays per board')
  }
  if (!isDynsecConfigured()) {
    throw new HttpError(
      503,
      'MQTT Dynamic Security is not configured on the server (MQTT_DYNSEC_ADMIN_USERNAME/PASSWORD). See docs/MQTT_DYNSEC_MIGRATION.md',
    )
  }

  await requireHomeAccess(userId, homeId)

  const db = getAdminDb()
  const switches: { id: string; name: string; type: string; roomId: string; relayPin: number }[] =
    []

  for (const id of deviceIds) {
    const snap = await db.collection('devices').doc(id).get()
    if (!snap.exists) throw new HttpError(404, `Device not found: ${id}`)
    const data = snap.data() || {}
    if (String(data.homeId) !== homeId) {
      throw new HttpError(403, `Device ${id} is not in this home`)
    }
    const pin = Number(input.relayPins?.[id] ?? 12)
    if (!Number.isInteger(pin) || pin < 0 || pin > 39) {
      throw new HttpError(400, `Invalid relay GPIO for ${id}`)
    }
    switches.push({
      id,
      name: String(data.name || id),
      type: String(data.type || 'switch'),
      roomId: String(data.roomId || ''),
      relayPin: pin,
    })
  }

  const boardId = `nxb-${randomBytes(6).toString('hex')}`
  const mqttPassword = randomBytes(24).toString('base64url')
  const claimSecret = randomBytes(24).toString('base64url')
  const t = Date.now()
  const boardRef = db.collection('boards').doc(boardId)

  // Pending until broker confirms
  await boardRef.set({
    boardId,
    homeId,
    ownerId: userId,
    mqttUsername: boardId,
    mqttPasswordHash: hashSecret(mqttPassword),
    mqttPasswordSealed: sealBoardPassword(mqttPassword),
    claimSecretHash: hashSecret(claimSecret),
    switchIds: switches.map((s) => s.id),
    status: 'pending_broker',
    createdAt: t,
    updatedAt: t,
  })

  try {
    await registerBoardMqttUser(boardId, mqttPassword)
  } catch (e) {
    await boardRef.update({
      status: 'broker_failed',
      brokerError: e instanceof Error ? e.message : String(e),
      updatedAt: Date.now(),
    })
    try {
      await revokeBoardMqttUser(boardId)
    } catch {
      /* best-effort cleanup */
    }
    throw new HttpError(
      502,
      `Mosquitto DynSec registration failed: ${e instanceof Error ? e.message : String(e)}`,
    )
  }

  await db
    .collection('productDevices')
    .doc(boardId)
    .set({
      deviceId: boardId,
      claimSecretHash: hashSecret(claimSecret),
      mqttUsername: boardId,
      mqttTopic: `boards/${boardId}`,
      model: 'nexus-board-multi',
      relayPins: switches.map((s) => s.relayPin),
      switchIds: switches.map((s) => s.id),
      status: 'claimed',
      homeId,
      ownerId: userId,
      linkedDeviceDocId: switches[0]?.id ?? null,
      createdAt: t,
      updatedAt: t,
      claimedAt: t,
    })

  const relays: {
    switchId: string
    name: string
    type: string
    relayPin: number
    mqttTopic: string
  }[] = []

  for (const sw of switches) {
    const mqttTopic = boardTopic(boardId, sw.id)
    await db.collection('devices').doc(sw.id).update({
      mqttTopic,
      boardId,
      updatedAt: t,
    })
    relays.push({
      switchId: sw.id,
      name: sw.name,
      type: sw.type,
      relayPin: sw.relayPin,
      mqttTopic,
    })
  }

  await boardRef.update({
    status: 'provisioned',
    brokerError: null,
    updatedAt: Date.now(),
  })

  await writeActivityLog({
    homeId,
    ownerId: userId,
    type: 'device_updated',
    message: `Provisioned board ${boardId} (${switches.length} relay${switches.length === 1 ? '' : 's'}) via DynSec`,
    meta: { boardId, switchIds: switches.map((s) => s.id) },
  })

  return {
    boardId,
    mqttUsername: boardId,
    mqttPassword,
    claimSecret,
    boardStatusTopic: boardStatusTopic(boardId),
    relays,
    mosquitto: {
      note: 'Board MQTT user registered automatically via Dynamic Security (no mosquitto_passwd).',
      autoProvisioned: true,
    },
  }
}

/** Disable + delete Mosquitto client/role; mark board revoked. */
export async function revokeOwnerBoard(userId: string, boardId: string) {
  const id = boardId.trim()
  if (!id) throw new HttpError(400, 'boardId required')
  const db = getAdminDb()
  const ref = db.collection('boards').doc(id)
  const snap = await ref.get()
  if (!snap.exists) throw new HttpError(404, 'Board not found')
  const data = snap.data() || {}
  if (String(data.ownerId) !== userId) throw new HttpError(403, 'Not your board')

  await revokeBoardMqttUser(id)
  await ref.update({ status: 'revoked', updatedAt: Date.now(), mqttPasswordSealed: null })
  return { boardId: id, status: 'revoked' }
}

/** Rotate MQTT password on broker + return plaintext once for re-flash. */
export async function resetOwnerBoardCredentials(userId: string, boardId: string) {
  const id = boardId.trim()
  if (!id) throw new HttpError(400, 'boardId required')
  const db = getAdminDb()
  const ref = db.collection('boards').doc(id)
  const snap = await ref.get()
  if (!snap.exists) throw new HttpError(404, 'Board not found')
  const data = snap.data() || {}
  if (String(data.ownerId) !== userId) throw new HttpError(403, 'Not your board')
  if (String(data.status) === 'revoked') throw new HttpError(409, 'Board is revoked')

  const mqttPassword = randomBytes(24).toString('base64url')
  await resetBoardMqttPassword(id, mqttPassword)
  await ref.update({
    mqttPasswordHash: hashSecret(mqttPassword),
    mqttPasswordSealed: sealBoardPassword(mqttPassword),
    status: 'provisioned',
    updatedAt: Date.now(),
  })
  return {
    boardId: id,
    mqttUsername: id,
    mqttPassword,
    note: 'Flash a new Zero Code sketch with this password (or re-run provision).',
  }
}

/** Recover sealed password for re-download (owner only). */
export async function revealOwnerBoardPassword(userId: string, boardId: string) {
  const id = boardId.trim()
  const db = getAdminDb()
  const snap = await db.collection('boards').doc(id).get()
  if (!snap.exists) throw new HttpError(404, 'Board not found')
  const data = snap.data() || {}
  if (String(data.ownerId) !== userId) throw new HttpError(403, 'Not your board')
  const sealed = data.mqttPasswordSealed
  const pass = typeof sealed === 'string' ? unsealBoardPassword(sealed) : null
  if (!pass) {
    throw new HttpError(
      404,
      'Password not recoverable — run credential reset or re-provision (MQTT_BOARD_CREDENTIALS_KEY required to seal).',
    )
  }
  return { boardId: id, mqttUsername: id, mqttPassword: pass }
}
