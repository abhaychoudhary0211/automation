/**
 * Local API server for Vite dev (proxied at /api → :8787).
 * Loads .env from project root. Requires CLERK_SECRET_KEY + FIREBASE_SERVICE_ACCOUNT_JSON.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { handleApiRequest } from './lib/handler'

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

const PORT = Number(process.env.API_PORT ?? 8787)

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  if (!chunks.length) return undefined
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  const json = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
  })
  res.end(json)
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    send(res, 204, {})
    return
  }

  try {
    const host = req.headers.host ?? `localhost:${PORT}`
    const url = new URL(req.url ?? '/', `http://${host}`)
    let path = url.pathname
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)

    const query: Record<string, string> = {}
    url.searchParams.forEach((v, k) => {
      query[k] = v
    })

    const body = ['POST', 'PATCH', 'PUT'].includes((req.method ?? '').toUpperCase())
      ? await readBody(req)
      : undefined

    const result = await handleApiRequest({
      method: (req.method ?? 'GET').toUpperCase(),
      path,
      authHeader: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
      query,
      body,
    })

    send(res, result.status, result.body)
  } catch (e) {
    console.error(e)
    send(res, 500, { error: e instanceof Error ? e.message : 'Internal error' })
  }
})

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(
      `[nexus-api] Port ${PORT} is already in use. Stop the other process, then retry.\n` +
        `  PowerShell: Get-NetTCPConnection -LocalPort ${PORT} | Select OwningProcess\n` +
        `  Then: Stop-Process -Id <PID> -Force`,
    )
    process.exit(1)
  }
  console.error('[nexus-api] Server error:', err.message)
  process.exit(1)
})

server.listen(PORT, () => {
  console.log(`[nexus-api] http://127.0.0.1:${PORT}`)
  console.log(`[nexus-api] health → http://127.0.0.1:${PORT}/api/health`)
  if (!process.env.CLERK_SECRET_KEY) {
    console.warn('[nexus-api] Missing CLERK_SECRET_KEY — /api/health will report missing config.')
  }
  if (
    !process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim() &&
    !process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
  ) {
    console.warn(
      '[nexus-api] Missing FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON — /api/health will report missing config.',
    )
  }
  // Live Online/Offline + command flush (same process as local API)
  if (process.env.MQTT_BROKER_URL?.trim() && process.env.MQTT_PASSWORD?.trim()) {
    void import('./lib/mqttPresence')
      .then(({ startMqttWorker }) => startMqttWorker())
      .catch((e) => console.warn('[nexus-api] mqtt-worker failed to start', e))
  } else {
    console.warn(
      '[nexus-api] MQTT not configured — devices stay offline until mqtt-worker / MQTT_* env is set.',
    )
  }
})
