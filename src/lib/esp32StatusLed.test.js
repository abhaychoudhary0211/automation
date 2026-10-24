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
  ESP32_S3_ZERO_STATUS_LED,
  assertStatusLedInSketch,
  buildStatusLedFragments,
} from './esp32StatusLed.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')

describe('ESP32_S3_ZERO_STATUS_LED', () => {
  it('targets GPIO21 RGB moderate brightness', () => {
    assert.equal(ESP32_S3_ZERO_STATUS_LED.pin, 21)
    assert.equal(ESP32_S3_ZERO_STATUS_LED.colorOrder, 'NEO_RGB')
    assert.equal(ESP32_S3_ZERO_STATUS_LED.brightness, 40)
  })
})

describe('buildStatusLedFragments(esp32s3)', () => {
  const led = buildStatusLedFragments(true)
  const sketch = [led.include, led.globals, led.fns].join('\n')

  it('emits NeoPixel init, NEO_RGB, brightness, millis animation', () => {
    assertStatusLedInSketch(sketch, { expectLed: true })
  })

  it('documents header / library notes for generator', () => {
    assert.match(led.headerNote, /GPIO21/)
    assert.match(led.headerNote, /NEO_RGB/)
    assert.match(led.libraryNote, /NeoPixel/)
  })

  it('encodes SoftAP/join cycle vs green vs red transitions', () => {
    assert.match(led.fns, /portalMode \|\| wifiConnecting/)
    assert.match(led.fns, /mqtt\.connected\(\)/)
    assert.match(led.fns, /mqttConnectFailed \|\| wifiConnectFailed/)
    assert.match(led.fns, /statusLedSolid\(0, 160, 0\)/)
    assert.match(led.fns, /statusLedSolid\(180, 0, 0\)/)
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
  it('includes S3-Zero status LED contract', () => {
    const ino = readFileSync(
      join(root, 'firmware/esp32_s3_zero_code_example/esp32_s3_zero_code_example.ino'),
      'utf8',
    )
    assertStatusLedInSketch(ino, { expectLed: true, fullSketch: true })
    assert.match(ino, /#define RELAYPIN_1/)
  })
})
