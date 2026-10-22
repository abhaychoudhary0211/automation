/**
 * Standalone health check — plain CommonJS, no local imports.
 * Survives Vite + "type": "module" root package quirks on Vercel.
 */
module.exports = function handler(req, res) {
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
        mqttConfigured: Boolean(process.env.MQTT_BROKER_URL && process.env.MQTT_PASSWORD),
        mqttClaim:
          'MQTT/ESP32 control is not enabled until the bridge is configured and tested separately.',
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
