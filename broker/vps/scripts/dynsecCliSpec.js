/**
 * Authoritative mosquitto_ctrl dynsec CLI argument builders.
 *
 * Verified against eclipse-mosquitto apps/mosquitto_ctrl/dynsec_client.c
 * (dynsec_client__create): username = argv[0], then optional -i/-p flags:
 *   createClient <username> [-i clientid] [-p password]
 *
 * Official docs/examples use the same order:
 *   createClient <username> -p <password>
 *
 * Help text that shows "createClient [-i …] [-p …]" without the username
 * position is incomplete — do not put -p before the username (that makes
 * argv[0] == "-p" and breaks parsing).
 *
 * Other forms:
 *   dynsec init <config-filename> <admin-user> [admin-password]
 *   dynsec setClientPassword <username> [password]
 *   dynsec createRole <rolename>
 *   dynsec addRoleACL <rolename> <acltype> <topic> allow|deny [priority]
 *   dynsec addClientRole <username> <rolename> [priority]
 *   dynsec enableClient <username>
 */

export const BRIDGE_ROLE = 'role-nexus-bridge'
export const DEFAULT_ACL_PRIORITY = 1
export const DEFAULT_ROLE_PRIORITY = 1

/** Mosquitto process UID/GID in eclipse-mosquitto:2 */
export const MOSQUITTO_UID = 1883
export const MOSQUITTO_GID = 1883

/** Restrictive mode: owner rw, group r — Mosquitto must own the file to update it. */
export const DYNSEC_FILE_MODE = 0o640

export const BRIDGE_TOPICS = ['boards/#', 'devices/#']

export const ACL_TYPES = [
  'publishClientSend',
  'publishClientReceive',
  'subscribePattern',
  'unsubscribePattern',
]

export function initArgs(configPath, adminUser, adminPassword) {
  if (!configPath || !adminUser || !adminPassword) {
    throw new Error('init requires configPath, adminUser, adminPassword')
  }
  return ['dynsec', 'init', configPath, adminUser, adminPassword]
}

/**
 * createClient <username> -p <password>
 * Matches dynsec_client__create + official documentation examples.
 */
export function createClientArgs(username, password) {
  if (!username || !password) throw new Error('createClient requires username and password')
  return ['createClient', username, '-p', password]
}

export function setClientPasswordArgs(username, password) {
  if (!username || !password) throw new Error('setClientPassword requires username and password')
  return ['setClientPassword', username, password]
}

export function createRoleArgs(rolename) {
  if (!rolename) throw new Error('createRole requires rolename')
  return ['createRole', rolename]
}

/** addRoleACL <rolename> <acltype> <topic> allow|deny <priority> — priority required here */
export function addRoleAclArgs(rolename, acltype, topic, allowDeny = 'allow', priority = DEFAULT_ACL_PRIORITY) {
  if (!rolename || !acltype || !topic) throw new Error('addRoleACL requires role, acltype, topic')
  if (allowDeny !== 'allow' && allowDeny !== 'deny') {
    throw new Error('addRoleACL allowDeny must be allow|deny')
  }
  if (!Number.isInteger(priority)) throw new Error('addRoleACL priority must be an integer')
  return ['addRoleACL', rolename, acltype, topic, allowDeny, String(priority)]
}

/** addClientRole <username> <rolename> <priority> */
export function addClientRoleArgs(username, rolename, priority = DEFAULT_ROLE_PRIORITY) {
  if (!username || !rolename) throw new Error('addClientRole requires username and rolename')
  if (!Number.isInteger(priority)) throw new Error('addClientRole priority must be an integer')
  return ['addClientRole', username, rolename, String(priority)]
}

export function enableClientArgs(username) {
  if (!username) throw new Error('enableClient requires username')
  return ['enableClient', username]
}

export function getClientArgs(username) {
  return ['getClient', username]
}

export function getRoleArgs(rolename) {
  return ['getRole', rolename]
}

/** Full bridge ACL command list (role must already exist). */
export function bridgeAclCommandList(rolename = BRIDGE_ROLE, priority = DEFAULT_ACL_PRIORITY) {
  const cmds = []
  for (const acltype of ACL_TYPES) {
    for (const topic of BRIDGE_TOPICS) {
      cmds.push(addRoleAclArgs(rolename, acltype, topic, 'allow', priority))
    }
  }
  return cmds
}

/**
 * Redact passwords from CLI argv for logs / error messages.
 * Masks: -p <secret>, setClientPassword <user> <secret>, init … <admin-password>
 */
export function redactCliArgs(args) {
  const out = []
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i])
    if (a === '-p' && i + 1 < args.length) {
      out.push('-p', '***')
      i++
      continue
    }
    if (a === 'setClientPassword' && i + 2 < args.length) {
      out.push(a, String(args[i + 1]), '***')
      i += 2
      continue
    }
    if (a === 'init' && i + 3 < args.length) {
      // init <file> <admin-user> <admin-password>
      out.push(a, String(args[i + 1]), String(args[i + 2]), '***')
      i += 3
      continue
    }
    out.push(a)
  }
  return out
}

/**
 * Whether mosquitto_ctrl dynsec init should run.
 * Never overwrite an existing DynSec JSON.
 */
export function shouldRunDynsecInit(fileExists, fileNonEmpty) {
  return !fileExists || !fileNonEmpty
}

/**
 * Classify ctrl stderr/stdout for idempotent ensure helpers.
 * Only "already exists" style messages are benign — everything else is hard fail.
 */
export function isBenignAlreadyExists(message) {
  const m = String(message || '').toLowerCase()
  return (
    m.includes('already exists') ||
    m.includes('already present') ||
    m.includes('acl already exists') ||
    (m.includes('exists') && !m.includes('does not exist') && !m.includes('not found'))
  )
}

/**
 * Decide ensure() outcome from exit code + combined output.
 * @returns {'ok'|'exists'|'fail'}
 */
export function classifyEnsureResult(exitCode, output) {
  if (exitCode === 0) return 'ok'
  if (isBenignAlreadyExists(output)) return 'exists'
  return 'fail'
}

/** Admin password must not equal bridge password. */
export function assertDistinctAdminAndBridge(adminPass, bridgePass) {
  if (!adminPass || !bridgePass) throw new Error('admin and bridge passwords are required')
  if (adminPass === bridgePass) {
    throw new Error('MQTT_DYNSEC_ADMIN_PASSWORD must not equal MQTT_BRIDGE_PASSWORD')
  }
}

/**
 * Legacy passwd clients are NOT loaded by DynSec after cutover.
 * Callers must migrate or re-provision — never assume silent retention.
 */
export function legacyPasswdMigrationNote(passwdPathExists) {
  if (!passwdPathExists) {
    return 'No static passwd file found — DynSec-only clients after cutover.'
  }
  return [
    'Static passwd clients will NOT authenticate after DynSec-only cutover.',
    'Migrate each user with createClient <username> -p <EXISTING_PASSWORD> + role/ACLs,',
    'or re-provision boards via Zero Code. Keep a passwd backup for rollback.',
  ].join(' ')
}
