/**
 * Validates the *actual* Zero Code generator output (not just LED helper fragments).
 * Loader: ./rawImportStub.mjs (registered via package.json --import).
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  ESP32_S3_STATUS_LED,
  assertStatusLedInSketch,
} from './esp32StatusLed.js'
import { generateZeroCodeBundle } from './esp32ZeroCodeBundle.ts'

const sampleBoard = () => ({
  boardId: 'nxb-genled01',
  mqttUsername: 'nxb-genled01',
  mqttPassword: 'test-pass-not-real',
  boardStatusTopic: 'boards/nxb-genled01/status',
  relays: [
    {
      switchId: 'sw1',
      name: 'Lamp',
      type: 'switch',
      relayPin: 12,
      mqttTopic: 'boards/nxb-genled01/sw1',
    },
    {
      switchId: 'sw2',
      name: 'Fan',
      type: 'switch',
      relayPin: 14,
      mqttTopic: 'boards/nxb-genled01/sw2',
    },
  ],
})

describe('generateZeroCodeBundle (esp32s3) — full generated .ino', () => {
  it('embeds tested GPIO + NEO_RGB LED init and all Wi‑Fi/MQTT LED call sites', () => {
    const { ino } = generateZeroCodeBundle({
      boardLabel: 'Living',
      board: sampleBoard(),
      apSsid: 'Nexus-Setup',
      apPass: 'nexus1234',
      chip: 'esp32s3',
    })

    assertStatusLedInSketch(ino, { expectLed: true, fullSketch: true })

    assert.match(ino, new RegExp(`#define STATUS_LED_PIN ${ESP32_S3_STATUS_LED.pin}`))
    assert.match(ino, /\/wifi\/set/)
    assert.match(ino, /reset_wifi/)
    assert.match(ino, /\/wifi\/state/)
    assert.match(ino, /clearSavedWifi\(\)/)
    assert.match(
      ino,
      new RegExp(
        `Adafruit_NeoPixel statusLed\\(1, STATUS_LED_PIN, ${ESP32_S3_STATUS_LED.colorOrder} \\+ NEO_KHZ800\\)`,
      ),
    )
    assert.doesNotMatch(ino, /\bWaveshare\b/i)
    assert.doesNotMatch(ino, /NEO_GRB\s*\+\s*NEO_KHZ800/)

    assert.match(ino, /#define RELAYPIN_1\s+12/)
    assert.match(ino, /#define RELAYPIN_2\s+14/)
    assert.match(ino, /#define SWITCH_ID_1\s+"sw1"/)
    assert.match(ino, /boards\/nxb-genled01\/sw1/)
    assert.match(ino, /setCACert\s*\(\s*NEXUS_ROOT_CA\s*\)/)
    assert.match(ino, /const char\* MQTT_PASS = "test-pass-not-real"/)
  })

  it('classic esp32 sketch keeps relays but no NeoPixel hardware pin', () => {
    const { ino } = generateZeroCodeBundle({
      boardLabel: 'Lab',
      board: sampleBoard(),
      apSsid: 'Nexus-Setup',
      apPass: 'nexus1234',
      chip: 'esp32',
    })
    assert.doesNotMatch(ino, /STATUS_LED_PIN\s+\d+/)
    assert.doesNotMatch(ino, /#include\s*<Adafruit_NeoPixel\.h>/)
    assert.match(ino, /#define RELAYPIN_1\s+12/)
    assert.match(ino, /void statusLedBegin\(\)\s*\{\s*\}/)
  })
})
