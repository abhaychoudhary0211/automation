/**
 * Owner-facing board provisioning for Zero Code / multi-relay ESP.
 *
 * - APP_KEY / platform Clerk JWT authenticate the owner (not Mosquitto).
 * - Each physical ESP gets boardId = Mosquitto username + ACL boards/%u/#.
 * - Each dashboard switch keeps its Firestore id; mqttTopic becomes
 *   boards/{boardId}/{switchId} so one board can drive many relays.
 * - MQTT password is returned once over HTTPS; only a hash is stored.
 */
import { createHash, randomBytes } from 'node:crypto'
import { getAdminDb } from './firebaseAdmin'
import { requireHomeAccess, HttpError } from './authorize'
import { writeActivityLog } from './activity'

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
 * Provision (or re-provision) a physical board bound to existing switch devices.
 * Does not create Mosquitto users (ops runs mosquitto_passwd -b — never -c).
 */
export async function provisionOwnerBoard(
  userId: string,
  input: {
    homeId: string
    deviceIds: string[]
    /** Optional GPIO per device id */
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
  await boardRef.set({
    boardId,
    homeId,
    ownerId: userId,
    mqttUsername: boardId,
    mqttPasswordHash: hashSecret(mqttPassword),
    claimSecretHash: hashSecret(claimSecret),
    switchIds: switches.map((s) => s.id),
    status: 'provisioned',
    createdAt: t,
    updatedAt: t,
  })

  // Also register under productDevices so existing Claim QR flow can resolve the board id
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

  await writeActivityLog({
    homeId,
    ownerId: userId,
    type: 'device_updated',
    message: `Provisioned board ${boardId} (${switches.length} relay${switches.length === 1 ? '' : 's'})`,
    meta: { boardId, switchIds: switches.map((s) => s.id) },
  })

  return {
    boardId,
    mqttUsername: boardId,
    /** Plaintext once — flash into firmware; create Mosquitto user with same values */
    mqttPassword,
    claimSecret,
    boardStatusTopic: boardStatusTopic(boardId),
    relays,
    mosquitto: {
      note: 'On the VPS, add this user without wiping others (do not use -c):',
      commandHint: `mosquitto_passwd -b /path/to/passwd ${boardId} '<mqttPassword from this response>'`,
    },
  }
}
