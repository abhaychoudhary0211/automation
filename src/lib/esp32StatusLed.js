/**
 * ESP32-S3 onboard WS2812 status LED fragments for Zero Code sketches.
 *
 * Pin + color order come from the successful physical LED test on the user's
 * ESP32-S3 Dev Module board (Arduino: "ESP32S3 Dev Module"):
 *   GPIO 38 · Adafruit NeoPixel NEO_GRB (verified physical channel order)
 * Do not relabel this as Waveshare S3-Zero — that is a different product.
 *
 * Pure JS — safe to unit-test without Arduino / Vite ?raw imports.
 */

/** @type {{ pin: number, colorOrder: 'NEO_GRB', brightness: number, library: string, libraryUrl: string, boardNote: string }} */
export const ESP32_S3_STATUS_LED = {
  pin: 38,
  colorOrder: 'NEO_GRB',
  brightness: 40,
  library: 'Adafruit NeoPixel',
  libraryUrl: 'https://github.com/adafruit/Adafruit_NeoPixel',
  boardNote: 'ESP32-S3 Dev Module (physical LED test: GPIO38 + NEO_GRB)',
}

/** @deprecated Use ESP32_S3_STATUS_LED — kept for existing imports. */
export const ESP32_S3_ZERO_STATUS_LED = ESP32_S3_STATUS_LED

/**
 * @param {boolean} enabled  true for ESP32-S3 targets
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
bool statusLedBootAnim = false;
`,
      fns: `
void statusLedBegin() {}
void statusLedUpdate() {}
`,
    }
  }

  const pin = ESP32_S3_STATUS_LED.pin
  const bright = ESP32_S3_STATUS_LED.brightness
  const order = ESP32_S3_STATUS_LED.colorOrder

  return {
    include: `#include <Adafruit_NeoPixel.h>\n`,
    headerNote: ` * Status RGB LED: GPIO${pin} WS2812, ${order} (verified physical channel order), brightness ${bright}\n * (${ESP32_S3_STATUS_LED.boardNote})\n`,
    libraryNote: ' + Adafruit NeoPixel',
    globals: `
// Status RGB — pin/order from physical LED test on ESP32-S3 Dev Module
#define STATUS_LED_PIN ${pin}
#define STATUS_LED_BRIGHTNESS ${bright}
Adafruit_NeoPixel statusLed(1, STATUS_LED_PIN, ${order} + NEO_KHZ800);
bool wifiConnecting = false;
bool wifiConnectFailed = false;
bool mqttConnectFailed = false;
bool statusLedBootAnim = false;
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
  statusLedBootAnim = true;
}

/** LED states: Wi-Fi joining = RGB blink; Wi-Fi disconnected = red; Wi-Fi only = blue; MQTT connected = green. */
void statusLedUpdate() {
  // Boot or actively joining/reconnecting to Wi-Fi: RGB animation.
  if (statusLedBootAnim || wifiConnecting) {
    if (millis() - statusLedAnimMs < 280UL) return;
    statusLedAnimMs = millis();

    static const uint8_t COLORS[][3] = {
      {180, 0, 0}, {180, 90, 0}, {180, 180, 0},
      {0, 180, 0}, {0, 120, 180}, {0, 0, 180}, {140, 0, 180},
    };

    const uint8_t n = sizeof(COLORS) / sizeof(COLORS[0]);
    const uint8_t* c = COLORS[statusLedAnimStep % n];
    statusLedAnimStep++;
    statusLedSolid(c[0], c[1], c[2]);
    return;
  }

  // Both Wi-Fi and MQTT connected: green.
  if (WiFi.status() == WL_CONNECTED && mqtt.connected()) {
    mqttConnectFailed = false;
    wifiConnectFailed = false;
    statusLedSolid(0, 160, 0);
    return;
  }

  // Wi-Fi connected but MQTT disconnected: blue.
  if (WiFi.status() == WL_CONNECTED) {
    statusLedSolid(0, 0, 180);
    return;
  }

  // Wi-Fi disconnected: red.
  statusLedSolid(180, 0, 0);
}
`,
  }
}

/**
 * @param {string} ino
 * @param {{ expectLed: boolean, fullSketch?: boolean }} opts
 */
export function assertStatusLedInSketch(ino, opts) {
  const { expectLed, fullSketch = false } = opts
  if (!expectLed) {
    if (/Adafruit_NeoPixel/.test(ino) && !/void statusLedBegin\(\) \{\}/.test(ino)) {
      // classic esp32 stubs only
    }
    if (/STATUS_LED_PIN\s+\d+/.test(ino)) throw new Error('expected no STATUS_LED_PIN hardware')
    return
  }
  const pin = ESP32_S3_STATUS_LED.pin
  const order = ESP32_S3_STATUS_LED.colorOrder
  const checks = [
    [/#include\s*<Adafruit_NeoPixel\.h>/, 'Adafruit_NeoPixel include'],
    [new RegExp(`STATUS_LED_PIN\\s+${pin}`), `GPIO${pin}`],
    [new RegExp(`${order}\\s*\\+\\s*NEO_KHZ800`), `${order} color order`],
    [/STATUS_LED_BRIGHTNESS\s+40/, 'moderate brightness'],
    [/statusLedBegin\s*\(/, 'statusLedBegin'],
    [/statusLed\.begin\s*\(/, 'NeoPixel begin'],
    [/setBrightness\s*\(\s*STATUS_LED_BRIGHTNESS\s*\)/, 'setBrightness'],
    [/statusLedUpdate\s*\(/, 'statusLedUpdate'],
    [/millis\s*\(\s*\)\s*-\s*statusLedAnimMs/, 'non-blocking millis anim'],
    [/statusLedSolid\s*\(\s*0\s*,\s*160\s*,\s*0\s*\)/, 'solid green'],
    [/statusLedSolid\s*\(\s*0\s*,\s*0\s*,\s*180\s*\)/, 'solid blue'],
    [/statusLedSolid\s*\(\s*180\s*,\s*0\s*,\s*0\s*\)/, 'solid red'],
    [/statusLedBootAnim/, 'boot anim flag'],
    [/wifiConnecting/, 'SoftAP/Wi‑Fi join anim'],
    [/WiFi\.status\(\)\s*==\s*WL_CONNECTED\s*&&\s*mqtt\.connected\(\)/, 'green requires Wi‑Fi+MQTT'],
    [/mqtt\.connected\s*\(\s*\)/, 'mqtt.connected gate'],
  ]
  for (const [re, label] of checks) {
    if (!re.test(ino)) throw new Error(`missing: ${label}`)
  }
  if (/NEO_RGB\s*\+\s*NEO_KHZ800/.test(ino)) {
    throw new Error('must use NEO_GRB from physical test, not NEO_RGB')
  }
  if (/\bWaveshare\b/i.test(ino)) {
    throw new Error('do not label board as Waveshare S3-Zero')
  }
  if (fullSketch) {
    const fullChecks = [
      [/statusLedBootAnim\s*=\s*true/, 'boot anim armed in begin'],
      [/statusLedBootAnim\s*=\s*false/, 'boot anim cleared after setup path'],
      [/wifiConnecting\s*=\s*true/, 'wifi connecting assignment'],
      [/mqttConnectFailed\s*=\s*true/, 'mqtt fail assignment'],
      [/wifiConnectFailed\s*=\s*true/, 'wifi fail assignment'],
      [/void setup\(\)[\s\S]*statusLedBegin\s*\(/, 'setup calls statusLedBegin'],
      [/void setup\(\)[\s\S]*statusLedUpdate\s*\(/, 'setup calls statusLedUpdate'],
      [/void loop\(\)[\s\S]*statusLedUpdate\s*\(/, 'loop ticks LED'],
      [/void startPortal\(\)[\s\S]*statusLedUpdate\s*\(/, 'portal ticks LED'],
      [/bool connectHomeWifi[\s\S]*statusLedUpdate\s*\(/, 'wifi join ticks LED'],
      [/void ensureMqtt\(\)[\s\S]*statusLedUpdate\s*\(/, 'mqtt ensure ticks LED'],
      [/setCACert\s*\(\s*NEXUS_ROOT_CA\s*\)/, 'TLS CA preserved'],
    ]
    for (const [re, label] of fullChecks) {
      if (!re.test(ino)) throw new Error(`missing: ${label}`)
    }
  }
}
