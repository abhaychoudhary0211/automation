/**
 * MQTT bridge stub — plain CommonJS. Not implemented / not claimed working.
 */
module.exports = function handler(req, res) {
  const ready = Boolean(
    process.env.MQTT_BROKER_URL &&
      process.env.MQTT_USERNAME &&
      process.env.MQTT_PASSWORD &&
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
  )

  res.statusCode = ready ? 501 : 503
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(
    JSON.stringify({
      service: 'nexus-mqtt-bridge',
      configured: ready,
      status: ready ? 'not_implemented' : 'missing_env',
      message:
        'MQTT/ESP32 remote control is not active. See docs/MQTT.md before claiming hardware control.',
    }),
  )
}
