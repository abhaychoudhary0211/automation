/**
 * Mosquitto Dynamic Security control client (server-only).
 * Admin: MQTT_DYNSEC_ADMIN_* — never MQTT_USERNAME/PASSWORD (bridge).
 */
import mqtt from 'mqtt'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const CONTROL_TOPIC = '$CONTROL/dynamic-security/v1'
const RESPONSE_TOPIC = '$CONTROL/dynamic-security/v1/response'

export function isDynsecConfigured() {
  return Boolean(
    process.env.MQTT_BROKER_URL?.trim() &&
      process.env.MQTT_DYNSEC_ADMIN_USERNAME?.trim() &&
      process.env.MQTT_DYNSEC_ADMIN_PASSWORD?.trim(),
  )
}

function parseBrokerUrl(url) {
  const u = new URL(url)
  const protocol = u.protocol.replace(':', '')
  const port = u.port ? Number(u.port) : protocol === 'mqtts' ? 8883 : 1883
  return { host: u.hostname, port, protocol }
}

/** Prefer dedicated admin URL (e.g. mqtt://127.0.0.1:1883 on VPS sidecar); else MQTT_BROKER_URL. */
function adminBrokerUrl() {
  return (
    process.env.MQTT_DYNSEC_BROKER_URL?.trim() ||
    process.env.MQTT_BROKER_URL?.trim() ||
    ''
  )
}

function connectAdmin() {
  const parsed = parseBrokerUrl(adminBrokerUrl())
  return mqtt.connect({
    host: parsed.host,
    port: parsed.port,
    protocol: parsed.protocol,
    username: process.env.MQTT_DYNSEC_ADMIN_USERNAME,
    password: process.env.MQTT_DYNSEC_ADMIN_PASSWORD,
    rejectUnauthorized: parsed.protocol === 'mqtts',
    connectTimeout: 12_000,
    reconnectPeriod: 0,
  })
}

function isBenignError(msg) {
  const m = String(msg || '').toLowerCase()
  return (
    m.includes('already exists') ||
    m.includes('already present') ||
    m.includes('exists') ||
    m.includes('not found') ||
    m.includes('does not exist') ||
    m.includes('unknown')
  )
}

/**
 * @param {object[]} commands
 * @returns {Promise<object[]>}
 */
export function dynsecCommand(commands) {
  if (!isDynsecConfigured()) {
    const err = new Error(
      'MQTT Dynamic Security is not configured (set MQTT_DYNSEC_ADMIN_USERNAME/PASSWORD)',
    )
    err.code = 'DYNSEC_NOT_CONFIGURED'
    throw err
  }

  return new Promise((resolve, reject) => {
    const client = connectAdmin()
    const timer = setTimeout(() => {
      try {
        client.end(true)
      } catch {
        /* ignore */
      }
      reject(new Error('DynSec command timeout'))
    }, 15_000)

    const finish = (err, responses) => {
      clearTimeout(timer)
      try {
        client.end(true)
      } catch {
        /* ignore */
      }
      if (err) reject(err)
      else resolve(responses || [])
    }

    client.once('error', (e) => finish(e))
    client.once('connect', () => {
      client.subscribe(RESPONSE_TOPIC, { qos: 1 }, (subErr) => {
        if (subErr) return finish(subErr)
        client.publish(CONTROL_TOPIC, JSON.stringify({ commands }), { qos: 1 }, (pubErr) => {
          if (pubErr) finish(pubErr)
        })
      })
    })

    client.on('message', (topic, payload) => {
      if (topic !== RESPONSE_TOPIC) return
      try {
        const parsed = JSON.parse(payload.toString('utf8'))
        const responses = parsed.responses || []
        const hard = responses.find((r) => r.error && !isBenignError(r.error))
        if (hard) return finish(new Error(String(hard.error)))
        finish(null, responses)
      } catch (e) {
        finish(e)
      }
    })
  })
}

/** Run commands one-by-one so a benign "exists" does not abort the batch. */
export async function dynsecCommandSafe(commands) {
  const out = []
  for (const cmd of commands) {
    try {
      const res = await dynsecCommand([cmd])
      out.push(...res)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!isBenignError(msg)) throw e
      out.push({ command: cmd.command, skipped: true, error: msg })
    }
  }
  return out
}

export function boardRoleName(boardId) {
  return `role-board-${boardId}`
}

/** Match broker/vps/scripts/dynsecCliSpec.js DEFAULT_ACL_PRIORITY / ROLE_PRIORITY */
const ACL_PRIORITY = 1
const ROLE_PRIORITY = 1

export function buildRegisterBoardCommands(boardId, password) {
  const role = boardRoleName(boardId)
  const topic = `boards/${boardId}/#`
  return [
    {
      command: 'createRole',
      rolename: role,
      textname: `Nexus board ${boardId}`,
    },
    {
      command: 'addRoleACL',
      rolename: role,
      acltype: 'publishClientSend',
      topic,
      priority: ACL_PRIORITY,
      allow: true,
    },
    {
      command: 'addRoleACL',
      rolename: role,
      acltype: 'publishClientReceive',
      topic,
      priority: ACL_PRIORITY,
      allow: true,
    },
    {
      command: 'addRoleACL',
      rolename: role,
      acltype: 'subscribePattern',
      topic,
      priority: ACL_PRIORITY,
      allow: true,
    },
    {
      command: 'addRoleACL',
      rolename: role,
      acltype: 'unsubscribePattern',
      topic,
      priority: ACL_PRIORITY,
      allow: true,
    },
    {
      command: 'createClient',
      username: boardId,
      password,
      textname: `Nexus ESP ${boardId}`,
    },
    {
      command: 'addClientRole',
      username: boardId,
      rolename: role,
      priority: ROLE_PRIORITY,
    },
  ]
}

export async function registerBoardMqttUser(boardId, password) {
  const id = boardId.trim()
  const pass = password.trim()
  if (!id || !pass) throw new Error('boardId and password required')
  if (!isDynsecConfigured()) {
    const err = new Error(
      'DynSec not configured — cannot auto-register board MQTT user. Set MQTT_DYNSEC_ADMIN_* on the server.',
    )
    err.code = 'DYNSEC_NOT_CONFIGURED'
    throw err
  }

  await dynsecCommandSafe(buildRegisterBoardCommands(id, pass))
  // Always set password last so re-provision is idempotent
  await dynsecCommandSafe([
    { command: 'setClientPassword', username: id, password: pass },
    { command: 'enableClient', username: id },
  ])
  return { boardId: id, mqttUsername: id }
}

export async function revokeBoardMqttUser(boardId) {
  const id = boardId.trim()
  if (!id) throw new Error('boardId required')
  await dynsecCommandSafe([
    { command: 'disableClient', username: id },
    { command: 'deleteClient', username: id },
    { command: 'deleteRole', rolename: boardRoleName(id) },
  ])
}

export async function resetBoardMqttPassword(boardId, newPassword) {
  const id = boardId.trim()
  const pass = newPassword.trim()
  if (!id || !pass) throw new Error('boardId and password required')
  await dynsecCommand([
    { command: 'setClientPassword', username: id, password: pass },
    { command: 'enableClient', username: id },
  ])
  return { boardId: id, mqttPassword: pass }
}

export function sealBoardPassword(plaintext) {
  const key = credentialsKey()
  if (!key) return null
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([iv, tag, enc]).toString('base64url')
}

export function unsealBoardPassword(sealed) {
  const key = credentialsKey()
  if (!key || !sealed) return null
  const buf = Buffer.from(String(sealed), 'base64url')
  const iv = buf.subarray(0, 12)
  const tag = buf.subarray(12, 28)
  const data = buf.subarray(28)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

function credentialsKey() {
  const raw = process.env.MQTT_BOARD_CREDENTIALS_KEY?.trim()
  if (!raw || raw.length < 16) return null
  return createHash('sha256').update(raw, 'utf8').digest()
}
