import type { Device, Room } from '@/types'
import nexusHomeH from '../../firmware/arduino/NexusHome/src/NexusHome.h?raw'
import nexusCloudCpp from '../../firmware/arduino/NexusHome/src/NexusCloud.cpp?raw'
import nexusLibraryProps from '../../firmware/arduino/NexusHome/library.properties?raw'
import nexusLibraryReadme from '../../firmware/arduino/NexusHome/README.md?raw'

export type FirmwareBrokerConfig = {
  host: string
  port: number
  useTls: boolean
  /** Shown in sketch as APP_KEY — Mosquitto username under the hood */
  username: string
  /** Shown in sketch as APP_SECRET — Mosquitto password under the hood */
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

/** Defaults for NexusHome library / docs. Bridge env uses MQTT_USERNAME=nexus_bridge. */
export const defaultLabBroker = (): FirmwareBrokerConfig => ({
  host: 'mqtt.iamabhay0211.site',
  port: 8883,
  useTls: true,
  username: 'nexus_bridge',
  password: 'CHANGE_ME',
})

/** @deprecated alias — same as defaultLabBroker (now VPS-first) */
export const defaultVpsBroker = defaultLabBroker

/**
 * Commercial device id: Mosquitto username + topic segment devices/{id}.
 * Prefer mqttTopic when already `devices/<id>`; else Firestore doc id.
 */
export function commercialDeviceId(device: Device): string {
  const t = device.mqttTopic?.trim()
  if (t?.startsWith('devices/')) {
    const seg = t.slice('devices/'.length).split('/').filter(Boolean)[0]
    if (seg) return seg
  }
  return device.id
}

/** Base topic: devices/{deviceId} — append /set|/state|/status in firmware & bridge. */
export function deviceTopic(device: Device): string {
  const t = device.mqttTopic?.trim()
  if (t?.startsWith('devices/')) {
    const seg = t.slice('devices/'.length).split('/').filter(Boolean)[0]
    if (seg) return `devices/${seg}`
  }
  return `devices/${device.id}`
}

export type ZeroCodeBundle = {
  /** Arduino sketch folder name (must match .ino basename) */
  folderName: string
  inoFileName: string
  ino: string
}

/**
 * SoftAP + commercial MQTT contract (one device per ESP).
 * Topics: devices/{DEVICE_ID}/set|state|status
 * Auth: MQTT_USER == DEVICE_ID (Mosquitto ACL %u). Bridge uses nexus_bridge separately.
 * Host/port/CA: NexusHome library (setCACert — never setInsecure).
 */
export function generateZeroCodeBundle(opts: {
  boardLabel: string
  pins: ZeroCodeDevicePin[]
  /** @deprecated unused for ESP auth — bridge-only */
  broker?: FirmwareBrokerConfig
  /** Per-device Mosquitto password (username = DEVICE_ID). Not the bridge password. */
  deviceMqttPass: string
  apSsid: string
  apPass: string
  chip?: EspChip
}): ZeroCodeBundle {
  const { boardLabel, pins, deviceMqttPass, apSsid, apPass, chip = 'esp32' } = opts
  if (pins.length !== 1) {
    throw new Error('Zero Code flashes one device per ESP (commercial ACL: devices/{deviceId}/#)')
  }
  const mqttPass = deviceMqttPass.trim()
  if (!mqttPass || mqttPass === 'CHANGE_ME') {
    throw new Error('Enter this device’s Mosquitto password (create with mosquitto_passwd -b, not -c)')
  }

  const pin = pins[0]
  const deviceId = commercialDeviceId(pin.device)
  const baseTopic = deviceTopic(pin.device)
  const relayPin = pin.relayPin

  const softAp = (apSsid.trim() || `Nexus-${deviceId.slice(-6)}`).slice(0, 32)
  const softApPass = apPass.length >= 8 ? apPass : 'nexus1234'
  const isS3 = chip === 'esp32s3'
  const ideBoard = isS3 ? 'ESP32S3 Dev Module' : 'ESP32 Dev Module'
  const chipLabel = isS3 ? 'ESP32-S3' : 'ESP32'
  const folderName = boardFolderName(boardLabel, chip)

  const serialSetup = isS3
    ? `  Serial.begin(115200);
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
  WiFi.softAP(AP_SSID, AP_PASS, 1, 0, 4);
  delay(300);`
    : `  WiFi.mode(WIFI_AP_STA);
  WiFi.setSleep(false);
  WiFi.softAP(AP_SSID, AP_PASS);
  delay(200);`

  const ino = `/**
 * Nexus Home — Zero Code (commercial MQTT contract)
 * Room: ${escapeC(boardLabel)} · Chip: ${chipLabel}
 * Device: ${escapeC(pin.device.name)} · DEVICE_ID: ${escapeC(deviceId)}
 *
 * Topics: ${escapeC(baseTopic)}/set|state|status
 * MQTT user = DEVICE_ID (ACL devices/%u/#). Bridge account is separate (nexus_bridge).
 *
 * Arduino IDE:
 *   1) Install NexusHome.zip → Sketch → Include Library → Add .ZIP Library
 *   2) Open this folder · Board → ${ideBoard}
${isS3 ? ' *   3) Tools → USB CDC On Boot → Enabled if Serial is blank\n' : ''} *   Libraries: NexusHome, PubSubClient, ArduinoJson
 *
 * Mosquitto (VPS, preserve other users — do NOT use -c):
 *   mosquitto_passwd -b /path/to/passwd ${escapeC(deviceId)} '<same password as MQTT_PASS below>'
 *
 * SoftAP is Wi‑Fi only. Hold BOOT ~3s to clear saved Wi‑Fi.
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <NexusHome.h>

// -------- FACTORY / DEVICE (unique per ESP — matches commercial firmware) --------
const char* DEVICE_ID = "${escapeC(deviceId)}";
const char* MQTT_USER = "${escapeC(deviceId)}"; // must equal DEVICE_ID (ACL %u)
const char* MQTT_PASS = "${escapeC(mqttPass)}"; // per-device Mosquitto password — not nexus_bridge
const int RELAY_PIN = ${relayPin};
const bool RELAY_ACTIVE_HIGH = true;
// SoftAP (home Wi‑Fi only — never MQTT secrets on the portal)
const char* AP_SSID = "${escapeC(softAp)}";
const char* AP_PASS = "${escapeC(softApPass)}";
// ------------------------------------------------------------------------------

Preferences prefs;
WebServer server(80);
DNSServer dnsServer;
WiFiClientSecure wifiClientTls;
PubSubClient mqtt;

String topicSet;
String topicState;
String topicStatus;
bool portalMode = false;
bool powerOn = false;
String savedSsid;
String savedPass;
uint32_t lastStatusHbMs = 0;
uint32_t lastMqttAttempt = 0;

void startPortal();

void applyPower(bool on) {
  powerOn = on;
  digitalWrite(RELAY_PIN, (on == RELAY_ACTIVE_HIGH) ? HIGH : LOW);
  Serial.printf("[relay] %s\\n", on ? "ON" : "OFF");
}

void publishState() {
  if (!mqtt.connected()) return;
  StaticJsonDocument<160> doc;
  doc["power"] = powerOn;
  doc["deviceId"] = DEVICE_ID;
  char buf[160];
  size_t n = serializeJson(doc, buf);
  mqtt.publish(topicState.c_str(), buf, n);
}

void publishOnline() {
  if (!mqtt.connected()) return;
  mqtt.publish(topicStatus.c_str(), "online", true);
  lastStatusHbMs = millis();
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, payload, length)) return;
  if (String(topic) != topicSet) return;
  if (doc.containsKey("power")) {
    applyPower(doc["power"].as<bool>());
    publishState();
  }
}

void ensureMqtt() {
  if (mqtt.connected()) return;
  if (millis() - lastMqttAttempt < 4000UL) return;
  lastMqttAttempt = millis();
  String clientId = String("nexus-") + DEVICE_ID;
  Serial.println("[mqtt] connecting (TLS CA)…");
  if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS, topicStatus.c_str(), 1, true, "offline")) {
    mqtt.subscribe(topicSet.c_str(), 1);
    publishOnline();
    publishState();
    Serial.println("[mqtt] ok");
  } else {
    Serial.printf("[mqtt] fail rc=%d\\n", mqtt.state());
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
  page += "<p>Connect this device to home Wi‑Fi. MQTT credentials are not entered here.</p>";
  page += "<p class=hint>Device ID: <b>" + htmlEscape(String(DEVICE_ID)) + "</b></p>";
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
    "</b>… Then open the Nexus Home app.</p></body></html>");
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
  server.on("/generate_204", handleRedirect);
  server.on("/hotspot-detect.html", handleRedirect);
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
  pinMode(0, INPUT_PULLUP);
  uint32_t t0 = millis();
  while (digitalRead(0) == LOW && millis() - t0 < 3500) delay(10);
  if (millis() - t0 >= 3000) clearSavedWifi();
}

void setupNexusCloud() {
  // Always verify Let's Encrypt CA from NexusHome — never setInsecure()
  wifiClientTls.setCACert(NEXUS_ROOT_CA);
  mqtt.setClient(wifiClientTls);
  mqtt.setServer(NEXUS_HOST, NEXUS_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(512);
  mqtt.setKeepAlive(30);
}

void setup() {
${serialSetup}
  topicSet = String("devices/") + DEVICE_ID + "/set";
  topicState = String("devices/") + DEVICE_ID + "/state";
  topicStatus = String("devices/") + DEVICE_ID + "/status";

  Serial.printf("\\n[nexus] Zero Code boot deviceId=%s (${chipLabel})\\n", DEVICE_ID);
  pinMode(RELAY_PIN, OUTPUT);
  applyPower(false);
  checkBootClear();
  loadSavedWifi();
  setupNexusCloud();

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
  ensureMqtt();
  mqtt.loop();
  if (mqtt.connected() && millis() - lastStatusHbMs > 30000UL) {
    publishOnline();
  }
}
`

  return {
    folderName,
    inoFileName: `${folderName}.ino`,
    ino,
  }
}

/** @deprecated — prefer generateZeroCodeBundle */
export function generateBoardIno(opts: {
  boardLabel: string
  pins: ZeroCodeDevicePin[]
  broker?: FirmwareBrokerConfig
  deviceMqttPass: string
  apSsid: string
  apPass: string
  chip?: EspChip
}): string {
  return generateZeroCodeBundle(opts).ino
}

/** @deprecated single-device helper */
export function generateDeviceIno(
  device: Device,
  deviceMqttPass: string,
  roomName?: string,
  relayPin = 26,
): string {
  return generateBoardIno({
    boardLabel: roomName ? `${roomName} / ${device.name}` : device.name,
    pins: [{ device, relayPin }],
    deviceMqttPass,
    apSsid: 'Nexus-Setup',
    apPass: 'nexus1234',
  })
}

export function downloadIno(filename: string, contents: string) {
  downloadBlob(filename.endsWith('.ino') ? filename : `${filename}.ino`, contents, 'text/x-arduino')
}

/** Sketch only — cloud endpoint comes from the NexusHome library. */
export function downloadZeroCodeZip(bundle: ZeroCodeBundle) {
  const files = [
    { name: `${bundle.folderName}/${bundle.inoFileName}`, contents: bundle.ino },
  ]
  const zip = buildStoreZip(files)
  downloadBlob(`${bundle.folderName}.zip`, zip, 'application/zip')
}

/** One-time Arduino library install (host/port live in NexusCloud.cpp, not a sketch tab). */
export function downloadNexusHomeLibraryZip() {
  const files = [
    { name: 'NexusHome/library.properties', contents: String(nexusLibraryProps) },
    { name: 'NexusHome/README.md', contents: String(nexusLibraryReadme) },
    { name: 'NexusHome/src/NexusHome.h', contents: String(nexusHomeH) },
    { name: 'NexusHome/src/NexusCloud.cpp', contents: String(nexusCloudCpp) },
  ]
  downloadBlob('NexusHome.zip', buildStoreZip(files), 'application/zip')
}

export function inoFilename(device: Device, room?: Room | null) {
  const base = sanitizeFilename(room ? `${room.name}_${device.name}` : device.name)
  return `nexus_${base}.ino`
}

export function boardInoFilename(label: string, chip: EspChip = 'esp32') {
  return `${boardFolderName(label, chip)}.ino`
}

function boardFolderName(label: string, chip: EspChip = 'esp32') {
  const chipTag = chip === 'esp32s3' ? 'esp32s3' : 'esp32'
  return `nexus_${sanitizeFilename(label) || 'board'}_${chipTag}`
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

function downloadBlob(filename: string, contents: string | Uint8Array, mime: string) {
  const blob = new Blob([contents as BlobPart], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/* Minimal ZIP (STORE) so Arduino gets folder + .ino + NexusConfig.h in one download */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  return t
})()

function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function u16le(n: number) {
  const b = new Uint8Array(2)
  b[0] = n & 0xff
  b[1] = (n >>> 8) & 0xff
  return b
}

function u32le(n: number) {
  const b = new Uint8Array(4)
  b[0] = n & 0xff
  b[1] = (n >>> 8) & 0xff
  b[2] = (n >>> 16) & 0xff
  b[3] = (n >>> 24) & 0xff
  return b
}

function concatBytes(parts: Uint8Array[]) {
  const len = parts.reduce((a, p) => a + p.length, 0)
  const out = new Uint8Array(len)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function buildStoreZip(files: { name: string; contents: string }[]): Uint8Array {
  const enc = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0

  for (const f of files) {
    const nameBytes = enc.encode(f.name)
    const data = enc.encode(f.contents)
    const crc = crc32(data)
    const local = concatBytes([
      u32le(0x04034b50),
      u16le(20),
      u16le(0),
      u16le(0),
      u16le(0),
      u16le(0),
      u32le(crc),
      u32le(data.length),
      u32le(data.length),
      u16le(nameBytes.length),
      u16le(0),
      nameBytes,
      data,
    ])
    const central = concatBytes([
      u32le(0x02014b50),
      u16le(20),
      u16le(20),
      u16le(0),
      u16le(0),
      u16le(0),
      u16le(0),
      u32le(crc),
      u32le(data.length),
      u32le(data.length),
      u16le(nameBytes.length),
      u16le(0),
      u16le(0),
      u16le(0),
      u16le(0),
      u32le(0),
      u32le(offset),
      nameBytes,
    ])
    locals.push(local)
    centrals.push(central)
    offset += local.length
  }

  const localDir = concatBytes(locals)
  const centralDir = concatBytes(centrals)
  const end = concatBytes([
    u32le(0x06054b50),
    u16le(0),
    u16le(0),
    u16le(files.length),
    u16le(files.length),
    u32le(centralDir.length),
    u32le(localDir.length),
    u16le(0),
  ])
  return concatBytes([localDir, centralDir, end])
}
