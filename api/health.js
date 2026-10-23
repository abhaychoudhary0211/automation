/**
 * Standalone health check (ESM — matches root package.json "type": "module").
 */
export default function handler(req, res) {
  try {
    const missing = []
    if (!process.env.CLERK_SECRET_KEY || !String(process.env.CLERK_SECRET_KEY).trim()) {
      missing.push('CLERK_SECRET_KEY')
    }
    if (
      !process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
      !String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON).trim()
    ) {
      missing.push('FIREBASE_SERVICE_ACCOUNT_JSON')
    }

    const mqttConfigured = Boolean(
      process.env.MQTT_BROKER_URL?.trim() &&
        process.env.MQTT_USERNAME?.trim() &&
        process.env.MQTT_PASSWORD?.trim(),
    )
    const mqttBridgeTokenSet = Boolean(process.env.MQTT_BRIDGE_TOKEN?.trim())

    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(
      JSON.stringify({
        ok: missing.length === 0,
        service: 'nexus-home-api',
        missing,
        note:
          missing.length === 0
            ? undefined
            : 'Add missing server env vars in Vercel (Production + Preview), then Redeploy.',
        mqttConfigured,
        mqttBridgeTokenSet,
        mqttClaim: mqttConfigured
          ? 'MQTT env present — verify with POST /api/mqtt-bridge and ESP32 before claiming hardware works.'
          : 'MQTT/ESP32 not configured. See docs/MQTT.md.',
      }),
    )
  } catch (e) {
    res.statusCode = 500
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(
      JSON.stringify({
        error: e && e.message ? e.message : 'Health check failed',
      }),
    )
  }
}
