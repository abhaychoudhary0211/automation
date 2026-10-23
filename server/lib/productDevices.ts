/**
 * Commercial product registry + owner claim.
 *
 * Factory (FACTORY_PROVISION_TOKEN):
 *   POST /api/factory/devices  — register deviceId, claimSecret, mqttUsername
 *   (MQTT password is set only in Mosquitto + burned into flash — not stored here.)
 *
 * Owner (Clerk JWT):
 *   POST /api/devices/claim — verify claim secret, attach device to home/room
 *
 * SoftAP portal must never receive MQTT or claim secrets.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { getAdminDb } from './firebaseAdmin'
import { requireHomeAccess, HttpError } from './authorize'
import { writeActivityLog } from './activity'

export type ProductDeviceStatus = 'unclaimed' | 'claimed'

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex')
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  return timingSafeEqual(ba, bb)
}

export function assertFactoryToken(authHeader?: string): void {
  const token = process.env.FACTORY_PROVISION_TOKEN?.trim()
  if (!token) {
    throw new HttpError(503, 'FACTORY_PROVISION_TOKEN is not set')
  }
  if (authHeader !== `Bearer ${token}`) {
    throw new HttpError(401, 'Unauthorized')
  }
}

/** Register a manufactured unit before flash / boxing. */
export async function provisionProductDevice(input: {
  deviceId: string
  claimSecret: string
  mqttUsername?: string
  model?: string
  relayPins?: number[]
}) {
  const deviceId = input.deviceId.trim()
  const claimSecret = input.claimSecret.trim()
  if (!deviceId || deviceId.length < 6) {
    throw new HttpError(400, 'deviceId is required (min 6 chars)')
  }
  if (claimSecret.length < 16) {
    throw new HttpError(400, 'claimSecret must be at least 16 characters')
  }

  const db = getAdminDb()
  const ref = db.collection('productDevices').doc(deviceId)
  const existing = await ref.get()
  if (existing.exists) {
    throw new HttpError(409, 'deviceId already provisioned')
  }

  const t = Date.now()
  const mqttUsername = (input.mqttUsername?.trim() || deviceId)
  const doc = {
    deviceId,
    claimSecretHash: hashSecret(claimSecret),
    mqttUsername,
    mqttTopic: `devices/${deviceId}`,
    model: input.model?.trim() || 'nexus-relay-1',
    relayPins: input.relayPins?.length ? input.relayPins : [26],
    status: 'unclaimed' as ProductDeviceStatus,
    homeId: null as string | null,
    ownerId: null as string | null,
    linkedDeviceDocId: null as string | null,
    createdAt: t,
    updatedAt: t,
  }
  await ref.set(doc)

  // QR payload for the box (factory prints this — not returned to SoftAP)
  const claimQr = `https://automation-nexus.vercel.app/app/devices?claim=${encodeURIComponent(deviceId)}&secret=${encodeURIComponent(claimSecret)}`

  return {
    deviceId,
    mqttUsername,
    mqttTopic: doc.mqttTopic,
    claimQr,
    note: 'Create Mosquitto user with the same mqttUsername and a strong password; burn that password into firmware MQTT_PASS. Store claimSecret only for QR printing, then discard.',
  }
}

/** Generate random ids/secrets for factory tooling. */
export function generateFactoryIdentity() {
  const deviceId = `nx-${randomBytes(6).toString('hex')}`
  const claimSecret = randomBytes(24).toString('base64url')
  const mqttPassword = randomBytes(24).toString('base64url')
  return { deviceId, claimSecret, mqttUsername: deviceId, mqttPassword }
}

/**
 * Owner claims a boxed product into their home.
 * Creates a `devices` doc with mqttTopic = devices/{deviceId}.
 */
export async function claimProductDevice(
  userId: string,
  input: {
    deviceId: string
    claimSecret: string
    homeId: string
    roomId: string
    name?: string
    type?: string
  },
) {
  const deviceId = input.deviceId.trim()
  const claimSecret = input.claimSecret.trim()
  if (!deviceId || !claimSecret) {
    throw new HttpError(400, 'deviceId and claimSecret are required')
  }

  await requireHomeAccess(userId, input.homeId)

  const db = getAdminDb()
  const pref = db.collection('productDevices').doc(deviceId)
  const snap = await pref.get()
  if (!snap.exists) {
    throw new HttpError(404, 'Unknown device — check the QR code')
  }
  const product = snap.data() as Record<string, unknown>
  if (product.status === 'claimed') {
    throw new HttpError(409, 'Device already claimed')
  }

  const expected = String(product.claimSecretHash || '')
  const actual = hashSecret(claimSecret)
  if (!expected || !timingSafeEqualHex(expected, actual)) {
    throw new HttpError(403, 'Invalid claim secret')
  }

  const rooms = await db.collection('rooms').doc(input.roomId).get()
  if (!rooms.exists || String(rooms.data()?.homeId) !== input.homeId) {
    throw new HttpError(400, 'roomId does not belong to this home')
  }

  const t = Date.now()
  const mqttTopic = String(product.mqttTopic || `devices/${deviceId}`)
  const name = input.name?.trim() || `Device ${deviceId.slice(-6)}`
  const type = input.type?.trim() || 'switch'

  const deviceDoc = {
    homeId: input.homeId,
    roomId: input.roomId,
    name,
    type,
    status: 'offline',
    state: { power: false },
    mqttTopic,
    productDeviceId: deviceId,
    lastSeenAt: null,
    createdAt: t,
    updatedAt: t,
  }
  const dref = await db.collection('devices').add(deviceDoc)

  await pref.update({
    status: 'claimed',
    homeId: input.homeId,
    ownerId: userId,
    linkedDeviceDocId: dref.id,
    claimedAt: t,
    updatedAt: t,
    // Invalidate reuse: rotate hash to random (one-time claim)
    claimSecretHash: hashSecret(randomBytes(32).toString('hex')),
  })

  await writeActivityLog({
    homeId: input.homeId,
    ownerId: userId,
    type: 'device_created',
    message: `Claimed product “${name}” (${deviceId})`,
    meta: { deviceId: dref.id, productDeviceId: deviceId },
  })

  return { id: dref.id, ...deviceDoc }
}
