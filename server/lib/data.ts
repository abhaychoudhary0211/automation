import { randomUUID } from 'node:crypto'
import { getAdminDb } from './firebaseAdmin'
import { requireAutomationAccess, requireDeviceAccess, requireHomeAccess } from './authorize'
import { writeActivityLog } from './activity'

function now() {
  return Date.now()
}

export async function listHomes(userId: string) {
  // Equality-only query (no composite index). Sort in memory by createdAt desc.
  const snap = await getAdminDb().collection('homes').where('ownerId', '==', userId).get()

  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
    .sort((a, b) => Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0))
}

export async function createHome(
  userId: string,
  data: { name: string; timezone: string; locationLabel?: string },
) {
  const t = now()
  const doc = {
    ownerId: userId,
    name: data.name,
    timezone: data.timezone,
    locationLabel: data.locationLabel ?? null,
    createdAt: t,
    updatedAt: t,
  }
  const ref = await getAdminDb().collection('homes').add(doc)
  await writeActivityLog({
    homeId: ref.id,
    ownerId: userId,
    type: 'home_created',
    message: `Created home “${data.name}”`,
  })
  return { id: ref.id, ...doc, locationLabel: data.locationLabel }
}

export async function listRooms(userId: string, homeId: string) {
  await requireHomeAccess(userId, homeId)
  const snap = await getAdminDb().collection('rooms').where('homeId', '==', homeId).get()
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
    .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
}

export async function createRoom(userId: string, homeId: string, name: string, order = 0) {
  await requireHomeAccess(userId, homeId)
  const t = now()
  const doc = { homeId, name, order, createdAt: t, updatedAt: t }
  const ref = await getAdminDb().collection('rooms').add(doc)
  await writeActivityLog({
    homeId,
    ownerId: userId,
    type: 'room_created',
    message: `Added room “${name}”`,
  })
  return { id: ref.id, ...doc }
}

export async function listDevices(userId: string, homeId: string) {
  await requireHomeAccess(userId, homeId)
  const snap = await getAdminDb().collection('devices').where('homeId', '==', homeId).get()
  const { effectiveDeviceStatus } = await import('./devicePresence')
  const t = now()
  const out: Record<string, unknown>[] = []

  for (const d of snap.docs) {
    const data = d.data() as Record<string, unknown>
    const status = effectiveDeviceStatus(data, t)
    if (String(data.status) === 'online' && status === 'offline') {
      // Persist so Offline sticks when ESP / mqtt-worker is down
      void d.ref.update({ status: 'offline', updatedAt: t }).catch(() => undefined)
    }
    out.push({ id: d.id, ...data, status })
  }
  return out
}

export async function createDevice(
  userId: string,
  homeId: string,
  data: { roomId: string; name: string; type: string; mqttTopic?: string },
) {
  await requireHomeAccess(userId, homeId)
  const t = now()
  // Doc id == Mosquitto username == ACL %u == topic devices/{id}
  const id = randomUUID()
  const mqttTopic =
    data.mqttTopic?.trim() ||
    `devices/${id}`
  const state = { power: false, brightness: 80, speed: 1, temperature: 22 }
  const doc = {
    homeId,
    roomId: data.roomId,
    name: data.name,
    type: data.type,
    // Online only after ESP publishes `{mqttTopic}/status` = online (mqtt-worker)
    status: 'offline',
    state,
    mqttTopic,
    lastSeenAt: null as number | null,
    createdAt: t,
    updatedAt: t,
  }
  await getAdminDb().collection('devices').doc(id).set(doc)
  await writeActivityLog({
    homeId,
    ownerId: userId,
    type: 'device_created',
    message: `Added device “${data.name}”`,
    meta: { deviceId: id, type: data.type },
  })
  return { id, ...doc }
}

export async function updateDeviceState(
  userId: string,
  deviceId: string,
  patch: Record<string, unknown>,
) {
  const device = await requireDeviceAccess(userId, deviceId)
  const t = now()
  const prevState = (device.state as Record<string, unknown>) ?? {}
  const nextState = { ...prevState, ...patch }

  // Do not bump lastSeenAt / status here — only MQTT presence means hardware is online
  await getAdminDb().collection('devices').doc(deviceId).update({
    state: nextState,
    updatedAt: t,
  })

  await getAdminDb().collection('deviceCommands').add({
    homeId: device.homeId,
    deviceId,
    ownerId: userId,
    mqttTopic: device.mqttTopic ?? null,
    payload: patch,
    status: 'pending',
    createdAt: t,
  })

  await writeActivityLog({
    homeId: String(device.homeId),
    ownerId: userId,
    type: 'device_updated',
    message: `Updated “${String(device.name ?? 'device')}”`,
    meta: { deviceId, patch },
  })

  const { kickMqttBridge } = await import('./mqttBridge')
  kickMqttBridge()

  return {
    id: deviceId,
    ...device,
    state: nextState,
    updatedAt: t,
  }
}

export async function listAutomations(userId: string, homeId: string) {
  await requireHomeAccess(userId, homeId)
  const snap = await getAdminDb().collection('automations').where('homeId', '==', homeId).get()
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

export async function setAutomationEnabled(userId: string, automationId: string, enabled: boolean) {
  const auto = await requireAutomationAccess(userId, automationId)
  const t = now()
  await getAdminDb().collection('automations').doc(automationId).update({ enabled, updatedAt: t })
  await writeActivityLog({
    homeId: String(auto.homeId),
    ownerId: userId,
    type: 'automation_updated',
    message: `${enabled ? 'Enabled' : 'Disabled'} “${String(auto.name ?? 'automation')}”`,
    meta: { automationId, enabled },
  })
  return { id: automationId, ...auto, enabled, updatedAt: t }
}

export async function listActivity(userId: string, homeId: string, limit = 50) {
  await requireHomeAccess(userId, homeId)
  // Avoid composite indexes: filter + sort in memory for modest activity volumes.
  const snap = await getAdminDb().collection('activityLogs').where('homeId', '==', homeId).get()
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
    .filter((row) => row.ownerId === userId)
    .sort((a, b) => Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0))
    .slice(0, limit)
}
