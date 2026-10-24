/**
 * Status LED fragment + example sketch contract (no hardware, no Vite ?raw).
 * Run: node --test src/lib/esp32StatusLed.test.js
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ESP32_S3_STATUS_LED,
  assertStatusLedInSketch,
  buildStatusLedFragments,
} from './esp32StatusLed.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')

describe('ESP32_S3_STATUS_LED (physical test constants)', () => {
  it('uses GPIO38 + NEO_RGB (not Waveshare-assumed GRB/other pins)', () => {
    assert.equal(ESP32_S3_STATUS_LED.pin, 38)
    assert.equal(ESP32_S3_STATUS_LED.colorOrder, 'NEO_RGB')
    assert.equal(ESP32_S3_STATUS_LED.brightness, 40)
    assert.match(ESP32_S3_STATUS_LED.boardNote, /ESP32-S3 Dev Module/)
    assert.doesNotMatch(ESP32_S3_STATUS_LED.boardNote, /Waveshare/)
  })
})

describe('buildStatusLedFragments(esp32s3)', () => {
  const led = buildStatusLedFragments(true)
  const sketch = [led.include, led.globals, led.fns].join('\n')

  it('emits NeoPixel init, NEO_RGB, brightness, millis animation', () => {
    assertStatusLedInSketch(sketch, { expectLed: true })
  })

  it('documents Dev Module header — no Waveshare label', () => {
    assert.match(led.headerNote, /GPIO38/)
    assert.match(led.headerNote, /NEO_RGB/)
    assert.doesNotMatch(led.headerNote + led.globals, /\bWaveshare\b/i)
  })

  it('encodes RGB connection animation and all four link states', () => {
    assert.match(led.fns, /statusLedBootAnim \|\| wifiConnecting/)
    assert.match(led.fns, /WiFi\.status\(\) == WL_CONNECTED && mqtt\.connected\(\)/)
    assert.match(led.fns, /statusLedSolid\(0, 160, 0\)/)
    assert.match(
      led.fns,
      /if \(WiFi\.status\(\) == WL_CONNECTED\) \{\s*statusLedSolid\(0, 0, 180\);\s*return;\s*\}/,
    )
    assert.match(
      led.fns,
      /\/\/ Wi-Fi disconnected: red\.\s*statusLedSolid\(180, 0, 0\);/,
    )
  })
})

describe('buildStatusLedFragments(classic esp32)', () => {
  it('omits NeoPixel hardware', () => {
    const led = buildStatusLedFragments(false)
    assert.equal(led.include, '')
    assertStatusLedInSketch(led.include + led.globals + led.fns, { expectLed: false })
    assert.match(led.fns, /void statusLedBegin\(\) \{\}/)
  })
})

describe('firmware example sketch', () => {
  it('includes ESP32-S3 Dev Module status LED contract', () => {
    const ino = readFileSync(
      join(root, 'firmware/esp32_s3_zero_code_example/esp32_s3_zero_code_example.ino'),
      'utf8',
    )
    assertStatusLedInSketch(ino, { expectLed: true, fullSketch: true })
    assert.match(ino, /#define RELAYPIN_1/)
    assert.doesNotMatch(ino, /Waveshare/)
  })
})
