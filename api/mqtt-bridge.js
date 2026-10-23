/**
 * MQTT bridge — reads pending Firestore deviceCommands and publishes to the broker.
 *
 * Auth: Authorization: Bearer <MQTT_BRIDGE_TOKEN>  (required for POST)
 * GET: status only (no secrets returned)
 *
 * Env (server-only):
 *   MQTT_BROKER_URL      e.g. mqtts://xxxxx.s1.eu.hivemq.cloud:8883
 *   MQTT_USERNAME
 *   MQTT_PASSWORD
 *   MQTT_BRIDGE_TOKEN    shared secret for invoking this endpoint
 *   FIREBASE_SERVICE_ACCOUNT_JSON
 *
 * Do not claim ESP32 control works until broker + firmware are tested end-to-end.
 */

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

function mqttConfigured() {
  return Boolean(
    process.env.MQTT_BROKER_URL?.trim() &&
      process.env.MQTT_USERNAME?.trim() &&
      process.env.MQTT_PASSWORD?.trim() &&
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim(),
  )
}

function loadServiceAccount() {
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not set')
  if (
    (raw.startsWith("'") && raw.endsWith("'")) ||
    (raw.startsWith('"') && raw.endsWith('"'))
  ) {
    raw = raw.slice(1, -1)
  }
  const sa = JSON.parse(raw)
  if (typeof sa.private_key === 'string' && sa.private_key.includes('\\n')) {
    sa.private_key = sa.private_key.replace(/\\n/g, '\n')
  }
  return sa
}

function parseBrokerUrl(url) {
  const u = new URL(url)
  const protocol = u.protocol.replace(':', '') // mqtts | mqtt
  const port = u.port ? Number(u.port) : protocol === 'mqtts' ? 8883 : 1883
  return {
    host: u.hostname,
    port,
    protocol,
    path: u.pathname && u.pathname !== '/' ? u.pathname : undefined,
  }
}

function connectMqtt() {
  return new Promise(async (resolve, reject) => {
    const mqtt = await import('mqtt')
    const connect = mqtt.connect || mqtt.default?.connect
    if (!connect) {
      reject(new Error('mqtt package missing connect()'))
      return
    }

    const parsed = parseBrokerUrl(process.env.MQTT_BROKER_URL)
    const client = connect({
      host: parsed.host,
      port: parsed.port,
      protocol: parsed.protocol,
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

function publish(client, topic, payload) {
  return new Promise((resolve, reject) => {
    client.publish(topic, JSON.stringify(payload), { qos: 1 }, (err) => {
      if (err) reject(err)
      else resolve()
    })
  })
}

async function getDb() {
  const { cert, getApps, initializeApp } = await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  if (!getApps().length) {
    const sa = loadServiceAccount()
    initializeApp({
      credential: cert(sa),
      projectId: sa.project_id || process.env.VITE_FIREBASE_PROJECT_ID,
    })
  }
  return getFirestore()
}

async function processPendingCommands(limit = 25) {
  const db = await getDb()
  const snap = await db
    .collection('deviceCommands')
    .where('status', '==', 'pending')
    .limit(limit)
    .get()

  if (snap.empty) {
    return { processed: 0, sent: 0, failed: 0, results: [] }
  }

  const client = await connectMqtt()
  let sent = 0
  let failed = 0
  const results = []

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

function authorizeBridge(req) {
  // Vercel Cron invocations include this header (Hobby: once/day limit on free tier)
  const cron = req.headers?.['x-vercel-cron'] || req.headers?.['X-Vercel-Cron']
  if (cron === '1') return

  const token = process.env.MQTT_BRIDGE_TOKEN?.trim()
  if (!token) {
    const err = new Error('MQTT_BRIDGE_TOKEN is not set (required for manual POST)')
    err.status = 503
    throw err
  }
  const header = req.headers?.authorization || req.headers?.Authorization
  const auth = Array.isArray(header) ? header[0] : header
  if (auth !== `Bearer ${token}`) {
    const err = new Error('Unauthorized')
    err.status = 401
    throw err
  }
}

export default async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase()

  if (method === 'GET') {
    return send(res, 200, {
      service: 'nexus-mqtt-bridge',
      configured: mqttConfigured(),
      bridgeTokenSet: Boolean(process.env.MQTT_BRIDGE_TOKEN?.trim()),
      status: mqttConfigured() ? 'ready' : 'missing_env',
      message: mqttConfigured()
        ? 'POST with Authorization: Bearer <MQTT_BRIDGE_TOKEN> to flush pending deviceCommands.'
        : 'Set MQTT_BROKER_URL, MQTT_USERNAME, MQTT_PASSWORD, MQTT_BRIDGE_TOKEN, and FIREBASE_SERVICE_ACCOUNT_JSON.',
      note: 'ESP32 control is only verified after broker + firmware tests succeed.',
    })
  }

  if (method !== 'POST') {
    return send(res, 405, { error: 'Method not allowed' })
  }

  try {
    authorizeBridge(req)

    if (!mqttConfigured()) {
      return send(res, 503, {
        error: 'MQTT not configured',
        missing: [
          !process.env.MQTT_BROKER_URL && 'MQTT_BROKER_URL',
          !process.env.MQTT_USERNAME && 'MQTT_USERNAME',
          !process.env.MQTT_PASSWORD && 'MQTT_PASSWORD',
          !process.env.FIREBASE_SERVICE_ACCOUNT_JSON && 'FIREBASE_SERVICE_ACCOUNT_JSON',
        ].filter(Boolean),
      })
    }

    const summary = await processPendingCommands()
    return send(res, 200, {
      service: 'nexus-mqtt-bridge',
      ok: true,
      ...summary,
    })
  } catch (e) {
    const status = e && e.status ? Number(e.status) : 500
    const message = e instanceof Error ? e.message : 'Bridge failed'
    console.error('[mqtt-bridge]', message)
    return send(res, status, { error: message })
  }
}
