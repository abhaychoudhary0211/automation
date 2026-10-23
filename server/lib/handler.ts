import { requireClerkUser } from './clerkAuth'
import { assertServerReady, hasServiceAccountConfig } from './env'
import { HttpError } from './authorize'
import {
  createDevice,
  createHome,
  createRoom,
  listActivity,
  listAutomations,
  listDevices,
  listHomes,
  listRooms,
  setAutomationEnabled,
  updateDeviceState,
} from './data'
import {
  assertBridgeToken,
  isMqttConfigured,
  mqttBridgeStatusBody,
  processPendingCommands,
} from './mqttBridge'
import {
  assertFactoryToken,
  claimProductDevice,
  generateFactoryIdentity,
  provisionProductDevice,
} from './productDevices'
import {
  provisionOwnerBoard,
  revokeOwnerBoard,
  resetOwnerBoardCredentials,
} from './boards'

export type HandlerResult = {
  status: number
  body: unknown
}

function ok(body: unknown, status = 200): HandlerResult {
  return { status, body }
}

function fail(status: number, error: string, extra?: Record<string, unknown>): HandlerResult {
  return { status, body: { error, ...extra } }
}

/**
 * Central API router used by Vercel functions and the local API server.
 * Path is normalized without query string, e.g. /api/homes
 */
export async function handleApiRequest(input: {
  method: string
  path: string
  authHeader?: string
  query: Record<string, string | string[] | undefined>
  body: unknown
}): Promise<HandlerResult> {
  const { method, path, authHeader, query, body } = input
  const ready = assertServerReady()

  // MQTT bridge — no Clerk JWT (GET = status; POST = Bearer MQTT_BRIDGE_TOKEN)
  if (path === '/api/mqtt-bridge') {
    if (method === 'GET') return ok(mqttBridgeStatusBody())
    if (method === 'POST') {
      try {
        assertBridgeToken(authHeader)
      } catch (e) {
        const status =
          e instanceof Error && 'status' in e ? Number((e as { status: number }).status) : 401
        return fail(status, e instanceof Error ? e.message : 'Unauthorized')
      }
      if (!isMqttConfigured()) {
        return fail(503, 'MQTT not configured', {
          missing: [
            !process.env.MQTT_BROKER_URL && 'MQTT_BROKER_URL',
            !process.env.MQTT_USERNAME && 'MQTT_USERNAME',
            !process.env.MQTT_PASSWORD && 'MQTT_PASSWORD',
            !hasServiceAccountConfig() && 'FIREBASE_SERVICE_ACCOUNT_PATH|JSON',
          ].filter(Boolean),
        })
      }
      try {
        const summary = await processPendingCommands()
        return ok({ service: 'nexus-mqtt-bridge', ok: true, ...summary })
      } catch (e) {
        console.error('[mqtt-bridge]', e)
        return fail(500, e instanceof Error ? e.message : 'Bridge failed')
      }
    }
    return fail(405, 'Method not allowed')
  }

  // Factory tooling — no Clerk; Bearer FACTORY_PROVISION_TOKEN
  if (path === '/api/factory/identity' && method === 'POST') {
    try {
      assertFactoryToken(authHeader)
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message)
      return fail(401, 'Unauthorized')
    }
    return ok({ identity: generateFactoryIdentity() })
  }

  if (path === '/api/factory/devices' && method === 'POST') {
    try {
      assertFactoryToken(authHeader)
      if (!ready.ok) {
        return fail(503, 'Server not configured', { missing: ready.missing })
      }
      const data = (body ?? {}) as {
        deviceId?: string
        claimSecret?: string
        mqttUsername?: string
        model?: string
        relayPins?: number[]
      }
      if (!data.deviceId || !data.claimSecret) {
        return fail(400, 'deviceId and claimSecret are required')
      }
      const result = await provisionProductDevice({
        deviceId: data.deviceId,
        claimSecret: data.claimSecret,
        mqttUsername: data.mqttUsername,
        model: data.model,
        relayPins: data.relayPins,
      })
      return ok({ product: result }, 201)
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message)
      console.error('[factory]', e)
      return fail(500, e instanceof Error ? e.message : 'Factory provision failed')
    }
  }

  if (path === '/api/health' && method === 'GET') {
    if (!ready.ok) {
      return ok({
        ok: false,
        service: 'nexus-home-api',
        missing: ready.missing,
        note: 'Add missing server env vars. Client VITE_* keys alone are not enough for Firestore writes.',
        mqttConfigured: Boolean(process.env.MQTT_BROKER_URL && process.env.MQTT_PASSWORD),
        mqttClaim: 'MQTT/ESP32 control is not enabled until the bridge is configured and tested separately.',
      })
    }
    return ok({
      ok: true,
      service: 'nexus-home-api',
      missing: [],
      mqttConfigured: Boolean(process.env.MQTT_BROKER_URL && process.env.MQTT_PASSWORD),
      mqttClaim: 'MQTT/ESP32 control is not enabled until the bridge is configured and tested separately.',
    })
  }

  if (!ready.ok) {
    return fail(503, 'Server not configured', {
      missing: ready.missing,
      hint: 'Set CLERK_SECRET_KEY and FIREBASE_SERVICE_ACCOUNT_PATH (local) or FIREBASE_SERVICE_ACCOUNT_JSON (Vercel). See docs/FIREBASE_CLERK.md',
    })
  }

  let userId: string
  try {
    ;({ userId } = await requireClerkUser(authHeader))
  } catch (e) {
    const status = e instanceof Error && 'status' in e ? Number((e as { status: number }).status) : 401
    return fail(status, e instanceof Error ? e.message : 'Unauthorized')
  }

  const q = (key: string) => {
    const v = query[key]
    return Array.isArray(v) ? v[0] : v
  }

  try {
    // /api/homes
    if (path === '/api/homes') {
      if (method === 'GET') return ok({ homes: await listHomes(userId) })
      if (method === 'POST') {
        const data = (body ?? {}) as { name?: string; timezone?: string; locationLabel?: string }
        if (!data.name?.trim()) return fail(400, 'name is required')
        const home = await createHome(userId, {
          name: data.name.trim(),
          timezone: data.timezone?.trim() || 'UTC',
          locationLabel: data.locationLabel?.trim() || undefined,
        })
        return ok({ home }, 201)
      }
      return fail(405, 'Method not allowed')
    }

    // /api/rooms?homeId=
    if (path === '/api/rooms') {
      const homeId = q('homeId')
      if (!homeId) return fail(400, 'homeId is required')
      if (method === 'GET') return ok({ rooms: await listRooms(userId, homeId) })
      if (method === 'POST') {
        const data = (body ?? {}) as { name?: string; order?: number }
        if (!data.name?.trim()) return fail(400, 'name is required')
        const room = await createRoom(userId, homeId, data.name.trim(), data.order ?? 0)
        return ok({ room }, 201)
      }
      return fail(405, 'Method not allowed')
    }

    // /api/devices?homeId=  and PATCH /api/devices/:id
    const deviceMatch = path.match(/^\/api\/devices\/([^/]+)$/)
    if (deviceMatch) {
      const deviceId = deviceMatch[1]
      if (method === 'PATCH') {
        const data = (body ?? {}) as { state?: Record<string, unknown> }
        const payload =
          data.state && typeof data.state === 'object'
            ? data.state
            : (body as Record<string, unknown>)
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return fail(400, 'JSON body with state patch is required')
        }
        // Prevent clients from smuggling a nested state key into the merge
        const { state: _drop, ...safePatch } = payload as Record<string, unknown>
        const device = await updateDeviceState(
          userId,
          deviceId,
          data.state ? data.state : safePatch,
        )
        return ok({ device })
      }
      return fail(405, 'Method not allowed')
    }

    // Owner claim — QR on box → associate product with home
    if (path === '/api/devices/claim' && method === 'POST') {
      const data = (body ?? {}) as {
        deviceId?: string
        claimSecret?: string
        homeId?: string
        roomId?: string
        name?: string
        type?: string
      }
      if (!data.deviceId || !data.claimSecret || !data.homeId || !data.roomId) {
        return fail(400, 'deviceId, claimSecret, homeId, and roomId are required')
      }
      const device = await claimProductDevice(userId, {
        deviceId: data.deviceId,
        claimSecret: data.claimSecret,
        homeId: data.homeId,
        roomId: data.roomId,
        name: data.name,
        type: data.type,
      })
      return ok({ device }, 201)
    }

    if (path === '/api/devices') {
      // Zero Code board provision — POST /api/devices?provisionBoard=1
      if (method === 'POST' && (q('provisionBoard') === '1' || q('provisionBoard') === 'true')) {
        const data = (body ?? {}) as {
          homeId?: string
          deviceIds?: string[]
          relayPins?: Record<string, number>
        }
        if (!data.homeId || !Array.isArray(data.deviceIds) || !data.deviceIds.length) {
          return fail(400, 'homeId and deviceIds[] are required')
        }
        try {
          const board = await provisionOwnerBoard(userId, {
            homeId: data.homeId,
            deviceIds: data.deviceIds,
            relayPins: data.relayPins,
          })
          return ok({ board }, 201)
        } catch (e) {
          if (e instanceof HttpError) return fail(e.status, e.message)
          console.error('[boards/provision]', e)
          return fail(500, e instanceof Error ? e.message : 'Board provision failed')
        }
      }

      // Revoke / reset — query flags avoid nested /api/boards 404 on Vite+Vercel
      if (method === 'POST' && (q('revokeBoard') === '1' || q('revokeBoard') === 'true')) {
        const data = (body ?? {}) as { boardId?: string }
        if (!data.boardId?.trim()) return fail(400, 'boardId is required')
        try {
          return ok(await revokeOwnerBoard(userId, data.boardId))
        } catch (e) {
          if (e instanceof HttpError) return fail(e.status, e.message)
          return fail(500, e instanceof Error ? e.message : 'Revoke failed')
        }
      }
      if (
        method === 'POST' &&
        (q('resetBoardCredentials') === '1' || q('resetBoardCredentials') === 'true')
      ) {
        const data = (body ?? {}) as { boardId?: string }
        if (!data.boardId?.trim()) return fail(400, 'boardId is required')
        try {
          return ok(await resetOwnerBoardCredentials(userId, data.boardId))
        } catch (e) {
          if (e instanceof HttpError) return fail(e.status, e.message)
          return fail(500, e instanceof Error ? e.message : 'Reset failed')
        }
      }

      // Client uses PATCH /api/devices?id=… (nested paths 404 on some hosts)
      if (method === 'PATCH') {
        const deviceId = q('id')
        if (!deviceId) return fail(400, 'id is required')
        const data = (body ?? {}) as { state?: Record<string, unknown> }
        const payload =
          data.state && typeof data.state === 'object'
            ? data.state
            : (body as Record<string, unknown>)
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return fail(400, 'JSON body with state patch is required')
        }
        const { state: _drop, ...safePatch } = payload as Record<string, unknown>
        const device = await updateDeviceState(
          userId,
          deviceId,
          data.state ? data.state : safePatch,
        )
        return ok({ device })
      }

      const homeId = q('homeId')
      if (!homeId) return fail(400, 'homeId is required')
      if (method === 'GET') return ok({ devices: await listDevices(userId, homeId) })
      if (method === 'POST') {
        const data = (body ?? {}) as {
          roomId?: string
          name?: string
          type?: string
          mqttTopic?: string
        }
        if (!data.roomId || !data.name?.trim() || !data.type) {
          return fail(400, 'roomId, name, and type are required')
        }
        const device = await createDevice(userId, homeId, {
          roomId: data.roomId,
          name: data.name.trim(),
          type: data.type,
          mqttTopic: data.mqttTopic,
        })
        return ok({ device }, 201)
      }
      return fail(405, 'Method not allowed')
    }

    // /api/automations?homeId=  and PATCH /api/automations/:id or ?id=
    const autoMatch = path.match(/^\/api\/automations\/([^/]+)$/)
    if (autoMatch) {
      const automationId = autoMatch[1]
      if (method === 'PATCH') {
        const data = (body ?? {}) as { enabled?: boolean }
        if (typeof data.enabled !== 'boolean') return fail(400, 'enabled boolean is required')
        const automation = await setAutomationEnabled(userId, automationId, data.enabled)
        return ok({ automation })
      }
      return fail(405, 'Method not allowed')
    }

    if (path === '/api/automations') {
      if (method === 'PATCH') {
        const automationId = q('id')
        if (!automationId) return fail(400, 'id is required')
        const data = (body ?? {}) as { enabled?: boolean }
        if (typeof data.enabled !== 'boolean') return fail(400, 'enabled boolean is required')
        const automation = await setAutomationEnabled(userId, automationId, data.enabled)
        return ok({ automation })
      }
      const homeId = q('homeId')
      if (!homeId) return fail(400, 'homeId is required')
      if (method === 'GET') return ok({ automations: await listAutomations(userId, homeId) })
      return fail(405, 'Method not allowed')
    }

    // /api/activity?homeId=
    if (path === '/api/activity') {
      const homeId = q('homeId')
      if (!homeId) return fail(400, 'homeId is required')
      if (method === 'GET') {
        return ok({ activity: await listActivity(userId, homeId) })
      }
      return fail(405, 'Method not allowed')
    }

    return fail(404, `Not found: ${path}`)
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.message)
    console.error('[api]', e)
    return fail(500, e instanceof Error ? e.message : 'Internal server error')
  }
}
