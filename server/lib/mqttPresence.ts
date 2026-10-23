/**
 * MQTT → Firestore presence + state sync.
 * ESP publishes `{mqttTopic}/status` = online|offline and `{mqttTopic}/state` JSON.
 */
import mqtt from 'mqtt'
import { getAdminDb } from './firebaseAdmin'
import { isMqttConfigured, processPendingCommands } from './mqttBridge'

const STALE_MS = 90_000
const HEARTBEAT_CHECK_MS = 30_000
const COMMAND_FLUSH_MS = 2_000

function parseBrokerUrl(url: string) {
  const u = new URL(url)
  const protocol = u.protocol.replace(':', '') as 'mqtt' | 'mqtts' | string
  const port = u.port ? Number(u.port) : protocol === 'mqtts' ? 8883 : 1883
  return { host: u.hostname, port, protocol }
}

function baseTopicFromMessage(
  topic: string,
): { base: string; kind: 'status' | 'state'; boardStatus?: string } | null {
  if (topic.endsWith('/status')) {
    const base = topic.slice(0, -'/status'.length)
    // boards/{boardId}/status → whole board presence
    const parts = base.split('/')
    if (parts.length === 2 && parts[0] === 'boards') {
      return { base, kind: 'status', boardStatus: parts[1] }
    }
    return { base, kind: 'status' }
  }
  if (topic.endsWith('/state')) {
    return { base: topic.slice(0, -'/state'.length), kind: 'state' }
  }
  return null
}

async function findDevicesByMqttTopic(base: string) {
  const db = getAdminDb()
  const snap = await db.collection('devices').where('mqttTopic', '==', base).get()
  return snap.docs
}

async function findDevicesByBoardId(boardId: string) {
  const db = getAdminDb()
  const snap = await db.collection('devices').where('boardId', '==', boardId).get()
  return snap.docs
}

export async function applyMqttStatus(baseTopic: string, raw: string, boardId?: string) {
  const text = raw.trim().toLowerCase()
  const online = text === 'online' || text === '1' || text === 'true'
  const offline = text === 'offline' || text === '0' || text === 'false'
  if (!online && !offline) return

  const docs = boardId
    ? await findDevicesByBoardId(boardId)
    : await findDevicesByMqttTopic(baseTopic)
  if (!docs.length) return

  const t = Date.now()
  await Promise.all(
    docs.map((d) =>
      d.ref.update({
        status: online ? 'online' : 'offline',
        lastSeenAt: online ? t : (d.data()?.lastSeenAt ?? t),
        updatedAt: t,
      }),
    ),
  )
}

export async function applyMqttState(baseTopic: string, raw: string) {
  let patch: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    patch = parsed
  } catch {
    return
  }

  const docs = await findDevicesByMqttTopic(baseTopic)
  if (!docs.length) return

  const t = Date.now()
  await Promise.all(
    docs.map(async (d) => {
      const prev = (d.data()?.state as Record<string, unknown>) ?? {}
      const next = { ...prev }
      if (typeof patch.power === 'boolean') next.power = patch.power
      if (typeof patch.brightness === 'number') next.brightness = patch.brightness
      if (typeof patch.speed === 'number') next.speed = patch.speed
      if (typeof patch.temperature === 'number') next.temperature = patch.temperature
      await d.ref.update({
        state: next,
        status: 'online',
        lastSeenAt: t,
        updatedAt: t,
      })
    }),
  )
}

/** Devices that were online but stopped heartbeating → offline */
export async function markStaleDevicesOffline() {
  const db = getAdminDb()
  const snap = await db.collection('devices').where('status', '==', 'online').get()
  const t = Date.now()
  const updates: Promise<unknown>[] = []
  for (const d of snap.docs) {
    const last = Number(d.data()?.lastSeenAt ?? 0)
    if (!last || t - last > STALE_MS) {
      updates.push(d.ref.update({ status: 'offline', updatedAt: t }))
    }
  }
  if (updates.length) await Promise.all(updates)
  return updates.length
}

/** Boot: do not trust Firestore “online” until ESP speaks */
export async function markAllDevicesOffline() {
  const db = getAdminDb()
  const snap = await db.collection('devices').get()
  const t = Date.now()
  const batchSize = 400
  let n = 0
  for (let i = 0; i < snap.docs.length; i += batchSize) {
    const batch = db.batch()
    for (const d of snap.docs.slice(i, i + batchSize)) {
      if (d.data()?.status === 'online') {
        batch.update(d.ref, { status: 'offline', updatedAt: t })
        n += 1
      }
    }
    await batch.commit()
  }
  return n
}

let workerStarted = false

/**
 * Long-lived MQTT client: presence + state + periodic command flush.
 * Safe to call once from local-api or `npm run mqtt:worker`.
 */
export function startMqttWorker(): void {
  if (workerStarted) return
  if (!isMqttConfigured()) {
    console.warn('[mqtt-worker] skipped — MQTT or Firebase not configured')
    return
  }
  workerStarted = true

  const parsed = parseBrokerUrl(process.env.MQTT_BROKER_URL!)
  const client = mqtt.connect({
    host: parsed.host,
    port: parsed.port,
    protocol: parsed.protocol as 'mqtt' | 'mqtts',
    username: process.env.MQTT_USERNAME,
    password: process.env.MQTT_PASSWORD,
    rejectUnauthorized: parsed.protocol === 'mqtts',
    reconnectPeriod: 3_000,
    connectTimeout: 15_000,
  })

  client.on('connect', () => {
    console.log('[mqtt-worker] connected — subscribing boards/# and devices/#')
    client.subscribe(['boards/#', 'devices/#'], { qos: 1 }, (err) => {
      if (err) console.error('[mqtt-worker] subscribe', err.message)
    })
    void markAllDevicesOffline()
      .then((n) => {
        if (n) console.log(`[mqtt-worker] reset ${n} device(s) to offline until ESP heartbeat`)
      })
      .catch((e) => console.error('[mqtt-worker] reset', e))
  })

  client.on('message', (topic, payload) => {
    const parsedTopic = baseTopicFromMessage(topic)
    if (!parsedTopic) return
    const raw = payload.toString('utf8')
    void (async () => {
      try {
        if (parsedTopic.kind === 'status') {
          await applyMqttStatus(parsedTopic.base, raw, parsedTopic.boardStatus)
        } else await applyMqttState(parsedTopic.base, raw)
      } catch (e) {
        console.error('[mqtt-worker] message', topic, e)
      }
    })()
  })

  client.on('error', (err) => {
    console.error('[mqtt-worker]', err.message)
  })

  setInterval(() => {
    void markStaleDevicesOffline().catch(() => undefined)
  }, HEARTBEAT_CHECK_MS)

  setInterval(() => {
    void processPendingCommands(25).catch((e) =>
      console.error('[mqtt-worker] flush', e instanceof Error ? e.message : e),
    )
  }, COMMAND_FLUSH_MS)

  console.log('[mqtt-worker] starting…')
}
