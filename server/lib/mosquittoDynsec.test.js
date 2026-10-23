/**
 * Unit tests for DynSec command builders + credential seal (no live broker).
 * Run: node --test server/lib/mosquittoDynsec.test.js
 */
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import {
  boardRoleName,
  buildRegisterBoardCommands,
  isDynsecConfigured,
  sealBoardPassword,
  unsealBoardPassword,
} from './mosquittoDynsec.js'

describe('boardRoleName', () => {
  it('scopes role to board id', () => {
    assert.equal(boardRoleName('nxb-abc'), 'role-board-nxb-abc')
  })
})

describe('buildRegisterBoardCommands', () => {
  it('creates least-privilege ACLs on boards/<id>/# only', () => {
    const cmds = buildRegisterBoardCommands('nxb-deadbeef', 'secret-pass')
    assert.ok(cmds.some((c) => c.command === 'createRole' && c.rolename === 'role-board-nxb-deadbeef'))
    assert.ok(cmds.some((c) => c.command === 'createClient' && c.username === 'nxb-deadbeef'))
    const roleAdd = cmds.find((c) => c.command === 'addClientRole')
    assert.ok(roleAdd)
    assert.equal(roleAdd.priority, 1)

    const acls = cmds.filter((c) => c.command === 'addRoleACL')
    assert.equal(acls.length, 4)
    for (const a of acls) {
      assert.equal(a.topic, 'boards/nxb-deadbeef/#')
      assert.equal(a.allow, true)
      assert.equal(a.priority, 1)
    }
    const types = new Set(acls.map((a) => a.acltype))
    assert.ok(types.has('publishClientSend'))
    assert.ok(types.has('publishClientReceive'))
    assert.ok(types.has('subscribePattern'))
    assert.ok(types.has('unsubscribePattern'))

    // Must not grant devices/# or boards/#
    assert.ok(!acls.some((a) => a.topic === 'boards/#' || a.topic === 'devices/#'))
  })

  it('supports multi-relay under one board topic tree', () => {
    const cmds = buildRegisterBoardCommands('nxb-multi', 'x')
    const topic = cmds.find((c) => c.command === 'addRoleACL')?.topic
    assert.equal(topic, 'boards/nxb-multi/#')
  })
})

describe('isDynsecConfigured', () => {
  const keys = [
    'MQTT_BROKER_URL',
    'MQTT_DYNSEC_ADMIN_USERNAME',
    'MQTT_DYNSEC_ADMIN_PASSWORD',
    'MQTT_DYNSEC_BROKER_URL',
  ]
  let saved

  before(() => {
    saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
  })
  after(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })

  it('requires broker URL and admin credentials (not bridge)', () => {
    delete process.env.MQTT_BROKER_URL
    delete process.env.MQTT_DYNSEC_BROKER_URL
    delete process.env.MQTT_DYNSEC_ADMIN_USERNAME
    delete process.env.MQTT_DYNSEC_ADMIN_PASSWORD
    assert.equal(isDynsecConfigured(), false)

    process.env.MQTT_BROKER_URL = 'mqtts://mqtt.example:8883'
    process.env.MQTT_DYNSEC_ADMIN_USERNAME = 'nexus_dynsec_admin'
    process.env.MQTT_DYNSEC_ADMIN_PASSWORD = 'admin-secret'
    assert.equal(isDynsecConfigured(), true)
  })
})

describe('sealBoardPassword / unsealBoardPassword', () => {
  const key = 'MQTT_BOARD_CREDENTIALS_KEY'
  let saved

  before(() => {
    saved = process.env[key]
  })
  after(() => {
    if (saved === undefined) delete process.env[key]
    else process.env[key] = saved
  })

  it('returns null seal when key missing', () => {
    delete process.env[key]
    assert.equal(sealBoardPassword('hello'), null)
  })

  it('round-trips with AES-GCM when key set', () => {
    process.env[key] = 'test-board-credentials-key-32chars!!'
    const sealed = sealBoardPassword('mqtt-plain-pass')
    assert.ok(typeof sealed === 'string' && sealed.length > 20)
    assert.equal(unsealBoardPassword(sealed), 'mqtt-plain-pass')
  })
})
