/**
 * Waveshare ESP32-S3-Zero onboard WS2812 status LED fragments for Zero Code sketches.
 * Pure JS — safe to unit-test without Arduino / Vite ?raw imports.
 */

/** @type {{ pin: number, colorOrder: 'NEO_RGB', brightness: number, library: string, libraryUrl: string }} */
export const ESP32_S3_ZERO_STATUS_LED = {
  pin: 21,
  colorOrder: 'NEO_RGB',
  brightness: 40,
  library: 'Adafruit NeoPixel',
  libraryUrl: 'https://github.com/adafruit/Adafruit_NeoPixel',
}

/**
 * @param {boolean} enabled  true for ESP32-S3 / S3-Zero targets
 */
export function buildStatusLedFragments(enabled) {
  if (!enabled) {
    return {
      include: '',
      headerNote: '',
      libraryNote: '',
      globals: `
bool wifiConnecting = false;
bool wifiConnectFailed = false;
bool mqttConnectFailed = false;
`,
      fns: `
void statusLedBegin() {}
void statusLedUpdate() {}
`,
    }
  }

  const pin = ESP32_S3_ZERO_STATUS_LED.pin
  const bright = ESP32_S3_ZERO_STATUS_LED.brightness

  return {
    include: `#include <Adafruit_NeoPixel.h>\n`,
    headerNote: ` * Onboard RGB (Waveshare S3-Zero): GPIO${pin} WS2812, NEO_RGB (not GRB), brightness ${bright}\n`,
    libraryNote: ' + Adafruit NeoPixel',
    globals: `
// Waveshare ESP32-S3-Zero onboard WS2812 (RGB order, moderate brightness)
#define STATUS_LED_PIN ${pin}
#define STATUS_LED_BRIGHTNESS ${bright}
Adafruit_NeoPixel statusLed(1, STATUS_LED_PIN, NEO_RGB + NEO_KHZ800);
bool wifiConnecting = false;
bool wifiConnectFailed = false;
bool mqttConnectFailed = false;
uint32_t statusLedAnimMs = 0;
uint8_t statusLedAnimStep = 0;
`,
    fns: `
void statusLedSolid(uint8_t r, uint8_t g, uint8_t b) {
  statusLed.setPixelColor(0, statusLed.Color(r, g, b));
  statusLed.show();
}

void statusLedBegin() {
  statusLed.begin();
  statusLed.setBrightness(STATUS_LED_BRIGHTNESS);
  statusLed.clear();
  statusLed.show();
  statusLedAnimMs = millis();
  statusLedAnimStep = 0;
}

/** Non-blocking: SoftAP / joining → color cycle; Wi‑Fi+MQTT → green; fail → red. */
void statusLedUpdate() {
  // Immediate derive from live Wi‑Fi / MQTT (green only while mqtt.connected())
  if (portalMode || wifiConnecting) {
    if (millis() - statusLedAnimMs < 280UL) return;
    statusLedAnimMs = millis();
    static const uint8_t COLORS[][3] = {
      {180, 0, 0}, {180, 90, 0}, {180, 180, 0}, {0, 180, 0}, {0, 120, 180}, {0, 0, 180}, {140, 0, 180},
    };
    const uint8_t n = sizeof(COLORS) / sizeof(COLORS[0]);
    const uint8_t* c = COLORS[statusLedAnimStep % n];
    statusLedAnimStep++;
    statusLedSolid(c[0], c[1], c[2]);
    return;
  }
  if (WiFi.status() != WL_CONNECTED) {
    statusLedSolid(180, 0, 0);
    return;
  }
  if (mqtt.connected()) {
    mqttConnectFailed = false;
    statusLedSolid(0, 160, 0);
    return;
  }
  if (mqttConnectFailed || wifiConnectFailed) {
    statusLedSolid(180, 0, 0);
    return;
  }
  // Wi‑Fi up, MQTT still connecting — keep cycling
  if (millis() - statusLedAnimMs < 280UL) return;
  statusLedAnimMs = millis();
  static const uint8_t COLORS2[][3] = {
    {180, 0, 0}, {180, 90, 0}, {180, 180, 0}, {0, 180, 0}, {0, 120, 180}, {0, 0, 180}, {140, 0, 180},
  };
  const uint8_t n2 = sizeof(COLORS2) / sizeof(COLORS2[0]);
  const uint8_t* c2 = COLORS2[statusLedAnimStep % n2];
  statusLedAnimStep++;
  statusLedSolid(c2[0], c2[1], c2[2]);
}
`,
  }
}

/**
 * Assertions shared by unit tests — verify LED fragments and/or full .ino.
 * @param {string} ino
 * @param {{ expectLed: boolean, fullSketch?: boolean }} opts
 */
export function assertStatusLedInSketch(ino, opts) {
  const { expectLed, fullSketch = false } = opts
  if (!expectLed) {
    if (/Adafruit_NeoPixel/.test(ino)) throw new Error('expected no Adafruit_NeoPixel')
    if (/STATUS_LED_PIN/.test(ino)) throw new Error('expected no STATUS_LED_PIN')
    return
  }
  const checks = [
    [/#include\s*<Adafruit_NeoPixel\.h>/, 'Adafruit_NeoPixel include'],
    [/STATUS_LED_PIN\s+21/, 'GPIO21'],
    [/NEO_RGB\s*\+\s*NEO_KHZ800/, 'NEO_RGB color order'],
    [/STATUS_LED_BRIGHTNESS\s+40/, 'moderate brightness'],
    [/statusLedBegin\s*\(/, 'statusLedBegin'],
    [/statusLed\.begin\s*\(/, 'NeoPixel begin'],
    [/setBrightness\s*\(\s*STATUS_LED_BRIGHTNESS\s*\)/, 'setBrightness'],
    [/statusLedUpdate\s*\(/, 'statusLedUpdate'],
    [/millis\s*\(\s*\)\s*-\s*statusLedAnimMs/, 'non-blocking millis anim'],
    [/statusLedSolid\s*\(\s*0\s*,\s*160\s*,\s*0\s*\)/, 'solid green'],
    [/statusLedSolid\s*\(\s*180\s*,\s*0\s*,\s*0\s*\)/, 'solid red'],
    [/mqttConnectFailed/, 'mqtt fail flag declared'],
    [/wifiConnectFailed/, 'wifi fail flag declared'],
    [/wifiConnecting/, 'wifi connecting flag declared'],
    [/mqtt\.connected\s*\(\s*\)/, 'mqtt.connected gate for green'],
  ]
  for (const [re, label] of checks) {
    if (!re.test(ino)) throw new Error(`missing: ${label}`)
  }
  if (/NEO_GRB\s*\+\s*NEO_KHZ800/.test(ino)) {
    throw new Error('must not use NEO_GRB for S3-Zero')
  }
  if (fullSketch) {
    const fullChecks = [
      [/mqttConnectFailed\s*=\s*true/, 'mqtt fail assignment'],
      [/wifiConnectFailed\s*=\s*true/, 'wifi fail assignment'],
      [/wifiConnecting\s*=\s*true/, 'wifi connecting assignment'],
      [/void loop\(\)[\s\S]*statusLedUpdate/, 'loop ticks LED'],
      [/bool connectHomeWifi[\s\S]*statusLedUpdate/, 'wifi join ticks LED'],
    ]
    for (const [re, label] of fullChecks) {
      if (!re.test(ino)) throw new Error(`missing: ${label}`)
    }
  }
}
