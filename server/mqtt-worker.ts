/**
 * Long-running MQTT ↔ Firestore bridge (presence + command flush).
 *
 * Run on a machine that can reach Mosquitto 24/7 (your VPS or local PC):
 *   npm run mqtt:worker
 *
 * Vercel cannot keep a socket open — this process is required for live Online/Offline.
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { startMqttWorker } from './lib/mqttPresence'

function loadEnvFile() {
  const envPath = resolve(process.cwd(), '.env')
  if (!existsSync(envPath)) return
  const text = readFileSync(envPath, 'utf8')
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    if (!(key in process.env)) process.env[key] = value
  }
}

loadEnvFile()
startMqttWorker()
