/**
 * MQTT bridge stub — NOT wired for production control yet.
 * Do not claim ESP32/MQTT works until broker env vars are set and this handler is implemented + tested.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const ready = Boolean(
    process.env.MQTT_BROKER_URL &&
      process.env.MQTT_USERNAME &&
      process.env.MQTT_PASSWORD &&
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
  )

  res.status(ready ? 501 : 503).json({
    service: 'nexus-mqtt-bridge',
    configured: ready,
    status: ready ? 'not_implemented' : 'missing_env',
    message:
      'MQTT/ESP32 remote control is not active. Configure MQTT_* server env vars and implement the publish loop (docs/MQTT.md) before claiming device control over MQTT.',
  })
}
