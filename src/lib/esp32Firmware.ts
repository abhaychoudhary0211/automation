import type { Device, Room } from '@/types'
import isrgRootX1Pem from '../../firmware/esp32_commercial/isrgrootx1.pem?raw'

export type FirmwareBrokerConfig = {
  host: string
  port: number
  useTls: boolean
  username: string
  password: string
}

export type ZeroCodeDevicePin = {
  device: Device
  relayPin: number
}

/** Chip target for Zero Code downloads */
export type EspChip = 'esp32' | 'esp32s3'

export const ESP_CHIP_OPTIONS: { id: EspChip; label: string; ideBoard: string }[] = [
  { id: 'esp32', label: 'ESP32', ideBoard: 'ESP32 Dev Module' },
  { id: 'esp32s3', label: 'ESP32-S3', ideBoard: 'ESP32S3 Dev Module' },
]

/** Default = VPS Mosquitto (production). Override in Credentials if needed. */
export const defaultLabBroker = (): FirmwareBrokerConfig => ({
  host: 'mqtt.iamabhay0211.site',
  port: 8883,
  useTls: true,
  username: 'nexus',
  password: 'CHANGE_ME',
})

/** @deprecated alias — same as defaultLabBroker (now VPS-first) */
export const defaultVpsBroker = defaultLabBroker

export function deviceTopic(device: Device): string {
  return device.mqttTopic?.trim() || `homes/${device.homeId}/devices/${device.id}`
}

/**
 * SoftAP setup portal + MQTT GPIO control.
 *
 * Flow: phone joins AP_SSID → open http://192.168.4.1 → pick home Wi‑Fi → Upload
 * → ESP joins router → MQTT → Nexus dashboard toggles relays.
 *
 * Note: while on the ESP hotspot the phone has no internet, so the setup page is
 * served by the ESP (Nexus-styled). After Upload, use the real Nexus site on home Wi‑Fi.
 */
export function generateBoardIno(opts: {
  boardLabel: string
  pins: ZeroCodeDevicePin[]
  broker: FirmwareBrokerConfig
  /** SoftAP the phone joins for setup (not the home router). */
  apSsid: string
  apPass: string
  /** Hardware: classic ESP32 or ESP32-S3 */
  chip?: EspChip
}): string {
  const { boardLabel, pins, broker, apSsid, apPass, chip = 'esp32' } = opts
  if (!pins.length) throw new Error('Select at least one device')

  const softAp = (apSsid.trim() || 'Nexus-Setup').slice(0, 32)
  const softApPass = apPass.length >= 8 ? apPass : 'nexus1234'
  const isS3 = chip === 'esp32s3'
  const ideBoard = isS3 ? 'ESP32S3 Dev Module' : 'ESP32 Dev Module'
  const chipLabel = isS3 ? 'ESP32-S3' : 'ESP32'
  const caBlock = broker.useTls
    ? `// Let's Encrypt ISRG Root X1 — mqtts without setInsecure()
static const char ISRG_ROOT_X1[] PROGMEM = R"EOF(
${String(isrgRootX1Pem).trim()}
)EOF";
`
    : ''

  const serialSetup = isS3
    ? `  Serial.begin(115200);
  // ESP32-S3 USB-CDC: enable "USB CDC On Boot" in Arduino IDE if Serial is blank
#if defined(ARDUINO_USB_CDC_ON_BOOT) && (ARDUINO_USB_CDC_ON_BOOT == 1)
  delay(2000);
#else
  delay(500);
#endif`
    : `  Serial.begin(115200);
  delay(300);`

  const softApStart = isS3
    ? `  WiFi.mode(WIFI_AP_STA);
  WiFi.setSleep(false);
  // ESP32-S3: fixed channel + max 4 clients helps SoftAP stability
  WiFi.softAP(AP_SSID, AP_PASS, 1, 0, 4);
  delay(300);`
    : `  WiFi.mode(WIFI_AP_STA);
  WiFi.setSleep(false);
  WiFi.softAP(AP_SSID, AP_PASS);
  delay(200);`

  const deviceBlocks = pins
    .map((p, i) => {
      const n = i + 1
      const topic = deviceTopic(p.device)
      return `// ${escapeC(p.device.name)}
#define RELAYPIN_${n}   ${p.relayPin}
const char* MQTT_TOPIC_${n} = "${escapeC(topic)}";
bool powerOn_${n} = false;`
    })
    .join('\n\n')

  const applyFns = pins
    .map((_, i) => {
      const n = i + 1
      return `void publishState_${n}() {
  if (!mqtt.connected()) return;
  StaticJsonDocument<128> doc;
  doc["power"] = powerOn_${n};
  char buf[128];
  size_t len = serializeJson(doc, buf);
  String t = String(MQTT_TOPIC_${n}) + "/state";
  mqtt.publish(t.c_str(), buf, len);
}

void applyPower_${n}(bool on) {
  powerOn_${n} = on;
  digitalWrite(RELAYPIN_${n}, on ? HIGH : LOW);
  Serial.printf("[relay ${n}] %s\\n", on ? "ON" : "OFF");
  publishState_${n}();
}`
    })
    .join('\n\n')

  const onMessageBody = pins
    .map((_, i) => {
      const n = i + 1
      return `  if (String(topic) == String(MQTT_TOPIC_${n}) + "/set") {
    if (doc.containsKey("power")) applyPower_${n}(doc["power"].as<bool>());
    return;
  }`
    })
    .join('\n')

  const pinModes = pins
    .map((_, i) => `  pinMode(RELAYPIN_${i + 1}, OUTPUT);\n  applyPower_${i + 1}(false);`)
    .join('\n')

  const subscribes = pins
    .map((_, i) => {
      const n = i + 1
      return `    {
      String setT = String(MQTT_TOPIC_${n}) + "/set";
      String stT = String(MQTT_TOPIC_${n}) + "/status";
      mqtt.publish(stT.c_str(), "online", true);
      mqtt.subscribe(setT.c_str(), 1);
      publishState_${n}();
    }`
    })
    .join('\n')

  const lwtTopic = `${deviceTopic(pins[0].device)}/status`

  return `/**
 * Nexus Home — Zero Code (SoftAP setup + MQTT)
 * Room/board: ${escapeC(boardLabel)}
 * Chip: ${chipLabel}
 * Devices: ${pins.map((p) => p.device.name).join(', ')}
 *
 * Arduino IDE:
 *   Board → ${ideBoard}
${isS3 ? ' *   Tools → USB CDC On Boot → Enabled (if Serial Monitor is blank)\n' : ''} *   Libraries: PubSubClient, ArduinoJson
 *
 * SETUP
 * 1) Flash this sketch to your ${chipLabel}.
 * 2) Phone Wi‑Fi → join "${escapeC(softAp)}" / pass "${escapeC(softApPass)}"
 * 3) Browser → http://192.168.4.1  (Nexus setup page on the ESP)
 * 4) Pick your home router SSID + password → Upload
 * 5) Phone back to home Wi‑Fi → open Nexus Home app → toggle devices
 *
 * Hold BOOT (GPIO0) ~3s after boot to clear saved Wi‑Fi and re-open setup.
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// SoftAP (phone connects here for setup — NOT your home router)
const char* AP_SSID = "${escapeC(softAp)}";
const char* AP_PASS = "${escapeC(softApPass)}";

// MQTT (from Nexus Credentials)
const bool USE_TLS = ${broker.useTls ? 'true' : 'false'};
const char* MQTT_HOST = "${escapeC(broker.host)}";
const uint16_t MQTT_PORT = ${broker.port};
const char* MQTT_USER = "${escapeC(broker.username)}";
const char* MQTT_PASS_MQTT = "${escapeC(broker.password)}";
const char* MQTT_LWT = "${escapeC(lwtTopic)}";

${caBlock}
${deviceBlocks}

Preferences prefs;
WebServer server(80);
DNSServer dnsServer;
WiFiClient wifiClientPlain;
WiFiClientSecure wifiClientTls;
PubSubClient mqtt;

bool portalMode = false;
String savedSsid;
String savedPass;

void startPortal(); // forward decl (used by handleSave)

${applyFns}

void onMessage(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, payload, length)) return;
${onMessageBody}
}

void ensureMqtt() {
  while (!mqtt.connected()) {
    uint64_t mac = ESP.getEfuseMac();
    String clientId = String("nexus-board-") + String((uint32_t)(mac >> 16), HEX) + String((uint16_t)mac, HEX);
    Serial.printf("[mqtt] %s:%u...\\n", MQTT_HOST, MQTT_PORT);
    if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS_MQTT, MQTT_LWT, 1, true, "offline")) {
${subscribes}
      Serial.println("[mqtt] ok — Nexus can control GPIOs");
    } else {
      Serial.printf("[mqtt] fail rc=%d\\n", mqtt.state());
      delay(2500);
    }
  }
}

bool connectHomeWifi(const String& ssid, const String& pass, uint32_t timeoutMs = 25000) {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.disconnect(true, true);
  delay(200);
  WiFi.begin(ssid.c_str(), pass.c_str());
  uint32_t start = millis();
  Serial.printf("[wifi] joining %s", ssid.c_str());
  while (WiFi.status() != WL_CONNECTED && millis() - start < timeoutMs) {
    delay(400);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[wifi] ok %s\\n", WiFi.localIP().toString().c_str());
    return true;
  }
  Serial.println("[wifi] failed");
  return false;
}

String htmlEscape(const String& s) {
  String o;
  for (size_t i = 0; i < s.length(); i++) {
    char c = s[i];
    if (c == '&') o += "&amp;";
    else if (c == '<') o += "&lt;";
    else if (c == '>') o += "&gt;";
    else if (c == '"') o += "&quot;";
    else o += c;
  }
  return o;
}

String buildPortalPage() {
  int n = WiFi.scanNetworks();
  String opts;
  for (int i = 0; i < n; i++) {
    String ssid = WiFi.SSID(i);
    if (!ssid.length()) continue;
    opts += "<option value=\\"" + htmlEscape(ssid) + "\\">" + htmlEscape(ssid) +
            " (" + String(WiFi.RSSI(i)) + " dBm)</option>";
  }
  if (!opts.length()) opts = "<option value=\\"\\">No networks found — refresh</option>";

  String page;
  page += "<!DOCTYPE html><html><head><meta charset=utf-8>";
  page += "<meta name=viewport content=\\"width=device-width,initial-scale=1\\">";
  page += "<title>Nexus Home Setup</title><style>";
  page += "body{font-family:system-ui,sans-serif;background:#f4f7f6;margin:0;padding:24px;color:#122}";
  page += ".card{max-width:420px;margin:0 auto;background:#fff;border-radius:16px;padding:24px;";
  page += "box-shadow:0 8px 30px rgba(0,0,0,.08)}";
  page += "h1{font-size:1.4rem;margin:0 0 4px;color:#0d6b5c}";
  page += "p{color:#567;font-size:.9rem;line-height:1.45}";
  page += "label{display:block;font-size:.7rem;font-weight:700;letter-spacing:.04em;";
  page += "text-transform:uppercase;color:#789;margin:14px 0 6px}";
  page += "select,input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #cde;";
  page += "border-radius:12px;font-size:1rem;background:#f8fbfa}";
  page += "button{margin-top:18px;width:100%;padding:14px;border:0;border-radius:12px;";
  page += "background:#0d6b5c;color:#fff;font-weight:700;font-size:1rem}";
  page += ".hint{font-size:.75rem;color:#89a;margin-top:12px}";
  page += "</style></head><body><div class=card>";
  page += "<h1>Nexus Home</h1>";
  page += "<p>Connect this ESP32 to your internet Wi‑Fi. After Upload, join that same Wi‑Fi "
          "on your phone and open the Nexus Home app to control devices.</p>";
  page += "<form method=POST action=/save>";
  page += "<label>Internet Wi‑Fi (SSID)</label><select name=ssid required>" + opts + "</select>";
  page += "<label>Password</label><input type=password name=pass placeholder=\\"Router password\\">";
  page += "<button type=submit>Upload</button></form>";
  page += "<p class=hint>Setup hotspot: ${escapeC(softAp)} · Portal IP 192.168.4.1</p>";
  page += "</div></body></html>";
  return page;
}

void handleRoot() { server.send(200, "text/html", buildPortalPage()); }
void handleRedirect() {
  server.sendHeader("Location", "http://192.168.4.1/", true);
  server.send(302, "text/plain", "");
}

void handleSave() {
  if (!server.hasArg("ssid")) {
    server.send(400, "text/plain", "ssid required");
    return;
  }
  String ssid = server.arg("ssid");
  String pass = server.hasArg("pass") ? server.arg("pass") : "";
  server.send(200, "text/html",
    "<!DOCTYPE html><html><body style=\\"font-family:system-ui;padding:2rem\\">"
    "<h1>Nexus Home</h1><p>Connecting to <b>" + htmlEscape(ssid) +
    "</b>… LED/Serial will show status. Then join that Wi‑Fi on your phone and open Nexus Home.</p>"
    "</body></html>");
  delay(400);

  prefs.begin("nexus", false);
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  prefs.end();

  dnsServer.stop();
  server.stop();
  portalMode = false;

  if (connectHomeWifi(ssid, pass)) {
    savedSsid = ssid;
    savedPass = pass;
  } else {
    startPortal();
  }
}

void startPortal() {
  portalMode = true;
${softApStart}
  IPAddress ip = WiFi.softAPIP();
  Serial.printf("[portal] SoftAP %s  open http://%s\\n", AP_SSID, ip.toString().c_str());

  dnsServer.start(53, "*", ip);
  server.on("/", HTTP_GET, handleRoot);
  server.on("/save", HTTP_POST, handleSave);
  server.on("/generate_204", handleRedirect);      // Android captive
  server.on("/hotspot-detect.html", handleRedirect); // Apple
  server.onNotFound(handleRedirect);
  server.begin();
}

void loadSavedWifi() {
  prefs.begin("nexus", true);
  savedSsid = prefs.getString("ssid", "");
  savedPass = prefs.getString("pass", "");
  prefs.end();
}

void clearSavedWifi() {
  prefs.begin("nexus", false);
  prefs.clear();
  prefs.end();
  savedSsid = "";
  savedPass = "";
  Serial.println("[wifi] credentials cleared");
}

void checkBootClear() {
  // Hold BOOT (GPIO0) low ~3s to factory-reset Wi‑Fi
  pinMode(0, INPUT_PULLUP);
  uint32_t t0 = millis();
  while (digitalRead(0) == LOW && millis() - t0 < 3500) delay(10);
  if (millis() - t0 >= 3000) {
    clearSavedWifi();
  }
}

void setupMqttClient() {
  if (USE_TLS) {
    wifiClientTls.setCACert(ISRG_ROOT_X1);
    mqtt.setClient(wifiClientTls);
  } else {
    mqtt.setClient(wifiClientPlain);
  }
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(512);
}

void setup() {
${serialSetup}
  Serial.println("\\n[nexus] Zero Code SoftAP boot (${chipLabel})");
${pinModes}
  checkBootClear();
  loadSavedWifi();
  setupMqttClient();

  if (savedSsid.length() && connectHomeWifi(savedSsid, savedPass)) {
    portalMode = false;
  } else {
    startPortal();
  }
}

void loop() {
  if (portalMode) {
    dnsServer.processNextRequest();
    server.handleClient();
    return;
  }
  if (WiFi.status() != WL_CONNECTED) {
    if (savedSsid.length()) connectHomeWifi(savedSsid, savedPass, 12000);
    else startPortal();
    return;
  }
  if (!mqtt.connected()) ensureMqtt();
  mqtt.loop();
}
`
}

/** @deprecated single-device helper */
export function generateDeviceIno(
  device: Device,
  broker: FirmwareBrokerConfig,
  roomName?: string,
  relayPin = 26,
): string {
  return generateBoardIno({
    boardLabel: roomName ? `${roomName} / ${device.name}` : device.name,
    pins: [{ device, relayPin }],
    broker,
    apSsid: 'Nexus-Setup',
    apPass: 'nexus1234',
  })
}

export function downloadIno(filename: string, contents: string) {
  const blob = new Blob([contents], { type: 'text/x-arduino' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename.endsWith('.ino') ? filename : `${filename}.ino`
  a.click()
  URL.revokeObjectURL(url)
}

export function inoFilename(device: Device, room?: Room | null) {
  const base = sanitizeFilename(room ? `${room.name}_${device.name}` : device.name)
  return `nexus_${base}.ino`
}

export function boardInoFilename(label: string, chip: EspChip = 'esp32') {
  const chipTag = chip === 'esp32s3' ? 'esp32s3' : 'esp32'
  return `nexus_${sanitizeFilename(label) || 'board'}_${chipTag}.ino`
}

function sanitizeFilename(name: string) {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40) || 'device'
  )
}

function escapeC(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}
