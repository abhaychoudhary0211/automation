/**
 * Local lab MQTT broker (no Docker). Same creds as broker/README.md.
 * Usage: npm run dev:mqtt
 * Then: MQTT_BROKER_URL=mqtt://127.0.0.1:1883
 */
import { createServer } from 'node:net'
import { Aedes } from 'aedes'

const PORT = Number(process.env.MQTT_PORT || 1883)
const USER = process.env.MQTT_USERNAME || 'nexus'
const PASS = process.env.MQTT_PASSWORD || 'nexus-dev-pass'

const broker = await Aedes.createBroker({
  authenticate(_client, username, password, done) {
    const ok = username === USER && password?.toString() === PASS
    done(null, ok)
  },
})

broker.on('client', (client) => {
  console.log(`[mqtt] connected: ${client.id}`)
})

broker.on('publish', (packet, client) => {
  if (!client || packet.topic.startsWith('$SYS')) return
  const payload = packet.payload?.toString?.() ?? ''
  console.log(`[mqtt] ${client.id} → ${packet.topic}: ${payload.slice(0, 120)}`)
})

const server = createServer(broker.handle)

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[mqtt] lab broker on mqtt://0.0.0.0:${PORT}`)
  console.log(`[mqtt] user=${USER}  (lab only — not for the public internet)`)
})

server.on('error', (err) => {
  console.error('[mqtt] server error:', err.message)
  process.exit(1)
})
