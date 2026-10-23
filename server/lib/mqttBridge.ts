/**
 * Flush pending Firestore deviceCommands → MQTT broker.
 * Used by local API and can be POSTed with MQTT_BRIDGE_TOKEN.
 */
import mqtt from 'mqtt'
import { getAdminDb } from './firebaseAdmin'
import { hasServiceAccountConfig } from './env'

export function isMqttConfigured(): boolean {
  return Boolean(
    process.env.MQTT_BROKER_URL?.trim() &&
      process.env.MQTT_USERNAME?.trim() &&
      process.env.MQTT_PASSWORD?.trim() &&
      hasServiceAccountConfig(),
  )
}

function parseBrokerUrl(url: string) {
  const u = new URL(url)
  const protocol = u.protocol.replace(':', '') as 'mqtt' | 'mqtts' | string
  const port = u.port ? Number(u.port) : protocol === 'mqtts' ? 8883 : 1883
  return { host: u.hostname, port, protocol }
}

function connectMqtt(): Promise<mqtt.MqttClient> {
  return new Promise((resolve, reject) => {
    const parsed = parseBrokerUrl(process.env.MQTT_BROKER_URL!)
    const client = mqtt.connect({
      host: parsed.host,
      port: parsed.port,
      protocol: parsed.protocol as 'mqtt' | 'mqtts',
      username: process.env.MQTT_USERNAME,
      password: process.env.MQTT_PASSWORD,
      rejectUnauthorized: parsed.protocol === 'mqtts',
      connectTimeout: 10_000,
      reconnectPeriod: 0,
    })

    const timer = setTimeout(() => {
      client.end(true)
      reject(new Error('MQTT connect timeout'))
    }, 12_000)

    client.once('connect', () => {
      clearTimeout(timer)
      resolve(client)
    })
    client.once('error', (err) => {
      clearTimeout(timer)
      try {
        client.end(true)
      } catch {
        /* ignore */
      }
      reject(err)
    })
  })
}

function publish(
  client: mqtt.MqttClient,
  topic: string,
  payload: unknown,
): Promise<void> {
  return new Promise((resolve, reject) => {
    client.publish(topic, JSON.stringify(payload), { qos: 1 }, (err) => {
      if (err) reject(err)
      else resolve()
    })
  })
}

export async function processPendingCommands(limit = 25) {
  const db = getAdminDb()
  const snap = await db
    .collection('deviceCommands')
    .where('status', '==', 'pending')
    .limit(limit)
    .get()

  if (snap.empty) {
    return { processed: 0, sent: 0, failed: 0, results: [] as unknown[] }
  }

  const client = await connectMqtt()
  let sent = 0
  let failed = 0
  const results: unknown[] = []

  try {
    for (const doc of snap.docs) {
      const data = doc.data() || {}
      const baseTopic = data.mqttTopic
      if (!baseTopic) {
        await doc.ref.update({
          status: 'failed',
          error: 'missing mqttTopic',
          processedAt: Date.now(),
        })
        failed += 1
        results.push({ id: doc.id, status: 'failed', error: 'missing mqttTopic' })
        continue
      }

      const topic = String(baseTopic).endsWith('/set')
        ? String(baseTopic)
        : `${baseTopic}/set`

      try {
        await publish(client, topic, data.payload ?? {})
        await doc.ref.update({
          status: 'sent',
          processedAt: Date.now(),
          publishedTopic: topic,
        })
        sent += 1
        results.push({ id: doc.id, status: 'sent', topic })
      } catch (e) {
        const message = e instanceof Error ? e.message : 'publish failed'
        await doc.ref.update({
          status: 'failed',
          error: message,
          processedAt: Date.now(),
        })
        failed += 1
        results.push({ id: doc.id, status: 'failed', error: message })
      }
    }
  } finally {
    try {
      client.end(true)
    } catch {
      /* ignore */
    }
  }

  return { processed: snap.size, sent, failed, results }
}

/** Fire-and-forget flush (after device toggle). */
export function kickMqttBridge(): void {
  const token = process.env.MQTT_BRIDGE_TOKEN?.trim()
  const broker = process.env.MQTT_BROKER_URL?.trim()
  if (!token || !broker) return

  const host = process.env.APP_BASE_URL || 'http://127.0.0.1:8787'
  void fetch(`${host}/api/mqtt-bridge`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  }).catch(() => {
    /* bridge may be busy; manual POST can retry */
  })
}

export function mqttBridgeStatusBody() {
  const configured = isMqttConfigured()
  return {
    service: 'nexus-mqtt-bridge',
    configured,
    bridgeTokenSet: Boolean(process.env.MQTT_BRIDGE_TOKEN?.trim()),
    status: configured ? 'ready' : 'missing_env',
    message: configured
      ? 'POST with Authorization: Bearer <MQTT_BRIDGE_TOKEN> to flush pending deviceCommands.'
      : 'Set MQTT_BROKER_URL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_BRIDGE_TOKEN, and Firebase service account.',
    note: 'ESP32 control is only verified after broker + firmware tests succeed.',
  }
}

export function assertBridgeToken(authHeader?: string): void {
  const token = process.env.MQTT_BRIDGE_TOKEN?.trim()
  if (!token) {
    const err = new Error('MQTT_BRIDGE_TOKEN is not set (required for manual POST)') as Error & {
      status: number
    }
    err.status = 503
    throw err
  }
  if (authHeader !== `Bearer ${token}`) {
    const err = new Error('Unauthorized') as Error & { status: number }
    err.status = 401
    throw err
  }
}
