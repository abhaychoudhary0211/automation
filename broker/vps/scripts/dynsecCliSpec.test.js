/**
 * Tests for DynSec CLI argument contract + init helpers (no live broker).
 * Run: node --test broker/vps/scripts/dynsecCliSpec.test.js
 *
 * createClient order verified against dynsec_client__create in eclipse-mosquitto
 * (username = argv[0]; -p parsed from subsequent args). Docker binary not
 * available on this agent host — source + official examples are the authority.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  ACL_TYPES,
  BRIDGE_ROLE,
  BRIDGE_TOPICS,
  DEFAULT_ACL_PRIORITY,
  DYNSEC_FILE_MODE,
  MOSQUITTO_UID,
  addClientRoleArgs,
  addRoleAclArgs,
  assertDistinctAdminAndBridge,
  bridgeAclCommandList,
  classifyEnsureResult,
  createClientArgs,
  createRoleArgs,
  enableClientArgs,
  initArgs,
  isBenignAlreadyExists,
  legacyPasswdMigrationNote,
  redactCliArgs,
  setClientPasswordArgs,
  shouldRunDynsecInit,
} from './dynsecCliSpec.js'

describe('official CLI argument order', () => {
  it('init: dynsec init <file> <admin> <password>', () => {
    assert.deepEqual(initArgs('/mosquitto/config/dynamic-security.json', 'admin', 'secret'), [
      'dynsec',
      'init',
      '/mosquitto/config/dynamic-security.json',
      'admin',
      'secret',
    ])
  })

  it('createClient: username then -p password (dynsec_client__create)', () => {
    // Verified: username = argv[0]; -p is a following flag — NOT -p before username
    assert.deepEqual(createClientArgs('nexus_bridge', 'bridge-pass'), [
      'createClient',
      'nexus_bridge',
      '-p',
      'bridge-pass',
    ])
    assert.notDeepEqual(createClientArgs('nexus_bridge', 'bridge-pass'), [
      'createClient',
      '-p',
      'bridge-pass',
      'nexus_bridge',
    ])
  })

  it('setClientPassword: username then password', () => {
    assert.deepEqual(setClientPasswordArgs('nexus_bridge', 'bridge-pass'), [
      'setClientPassword',
      'nexus_bridge',
      'bridge-pass',
    ])
  })

  it('createRole / enableClient', () => {
    assert.deepEqual(createRoleArgs(BRIDGE_ROLE), ['createRole', BRIDGE_ROLE])
    assert.deepEqual(enableClientArgs('nexus_bridge'), ['enableClient', 'nexus_bridge'])
  })

  it('addRoleACL includes allow|deny and priority', () => {
    assert.deepEqual(
      addRoleAclArgs(BRIDGE_ROLE, 'publishClientSend', 'boards/#', 'allow', 1),
      ['addRoleACL', BRIDGE_ROLE, 'publishClientSend', 'boards/#', 'allow', '1'],
    )
    assert.throws(() => addRoleAclArgs(BRIDGE_ROLE, 'publishClientSend', 'boards/#', 'allow', 1.5))
    assert.throws(() => addRoleAclArgs(BRIDGE_ROLE, 'publishClientSend', 'boards/#', 'maybe', 1))
  })

  it('addClientRole includes priority', () => {
    assert.deepEqual(addClientRoleArgs('nexus_bridge', BRIDGE_ROLE, 1), [
      'addClientRole',
      'nexus_bridge',
      BRIDGE_ROLE,
      '1',
    ])
  })
})

describe('ACL priority coverage for bridge', () => {
  it('emits all acl types × topics with explicit priority', () => {
    const cmds = bridgeAclCommandList()
    assert.equal(cmds.length, ACL_TYPES.length * BRIDGE_TOPICS.length)
    for (const cmd of cmds) {
      assert.equal(cmd[0], 'addRoleACL')
      assert.equal(cmd[4], 'allow')
      assert.equal(cmd[5], String(DEFAULT_ACL_PRIORITY))
      assert.ok(ACL_TYPES.includes(cmd[2]))
      assert.ok(BRIDGE_TOPICS.includes(cmd[3]))
    }
  })
})

describe('secret redaction for logs', () => {
  it('masks -p password and setClientPassword / init secrets', () => {
    assert.deepEqual(redactCliArgs(createClientArgs('nexus_bridge', 'super-secret')), [
      'createClient',
      'nexus_bridge',
      '-p',
      '***',
    ])
    assert.deepEqual(redactCliArgs(setClientPasswordArgs('nexus_bridge', 'super-secret')), [
      'setClientPassword',
      'nexus_bridge',
      '***',
    ])
    assert.deepEqual(
      redactCliArgs(initArgs('/mosquitto/config/dynamic-security.json', 'admin', 'admin-secret')),
      ['dynsec', 'init', '/mosquitto/config/dynamic-security.json', 'admin', '***'],
    )
    const joined = redactCliArgs(createClientArgs('u', 'no-leak-please')).join(' ')
    assert.equal(joined.includes('no-leak-please'), false)
  })
})

describe('init idempotency helpers', () => {
  it('skips init when DynSec JSON already exists and is non-empty', () => {
    assert.equal(shouldRunDynsecInit(false, false), true)
    assert.equal(shouldRunDynsecInit(true, false), true)
    assert.equal(shouldRunDynsecInit(true, true), false)
  })

  it('classifies ensure results — only already-exists is soft', () => {
    assert.equal(classifyEnsureResult(0, ''), 'ok')
    assert.equal(classifyEnsureResult(1, 'Error: Role already exists'), 'exists')
    assert.equal(classifyEnsureResult(1, 'ACL already exists'), 'exists')
    assert.equal(classifyEnsureResult(1, 'Connection refused'), 'fail')
    assert.equal(classifyEnsureResult(1, 'Client does not exist'), 'fail')
    assert.equal(classifyEnsureResult(1, 'Unknown error'), 'fail')
    assert.equal(isBenignAlreadyExists('already present'), true)
  })

  it('repeated ensure of same role/ACL is ok via exists classification', () => {
    const first = classifyEnsureResult(0, '')
    const second = classifyEnsureResult(1, 'Role already exists')
    assert.equal(first, 'ok')
    assert.equal(second, 'exists')
  })
})

describe('failure handling', () => {
  it('rejects identical admin and bridge passwords', () => {
    assert.throws(() => assertDistinctAdminAndBridge('same', 'same'), /must not equal/)
    assert.doesNotThrow(() => assertDistinctAdminAndBridge('admin', 'bridge'))
  })

  it('createClient / init throw when args missing', () => {
    assert.throws(() => createClientArgs('', 'x'))
    assert.throws(() => initArgs('/f', 'a', ''))
  })
})

describe('legacy passwd retention warning', () => {
  it('documents that passwd clients are not silently kept', () => {
    const note = legacyPasswdMigrationNote(true)
    assert.match(note, /will NOT authenticate/i)
    assert.match(note, /createClient <username> -p/)
    assert.match(legacyPasswdMigrationNote(false), /No static passwd/)
  })
})

describe('file permissions constants', () => {
  it('uses restrictive 0640 and mosquitto uid 1883', () => {
    assert.equal(DYNSEC_FILE_MODE, 0o640)
    assert.equal(MOSQUITTO_UID, 1883)
  })
})
