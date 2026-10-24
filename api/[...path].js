/**
 * Single Vercel serverless entry for authenticated data APIs.
 * Heavy deps are dynamically imported inside the handler so boot never crashes
 * before we can return JSON (unlike static imports of firebase-admin / clerk).
 *
 * Routes: /api/homes, /api/rooms, /api/devices (+ provisionBoard / revokeBoard /
 *         resetBoardCredentials query flags), /api/devices/claim,
 *         /api/factory/identity, /api/factory/devices,
 *         /api/automations, /api/activity
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

/** Return the bridge outcome for a specific command ID. */
async function kickMqttBridge(commandId) {
  const token = process.env.MQTT_BRIDGE_TOKEN?.trim()
  const broker = process.env.MQTT_BROKER_URL?.trim()
  if (!token || !broker) return { status: 'unconfirmed' }

  const host = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : process.env.APP_BASE_URL || 'http://127.0.0.1:8787'

  try {
    const response = await fetch(`${host}/api/mqtt-bridge`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    })

    let body = null
    try {
      body = await response.json()
    } catch {
      /* A non-JSON bridge response cannot confirm command processing. */
    }

    if (!response.ok) return { status: 'unconfirmed' }

    const result = Array.isArray(body?.results)
      ? body.results.find((item) => item?.id === commandId)
      : null

    if (!result) return { status: 'not_processed' }
    if (result.status === 'sent') {
      return {
        status: 'sent',
        topic: typeof result.topic === 'string' ? result.topic : '',
      }
    }
    if (result.status === 'failed') return { status: 'failed' }

    return { status: 'unconfirmed' }
  } catch {
    return { status: 'unconfirmed' }
  }
}
function getPathSegments(req) {
  const raw = req.query?.path
  if (Array.isArray(raw)) return raw.map(String)
  if (typeof raw === 'string' && raw.length) return raw.split('/').filter(Boolean)
  const urlPath = String(req.url || '').split('?')[0]
  return urlPath
    .replace(/^\/api\/?/, '')
    .split('/')
    .filter(Boolean)
}

function loadServiceAccount() {
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
  if (!raw) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not set')
  }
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
  if (!sa.client_email || !sa.private_key) {
    throw new Error('Service account JSON must include client_email and private_key')
  }
  return sa
}

let cachedDb = null

async function getDb() {
  if (cachedDb) return cachedDb
  const { cert, getApps, initializeApp } = await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  if (!getApps().length) {
    const sa = loadServiceAccount()
    initializeApp({
      credential: cert(sa),
      projectId: sa.project_id || process.env.VITE_FIREBASE_PROJECT_ID,
    })
  }
  cachedDb = getFirestore()
  return cachedDb
}

async function requireUser(req) {
  const header = req.headers?.authorization || req.headers?.Authorization
  const auth = Array.isArray(header) ? header[0] : header
  if (!auth?.startsWith('Bearer ')) {
    const err = new Error('Missing or invalid Authorization header')
    err.status = 401
    throw err
  }
  const token = auth.slice('Bearer '.length).trim()
  const { verifyToken } = await import('@clerk/backend')
  const authorizedParties = [
    process.env.CLERK_AUTHORIZED_PARTY,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
    'https://automation-nexus.vercel.app',
    'http://localhost:5173',
  ].filter(Boolean)

  try {
    const payload = await verifyToken(token, {
      secretKey: process.env.CLERK_SECRET_KEY,
      authorizedParties,
    })
    if (!payload.sub) {
      const err = new Error('Token missing subject')
      err.status = 401
      throw err
    }
    return payload.sub
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Unauthorized'
    const err = new Error(
      /server error has occurred/i.test(msg)
        ? 'Clerk could not verify the session. Check CLERK_SECRET_KEY and Clerk Domains for this Vercel URL.'
        : msg,
    )
    err.status = 401
    throw err
  }
}

async function requireHomeAccess(db, userId, homeId) {
  const snap = await db.collection('homes').doc(homeId).get()
  if (!snap.exists) {
    const err = new Error('Home not found')
    err.status = 404
    throw err
  }
  const data = snap.data() || {}
  if (data.ownerId !== userId) {
    const err = new Error('Forbidden: you do not own this home')
    err.status = 403
    throw err
  }
  return { id: snap.id, ...data }
}

async function writeActivity(db, input) {
  await db.collection('activityLogs').add({
    homeId: input.homeId,
    ownerId: input.ownerId,
    type: input.type,
    message: input.message,
    meta: input.meta ?? null,
    createdAt: Date.now(),
  })
}

function readBody(req) {
  if (req.body == null) return {}
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body)
    } catch {
      return {}
    }
  }
  return req.body
}

function hashSecret(secret) {
  return createHash('sha256').update(String(secret), 'utf8').digest('hex')
}

function timingSafeEqualHex(a, b) {
  const ba = Buffer.from(String(a), 'utf8')
  const bb = Buffer.from(String(b), 'utf8')
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

function assertFactoryToken(req) {
  const token = process.env.FACTORY_PROVISION_TOKEN?.trim()
  if (!token) {
    const err = new Error('FACTORY_PROVISION_TOKEN is not set')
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
  try {
    const method = (req.method || 'GET').toUpperCase()
    const parts = getPathSegments(req)
    const [resource, id] = parts
    const body = readBody(req)
    const q = (key) => {
      const v = req.query?.[key]
      return Array.isArray(v) ? v[0] : v
    }

    // Factory routes — Bearer FACTORY_PROVISION_TOKEN (no Clerk)
    if (resource === 'factory') {
      assertFactoryToken(req)
      if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
        return send(res, 503, { error: 'Server not configured', missing: ['FIREBASE_SERVICE_ACCOUNT_JSON'] })
      }
      const db = await getDb()
      if (id === 'identity' && method === 'POST') {
        const deviceId = `nx-${randomBytes(6).toString('hex')}`
        const claimSecret = randomBytes(24).toString('base64url')
        const mqttPassword = randomBytes(24).toString('base64url')
        return send(res, 200, {
          identity: { deviceId, claimSecret, mqttUsername: deviceId, mqttPassword },
        })
      }
      if (id === 'devices' && method === 'POST') {
        const deviceId = String(body.deviceId || '').trim()
        const claimSecret = String(body.claimSecret || '').trim()
        if (!deviceId || claimSecret.length < 16) {
          return send(res, 400, { error: 'deviceId and claimSecret (min 16) required' })
        }
        const ref = db.collection('productDevices').doc(deviceId)
        if ((await ref.get()).exists) {
          return send(res, 409, { error: 'deviceId already provisioned' })
        }
        const t = Date.now()
        const mqttUsername = String(body.mqttUsername || deviceId).trim()
        await ref.set({
          deviceId,
          claimSecretHash: hashSecret(claimSecret),
          mqttUsername,
          mqttTopic: `devices/${deviceId}`,
          model: String(body.model || 'nexus-relay-1'),
          relayPins: Array.isArray(body.relayPins) ? body.relayPins : [26],
          status: 'unclaimed',
          homeId: null,
          ownerId: null,
          linkedDeviceDocId: null,
          createdAt: t,
          updatedAt: t,
        })
        return send(res, 201, {
          product: {
            deviceId,
            mqttUsername,
            mqttTopic: `devices/${deviceId}`,
            claimQr: `https://automation-nexus.vercel.app/app/devices?claim=${encodeURIComponent(deviceId)}&secret=${encodeURIComponent(claimSecret)}`,
            note: 'Create Mosquitto user=mqttUsername with a strong password; burn into firmware. Do not store MQTT password in Firestore.',
          },
        })
      }
      return send(res, 404, { error: 'Not found' })
    }

    if (!process.env.CLERK_SECRET_KEY?.trim()) {
      return send(res, 503, {
        error: 'Server not configured',
        missing: ['CLERK_SECRET_KEY'],
      })
    }
    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
      return send(res, 503, {
        error: 'Server not configured',
        missing: ['FIREBASE_SERVICE_ACCOUNT_JSON'],
      })
    }

    const userId = await requireUser(req)
    const db = await getDb()

    // /api/homes
    if (resource === 'homes' && !id) {
      if (method === 'GET') {
        const snap = await db.collection('homes').where('ownerId', '==', userId).get()
        const homes = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
        return send(res, 200, { homes })
      }
      if (method === 'POST') {
        if (!body.name?.trim()) return send(res, 400, { error: 'name is required' })
        const t = Date.now()
        const doc = {
          ownerId: userId,
          name: String(body.name).trim(),
          timezone: String(body.timezone || 'UTC').trim() || 'UTC',
          locationLabel: body.locationLabel ? String(body.locationLabel).trim() : null,
          createdAt: t,
          updatedAt: t,
        }
        const ref = await db.collection('homes').add(doc)
        await writeActivity(db, {
          homeId: ref.id,
          ownerId: userId,
          type: 'home_created',
          message: `Created home “${doc.name}”`,
        })
        return send(res, 201, {
          home: { id: ref.id, ...doc, locationLabel: doc.locationLabel || undefined },
        })
      }
      return send(res, 405, { error: 'Method not allowed' })
    }

    // /api/rooms?homeId=
    if (resource === 'rooms' && !id) {
      const homeId = q('homeId')
      if (!homeId) return send(res, 400, { error: 'homeId is required' })
      await requireHomeAccess(db, userId, homeId)
      if (method === 'GET') {
        const snap = await db.collection('rooms').where('homeId', '==', homeId).get()
        const rooms = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
        return send(res, 200, { rooms })
      }
      if (method === 'POST') {
        if (!body.name?.trim()) return send(res, 400, { error: 'name is required' })
        const t = Date.now()
        const doc = {
          homeId,
          name: String(body.name).trim(),
          order: Number(body.order || 0),
          createdAt: t,
          updatedAt: t,
        }
        const ref = await db.collection('rooms').add(doc)
        await writeActivity(db, {
          homeId,
          ownerId: userId,
          type: 'room_created',
          message: `Added room “${doc.name}”`,
        })
        return send(res, 201, { room: { id: ref.id, ...doc } })
      }
      return send(res, 405, { error: 'Method not allowed' })
    }

    // /api/devices  (GET/POST ?homeId=), PATCH ?id=, POST claim, POST ?provisionBoard=1
    if (resource === 'devices') {
      // Zero Code board provision (query flag — avoids nested /api/boards 404 on Vite+Vercel)
      if (
        method === 'POST' &&
        !id &&
        (q('provisionBoard') === '1' || q('provisionBoard') === 'true')
      ) {
        const homeId = String(body.homeId || '').trim()
        const deviceIds = Array.isArray(body.deviceIds)
          ? [...new Set(body.deviceIds.map((x) => String(x || '').trim()).filter(Boolean))]
          : []
        const relayPins = body.relayPins && typeof body.relayPins === 'object' ? body.relayPins : {}
        if (!homeId || !deviceIds.length) {
          return send(res, 400, { error: 'homeId and deviceIds[] are required' })
        }
        if (deviceIds.length > 8) return send(res, 400, { error: 'Max 8 relays per board' })
        await requireHomeAccess(db, userId, homeId)

        const {
          isDynsecConfigured,
          registerBoardMqttUser,
          revokeBoardMqttUser,
          sealBoardPassword,
        } = await import('../server/lib/mosquittoDynsec.js')
        if (!isDynsecConfigured()) {
          return send(res, 503, {
            error:
              'MQTT Dynamic Security is not configured (MQTT_DYNSEC_ADMIN_USERNAME/PASSWORD). See docs/MQTT_DYNSEC_MIGRATION.md',
          })
        }

        const switches = []
        for (const did of deviceIds) {
          const snap = await db.collection('devices').doc(did).get()
          if (!snap.exists) return send(res, 404, { error: `Device not found: ${did}` })
          const data = snap.data() || {}
          if (String(data.homeId) !== homeId) {
            return send(res, 403, { error: `Device ${did} is not in this home` })
          }
          const pin = Number(relayPins[did] ?? 12)
          if (!Number.isInteger(pin) || pin < 0 || pin > 39) {
            return send(res, 400, { error: `Invalid relay GPIO for ${did}` })
          }
          switches.push({
            id: did,
            name: String(data.name || did),
            type: String(data.type || 'switch'),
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
            /* best-effort */
          }
          return send(res, 502, {
            error: `Mosquitto DynSec registration failed: ${
              e instanceof Error ? e.message : String(e)
            }`,
          })
        }

        await db.collection('productDevices').doc(boardId).set({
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
          linkedDeviceDocId: switches[0]?.id || null,
          createdAt: t,
          updatedAt: t,
          claimedAt: t,
        })

        const relays = []
        for (const sw of switches) {
          const mqttTopic = `boards/${boardId}/${sw.id}`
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

        await writeActivity(db, {
          homeId,
          ownerId: userId,
          type: 'device_updated',
          message: `Provisioned board ${boardId} (${switches.length} relays) via DynSec`,
          meta: { boardId, switchIds: switches.map((s) => s.id) },
        })

        return send(res, 201, {
          board: {
            boardId,
            mqttUsername: boardId,
            mqttPassword,
            claimSecret,
            boardStatusTopic: `boards/${boardId}/status`,
            relays,
            mosquitto: {
              note: 'Board MQTT user registered automatically via Dynamic Security (no mosquitto_passwd).',
              autoProvisioned: true,
            },
          },
        })
      }

      // Queue a Wi-Fi-only reset for an owned, recently online ESP32 board.
      if (
        method === 'POST' &&
        !id &&
        (q('resetBoardWifi') === '1' || q('resetBoardWifi') === 'true')
      ) {
        const boardId = String(body.boardId || '').trim()
        const requestedHomeId = String(body.homeId || '').trim()

        if (!/^nxb-[a-f0-9]{12}$/i.test(boardId)) {
          return send(res, 400, { error: 'Invalid boardId' })
        }
        if (!requestedHomeId) {
          return send(res, 400, { error: 'homeId is required' })
        }

        const missingMqttEnv = [
          'MQTT_BROKER_URL',
          'MQTT_USERNAME',
          'MQTT_PASSWORD',
          'MQTT_BRIDGE_TOKEN',
        ].filter((name) => !process.env[name]?.trim())

        if (missingMqttEnv.length) {
          return send(res, 503, {
            error: 'MQTT bridge is not configured',
            missing: missingMqttEnv,
          })
        }

        const boardRef = db.collection('boards').doc(boardId)
        const boardSnap = await boardRef.get()
        if (!boardSnap.exists) {
          return send(res, 404, { error: 'Board not found' })
        }

        const board = boardSnap.data() || {}
        if (String(board.ownerId || '') !== userId) {
          return send(res, 403, { error: 'Not your board' })
        }
        if (String(board.homeId || '') !== requestedHomeId) {
          return send(res, 403, { error: 'Board does not belong to the selected home' })
        }
        if (board.status === 'revoked') {
          return send(res, 409, { error: 'Board MQTT access has been revoked' })
        }

        await requireHomeAccess(db, userId, requestedHomeId)

        const boardDevices = await db
          .collection('devices')
          .where('boardId', '==', boardId)
          .get()

        const now = Date.now()
        const recentlyOnline = boardDevices.docs.some((deviceDoc) => {
          const device = deviceDoc.data() || {}
          const lastSeenAt = Number(device.lastSeenAt || 0)
          return (
            device.status === 'online' &&
            lastSeenAt > 0 &&
            now >= lastSeenAt &&
            now - lastSeenAt <= 90_000
          )
        })

        if (!recentlyOnline) {
          return send(res, 409, {
            error: 'Board is not recently online. Reconnect the board before requesting a Wi-Fi reset.',
          })
        }

        const requestId = randomBytes(12).toString('hex')
        const createdAt = Date.now()
        const commandRef = await db.collection('deviceCommands').add({
          homeId: requestedHomeId,
          deviceId: boardId,
          ownerId: userId,
          mqttTopic: `boards/${boardId}/wifi`,
          payload: { command: 'reset_wifi', requestId },
          commandType: 'reset_wifi',
          status: 'pending',
          createdAt,
        })

        await writeActivity(db, {
          homeId: requestedHomeId,
          ownerId: userId,
          type: 'device_updated',
          message: `Requested Wi-Fi credential reset for board ${boardId}`,
          meta: { boardId, commandId: commandRef.id, requestId },
        })

        const bridgeResult = await kickMqttBridge(commandRef.id)

        return send(res, 202, {
          ok: true,
          status: 'queued',
          boardId,
          commandId: commandRef.id,
          message:
            bridgeResult.status === 'sent'
              ? `Reset command was published to MQTT${bridgeResult.topic ? ` (${bridgeResult.topic})` : ''}. This does not confirm the ESP32 completed the reset.`
              : bridgeResult.status === 'failed'
                ? 'The bridge marked this reset command as failed. Check the bridge error before submitting another request.'
                : bridgeResult.status === 'not_processed'
                  ? 'Reset request remains queued. This bridge run did not process this command; check its status before retrying.'
                  : 'Reset request remains queued, but publication could not be confirmed. Check the MQTT bridge.',
        })
      }
      // Revoke board MQTT access — POST /api/devices?revokeBoard=1
      if (
        method === 'POST' &&
        !id &&
        (q('revokeBoard') === '1' || q('revokeBoard') === 'true')
      ) {
        const boardId = String(body.boardId || '').trim()
        if (!boardId) return send(res, 400, { error: 'boardId is required' })
        const ref = db.collection('boards').doc(boardId)
        const snap = await ref.get()
        if (!snap.exists) return send(res, 404, { error: 'Board not found' })
        const data = snap.data() || {}
        if (String(data.ownerId) !== userId) {
          return send(res, 403, { error: 'Not your board' })
        }
        const { revokeBoardMqttUser } = await import('../server/lib/mosquittoDynsec.js')
        await revokeBoardMqttUser(boardId)
        await ref.update({
          status: 'revoked',
          updatedAt: Date.now(),
          mqttPasswordSealed: null,
        })
        return send(res, 200, { boardId, status: 'revoked' })
      }

      // Rotate board MQTT password — POST /api/devices?resetBoardCredentials=1
      if (
        method === 'POST' &&
        !id &&
        (q('resetBoardCredentials') === '1' || q('resetBoardCredentials') === 'true')
      ) {
        const boardId = String(body.boardId || '').trim()
        if (!boardId) return send(res, 400, { error: 'boardId is required' })
        const ref = db.collection('boards').doc(boardId)
        const snap = await ref.get()
        if (!snap.exists) return send(res, 404, { error: 'Board not found' })
        const data = snap.data() || {}
        if (String(data.ownerId) !== userId) {
          return send(res, 403, { error: 'Not your board' })
        }
        if (String(data.status) === 'revoked') {
          return send(res, 409, { error: 'Board is revoked' })
        }
        const { resetBoardMqttPassword, sealBoardPassword } = await import(
          '../server/lib/mosquittoDynsec.js'
        )
        const mqttPassword = randomBytes(24).toString('base64url')
        await resetBoardMqttPassword(boardId, mqttPassword)
        await ref.update({
          mqttPasswordHash: hashSecret(mqttPassword),
          mqttPasswordSealed: sealBoardPassword(mqttPassword),
          status: 'provisioned',
          updatedAt: Date.now(),
        })
        return send(res, 200, {
          boardId,
          mqttUsername: boardId,
          mqttPassword,
          note: 'Flash a new Zero Code sketch with this password (or re-run provision).',
        })
      }

      if (id === 'claim' && method === 'POST') {
        const productId = String(body.deviceId || '').trim()
        const claimSecret = String(body.claimSecret || '').trim()
        const homeId = String(body.homeId || '').trim()
        const roomId = String(body.roomId || '').trim()
        if (!productId || !claimSecret || !homeId || !roomId) {
          return send(res, 400, {
            error: 'deviceId, claimSecret, homeId, and roomId are required',
          })
        }
        await requireHomeAccess(db, userId, homeId)
        const pref = db.collection('productDevices').doc(productId)
        const ps = await pref.get()
        if (!ps.exists) return send(res, 404, { error: 'Unknown device — check the QR code' })
        const product = ps.data() || {}
        if (product.status === 'claimed') {
          return send(res, 409, { error: 'Device already claimed' })
        }
        if (!timingSafeEqualHex(String(product.claimSecretHash || ''), hashSecret(claimSecret))) {
          return send(res, 403, { error: 'Invalid claim secret' })
        }
        const roomSnap = await db.collection('rooms').doc(roomId).get()
        if (!roomSnap.exists || String(roomSnap.data()?.homeId) !== homeId) {
          return send(res, 400, { error: 'roomId does not belong to this home' })
        }
        const t = Date.now()
        const mqttTopic = String(product.mqttTopic || `devices/${productId}`)
        const name = String(body.name || `Device ${productId.slice(-6)}`).trim()
        const type = String(body.type || 'switch')
        const doc = {
          homeId,
          roomId,
          name,
          type,
          status: 'offline',
          state: { power: false },
          mqttTopic,
          productDeviceId: productId,
          lastSeenAt: null,
          createdAt: t,
          updatedAt: t,
        }
        const ref = await db.collection('devices').add(doc)
        await pref.update({
          status: 'claimed',
          homeId,
          ownerId: userId,
          linkedDeviceDocId: ref.id,
          claimedAt: t,
          updatedAt: t,
          claimSecretHash: hashSecret(randomBytes(32).toString('hex')),
        })
        await writeActivity(db, {
          homeId,
          ownerId: userId,
          type: 'device_created',
          message: `Claimed product “${name}” (${productId})`,
          meta: { deviceId: ref.id, productDeviceId: productId },
        })
        return send(res, 201, { device: { id: ref.id, ...doc } })
      }

      const deviceId = id || q('id') || body.id

      if (method === 'PATCH') {
        if (!deviceId) return send(res, 400, { error: 'id is required' })
        const snap = await db.collection('devices').doc(String(deviceId)).get()
        if (!snap.exists) return send(res, 404, { error: 'Device not found' })
        const device = { id: snap.id, ...snap.data() }
        await requireHomeAccess(db, userId, String(device.homeId))
        const patch = body.state && typeof body.state === 'object' ? body.state : body
        const t = Date.now()
        const nextState = { ...(device.state || {}), ...patch }
        // Presence/lastSeenAt come from MQTT only — toggles must not fake "online"
        await db.collection('devices').doc(String(deviceId)).update({
          state: nextState,
          updatedAt: t,
        })
        await db.collection('deviceCommands').add({
          homeId: device.homeId,
          deviceId: String(deviceId),
          ownerId: userId,
          mqttTopic: device.mqttTopic ?? null,
          payload: patch,
          status: 'pending',
          createdAt: t,
        })
        await writeActivity(db, {
          homeId: String(device.homeId),
          ownerId: userId,
          type: 'device_updated',
          message: `Updated “${device.name || 'device'}”`,
          meta: { deviceId: String(deviceId), patch },
        })

        void kickMqttBridge()

        return send(res, 200, {
          device: { ...device, state: nextState, updatedAt: t },
        })
      }

      if (id) return send(res, 405, { error: 'Method not allowed' })

      const homeId = q('homeId')
      if (!homeId) return send(res, 400, { error: 'homeId is required' })
      await requireHomeAccess(db, userId, homeId)
      if (method === 'GET') {
        const snap = await db.collection('devices').where('homeId', '==', homeId).get()
        const t = Date.now()
        const STALE_MS = 90_000
        const devices = []
        for (const d of snap.docs) {
          const data = d.data() || {}
          let status = data.status === 'online' ? 'online' : 'offline'
          const last = Number(data.lastSeenAt ?? 0)
          if (status === 'online' && (!last || t - last > STALE_MS)) {
            status = 'offline'
            void d.ref.update({ status: 'offline', updatedAt: t }).catch(() => undefined)
          }
          devices.push({ id: d.id, ...data, status })
        }
        return send(res, 200, { devices })
      }
      if (method === 'POST') {
        if (!body.roomId || !body.name?.trim() || !body.type) {
          return send(res, 400, { error: 'roomId, name, and type are required' })
        }
        const t = Date.now()
        const id = crypto.randomUUID()
        const mqttTopic = body.mqttTopic?.trim() || `devices/${id}`
        const state = { power: false, brightness: 80, speed: 1, temperature: 22 }
        const doc = {
          homeId,
          roomId: body.roomId,
          name: String(body.name).trim(),
          type: body.type,
          status: 'offline',
          state,
          mqttTopic,
          lastSeenAt: null,
          createdAt: t,
          updatedAt: t,
        }
        await db.collection('devices').doc(id).set(doc)
        await writeActivity(db, {
          homeId,
          ownerId: userId,
          type: 'device_created',
          message: `Added device “${doc.name}”`,
          meta: { deviceId: id, type: doc.type },
        })
        return send(res, 201, { device: { id, ...doc } })
      }
      return send(res, 405, { error: 'Method not allowed' })
    }

    // /api/automations  (GET ?homeId=)  and PATCH ?id=
    if (resource === 'automations') {
      const automationId = id || q('id') || body.id

      if (method === 'PATCH') {
        if (!automationId) return send(res, 400, { error: 'id is required' })
        if (typeof body.enabled !== 'boolean') {
          return send(res, 400, { error: 'enabled boolean is required' })
        }
        const snap = await db.collection('automations').doc(String(automationId)).get()
        if (!snap.exists) return send(res, 404, { error: 'Automation not found' })
        const auto = { id: snap.id, ...snap.data() }
        await requireHomeAccess(db, userId, String(auto.homeId))
        const t = Date.now()
        await db.collection('automations').doc(String(automationId)).update({
          enabled: body.enabled,
          updatedAt: t,
        })
        await writeActivity(db, {
          homeId: String(auto.homeId),
          ownerId: userId,
          type: 'automation_updated',
          message: `${body.enabled ? 'Enabled' : 'Disabled'} “${auto.name || 'automation'}”`,
          meta: { automationId: String(automationId), enabled: body.enabled },
        })
        return send(res, 200, {
          automation: { ...auto, enabled: body.enabled, updatedAt: t },
        })
      }

      if (id) return send(res, 405, { error: 'Method not allowed' })

      const homeId = q('homeId')
      if (!homeId) return send(res, 400, { error: 'homeId is required' })
      await requireHomeAccess(db, userId, homeId)
      if (method === 'GET') {
        const snap = await db.collection('automations').where('homeId', '==', homeId).get()
        return send(res, 200, {
          automations: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
        })
      }
      return send(res, 405, { error: 'Method not allowed' })
    }

    // /api/activity?homeId=
    if (resource === 'activity' && !id) {
      const homeId = q('homeId')
      if (!homeId) return send(res, 400, { error: 'homeId is required' })
      await requireHomeAccess(db, userId, homeId)
      if (method === 'GET') {
        const snap = await db.collection('activityLogs').where('homeId', '==', homeId).get()
        const activity = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((row) => row.ownerId === userId)
          .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
          .slice(0, 50)
        return send(res, 200, { activity })
      }
      return send(res, 405, { error: 'Method not allowed' })
    }

    return send(res, 404, { error: `Not found: /api/${parts.join('/')}` })
  } catch (e) {
    const status = e && e.status ? Number(e.status) : 500
    const message = e instanceof Error ? e.message : 'API function failed'
    console.error('[api]', message)
    return send(res, status, {
      error: message,
      hint:
        status === 401
          ? 'Sign out/in, and confirm Clerk Domains include https://automation-nexus.vercel.app'
          : 'Check Vercel function logs for this request.',
    })
  }
}
