import type { VercelRequest, VercelResponse } from '@vercel/node'
import { assertServerReady } from '../server/lib/env'

/** Lightweight health check — does not load Firebase Admin. */
export default function handler(_req: VercelRequest, res: VercelResponse) {
  try {
    const ready = assertServerReady()
    res.status(200).json({
      ok: ready.ok,
      service: 'nexus-home-api',
      missing: ready.ok ? [] : ready.missing,
      note: ready.ok
        ? undefined
        : 'Add missing server env vars in Vercel. Client VITE_* keys alone are not enough.',
      mqttConfigured: Boolean(process.env.MQTT_BROKER_URL && process.env.MQTT_PASSWORD),
      mqttClaim:
        'MQTT/ESP32 control is not enabled until the bridge is configured and tested separately.',
    })
  } catch (e) {
    res.status(500).json({
      error: e instanceof Error ? e.message : 'Health check failed',
    })
  }
}
