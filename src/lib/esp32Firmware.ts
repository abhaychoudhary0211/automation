import type { Device, Room } from '@/types'
import nexusHomeH from '../../firmware/arduino/NexusHome/src/NexusHome.h?raw'
import nexusCloudCpp from '../../firmware/arduino/NexusHome/src/NexusCloud.cpp?raw'
import nexusLibraryProps from '../../firmware/arduino/NexusHome/library.properties?raw'
import nexusLibraryReadme from '../../firmware/arduino/NexusHome/README.md?raw'
import {
  ESP32_S3_ZERO_STATUS_LED,
  buildStatusLedFragments,
} from './esp32StatusLed.js'

export { ESP32_S3_ZERO_STATUS_LED }

/** Browser-local bridge notes only — never MQTT login for ESP. */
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

/** Result of POST /api/devices?provisionBoard=1 (mqttPassword shown once). */
export type ProvisionedBoard = {
  boardId: string
  mqttUsername: string
  mqttPassword: string
  boardStatusTopic: string
  relays: {
    switchId: string
    name: string
    type: string
    relayPin: number
    mqttTopic: string
  }[]
  mosquitto?: { note?: string; autoProvisioned?: boolean }
}

export type EspChip = 'esp32' | 'esp32s3'

export const ESP_CHIP_OPTIONS: { id: EspChip; label: string; ideBoard: string }[] = [
  { id: 'esp32', label: 'ESP32', ideBoard: 'ESP32 Dev Module' },
  {
    id: 'esp32s3',
    label: 'ESP32-S3 / S3-Zero',
    ideBoard: 'ESP32S3 Dev Module',
  },
]

export const defaultLabBroker = (): FirmwareBrokerConfig => ({
  host: 'mqtt.iamabhay0211.site',
  port: 8883,
  useTls: true,
  username: 'nexus_bridge',
  password: 'CHANGE_ME',
})

export const defaultVpsBroker = defaultLabBroker

/** Prefer stored mqttTopic (boards/… or devices/…). */
export function deviceTopic(device: Device): string {
  const t = device.mqttTopic?.trim()
  if (t) return t.replace(/\/(set|state|status)$/i, '')
  return `devices/${device.id}`
}

export function commercialDeviceId(device: Device): string {
  const t = deviceTopic(device)
  if (t.startsWith('boards/')) {
    const parts = t.split('/')
    return parts[2] || device.id
  }
  if (t.startsWith('devices/')) {
    return t.slice('devices/'.length).split('/')[0] || device.id
  }
  return device.id
}

export type ZeroCodeBundle = {
  folderName: string
  inoFileName: string
  ino: string
}

/**
 * SoftAP + multi-relay board firmware.
 * MQTT auth = boardId / provisioned password (ACL boards/%u/#).
 * Never uses platform APP_KEY / APP_SECRET or nexus_bridge.
 */
export function generateZeroCodeBundle(opts: {
  boardLabel: string
  board: ProvisionedBoard
  apSsid: string
  apPass: string
  chip?: EspChip
}): ZeroCodeBundle {
  const { boardLabel, board, apSsid, apPass, chip = 'esp32' } = opts
  if (!board.relays.length) throw new Error('Board has no relays')
  if (!board.mqttPassword?.trim()) throw new Error('Missing board MQTT password from provision')

  const boardId = board.boardId
  const mqttUser = board.mqttUsername || boardId
  const mqttPass = board.mqttPassword.trim()
  const softAp = (apSsid.trim() || `Nexus-${boardId.slice(-6)}`).slice(0, 32)
  const softApPass = apPass.length >= 8 ? apPass : 'nexus1234'
  const isS3 = chip === 'esp32s3'
  const ideBoard = isS3 ? 'ESP32S3 Dev Module' : 'ESP32 Dev Module'
  const chipLabel = isS3 ? 'ESP32-S3 / S3-Zero' : 'ESP32'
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

  const led = buildStatusLedFragments(isS3)
  const neoInclude = led.include
  const neoGlobals = led.globals
  const neoFns = led.fns

  const deviceBlocks = board.relays
    .map((r, i) => {
      const n = i + 1
      return `// ${escapeC(r.name)} (switch ${escapeC(r.switchId)})
#define SWITCH_ID_${n}    "${escapeC(r.switchId)}"
#define TOPIC_BASE_${n}   "${escapeC(r.mqttTopic)}"
#define RELAYPIN_${n}     ${r.relayPin}
bool powerOn_${n} = false;`
    })
    .join('\n\n')

  const applyFns = board.relays
    .map((_, i) => {
      const n = i + 1
      return `void publishState_${n}() {
  if (!mqtt.connected()) return;
  StaticJsonDocument<160> doc;
  doc["power"] = powerOn_${n};
  doc["switchId"] = SWITCH_ID_${n};
  doc["boardId"] = BOARD_ID;
  char buf[160];
  size_t len = serializeJson(doc, buf);
  String t = String(TOPIC_BASE_${n}) + "/state";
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

  const onMessageBody = board.relays
    .map((_, i) => {
      const n = i + 1
      return `  if (String(topic) == String(TOPIC_BASE_${n}) + "/set") {
    if (doc.containsKey("power")) applyPower_${n}(doc["power"].as<bool>());
    return;
  }`
    })
    .join('\n')

  const pinModes = board.relays
    .map((_, i) => `  pinMode(RELAYPIN_${i + 1}, OUTPUT);\n  applyPower_${i + 1}(false);`)
    .join('\n')

  const subscribes = board.relays
    .map((_, i) => {
      const n = i + 1
      return `    {
      String setT = String(TOPIC_BASE_${n}) + "/set";
      mqtt.subscribe(setT.c_str(), 1);
      publishState_${n}();
    }`
    })
    .join('\n')

  const publishOnlineRelays = board.relays
    .map((_, i) => {
      const n = i + 1
      return `  {
    String st = String(TOPIC_BASE_${n}) + "/status";
    mqtt.publish(st.c_str(), "online", true);
  }`
    })
    .join('\n')

  const ino = `/**
 * Nexus Home — Zero Code multi-relay board
 * Room: ${escapeC(boardLabel)} · Chip: ${chipLabel}
 * BOARD_ID: ${escapeC(boardId)}
 *
 * MQTT user/pass = this board only (ACL boards/%u/#).
 * Platform login / APP_KEY is NOT used for Mosquitto.
 * Bridge (nexus_bridge) publishes …/set from the cloud.
 *
 * Topics per switch: boards/{boardId}/{switchId}/set|state|status
 * Board LWT: boards/{boardId}/status
 *
 * Arduino: NexusHome + PubSubClient + ArduinoJson${led.libraryNote} · Board → ${ideBoard}
${isS3 ? ' * Tools → USB CDC On Boot → Enabled if Serial blank\n' : ''}${led.headerNote} *
 * MQTT user registered by Nexus API (DynSec) before this sketch was generated.
 * SoftAP is Wi‑Fi only — do not paste broker passwords into the portal.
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
${neoInclude}
const char* BOARD_ID = "${escapeC(boardId)}";
const char* MQTT_USER = "${escapeC(mqttUser)}";
const char* MQTT_PASS = "${escapeC(mqttPass)}";
const char* AP_SSID = "${escapeC(softAp)}";
const char* AP_PASS = "${escapeC(softApPass)}";

${deviceBlocks}

Preferences prefs;
WebServer server(80);
DNSServer dnsServer;
WiFiClientSecure wifiClientTls;
PubSubClient mqtt;

bool portalMode = false;
String savedSsid;
String savedPass;
uint32_t lastStatusHbMs = 0;
uint32_t lastMqttAttempt = 0;
${neoGlobals}
void startPortal();

${neoFns}
${applyFns}

void publishBoardOnline() {
  if (!mqtt.connected()) return;
  String st = String("boards/") + BOARD_ID + "/status";
  mqtt.publish(st.c_str(), "online", true);
${publishOnlineRelays}
  lastStatusHbMs = millis();
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, payload, length)) return;
${onMessageBody}
}

void ensureMqtt() {
  if (mqtt.connected()) {
    mqttConnectFailed = false;
    return;
  }
  if (millis() - lastMqttAttempt < 4000UL) return;
  lastMqttAttempt = millis();
  String clientId = String("nexus-") + BOARD_ID;
  String lwt = String("boards/") + BOARD_ID + "/status";
  Serial.println("[mqtt] connecting (TLS CA)…");
  if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS, lwt.c_str(), 1, true, "offline")) {
    mqttConnectFailed = false;
${subscribes}
    publishBoardOnline();
    Serial.println("[mqtt] ok");
  } else {
    mqttConnectFailed = true;
    Serial.printf("[mqtt] fail rc=%d\\n", mqtt.state());
  }
  statusLedUpdate();
}

bool connectHomeWifi(const String& ssid, const String& pass, uint32_t timeoutMs = 25000) {
  wifiConnecting = true;
  wifiConnectFailed = false;
  statusLedUpdate();
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.disconnect(true, true);
  {
    uint32_t pauseUntil = millis() + 200UL;
    while (millis() < pauseUntil) { statusLedUpdate(); delay(10); }
  }
  WiFi.begin(ssid.c_str(), pass.c_str());
  uint32_t start = millis();
  Serial.printf("[wifi] joining %s", ssid.c_str());
  while (WiFi.status() != WL_CONNECTED && millis() - start < timeoutMs) {
    uint32_t slice = millis() + 400UL;
    while (millis() < slice && WiFi.status() != WL_CONNECTED) {
      statusLedUpdate();
      delay(10);
    }
    Serial.print(".");
  }
  Serial.println();
  wifiConnecting = false;
  if (WiFi.status() == WL_CONNECTED) {
    wifiConnectFailed = false;
    Serial.printf("[wifi] ok %s\\n", WiFi.localIP().toString().c_str());
    statusLedUpdate();
    return true;
  }
  wifiConnectFailed = true;
  Serial.println("[wifi] failed");
  statusLedUpdate();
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
  page += "box-shadow:0 8px 30px rgba(0,0,0,.08)}h1{font-size:1.4rem;margin:0 0 4px;color:#0d6b5c}";
  page += "p{color:#567;font-size:.9rem}label{display:block;font-size:.7rem;font-weight:700;";
  page += "text-transform:uppercase;color:#789;margin:14px 0 6px}";
  page += "select,input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #cde;";
  page += "border-radius:12px;font-size:1rem}button{margin-top:18px;width:100%;padding:14px;";
  page += "border:0;border-radius:12px;background:#0d6b5c;color:#fff;font-weight:700}";
  page += ".hint{font-size:.75rem;color:#89a;margin-top:12px}</style></head><body><div class=card>";
  page += "<h1>Nexus Home</h1><p>Home Wi‑Fi only. MQTT secrets are not entered here.</p>";
  page += "<p class=hint>Board: <b>" + htmlEscape(String(BOARD_ID)) + "</b></p>";
  page += "<form method=POST action=/save>";
  page += "<label>Internet Wi‑Fi (SSID)</label><select name=ssid required>" + opts + "</select>";
  page += "<label>Password</label><input type=password name=pass>";
  page += "<button type=submit>Upload</button></form>";
  page += "<p class=hint>Hotspot ${escapeC(softAp)} · 192.168.4.1</p></div></body></html>";
  return page;
}

void handleRoot() { server.send(200, "text/html", buildPortalPage()); }
void handleRedirect() {
  server.sendHeader("Location", "http://192.168.4.1/", true);
  server.send(302, "text/plain", "");
}

void handleSave() {
  if (!server.hasArg("ssid")) { server.send(400, "text/plain", "ssid required"); return; }
  String ssid = server.arg("ssid");
  String pass = server.hasArg("pass") ? server.arg("pass") : "";
  server.send(200, "text/html",
    "<html><body style=\\"font-family:system-ui;padding:2rem\\"><h1>Nexus Home</h1>"
    "<p>Connecting to <b>" + htmlEscape(ssid) + "</b>…</p></body></html>");
  delay(400);
  prefs.begin("nexus", false);
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  prefs.end();
  dnsServer.stop();
  server.stop();
  portalMode = false;
  if (connectHomeWifi(ssid, pass)) { savedSsid = ssid; savedPass = pass; }
  else startPortal();
}

void startPortal() {
  portalMode = true;
  wifiConnecting = false;
  statusLedUpdate();
${softApStart}
  IPAddress ip = WiFi.softAPIP();
  Serial.printf("[portal] SoftAP %s http://%s\\n", AP_SSID, ip.toString().c_str());
  dnsServer.start(53, "*", ip);
  server.on("/", HTTP_GET, handleRoot);
  server.on("/save", HTTP_POST, handleSave);
  server.on("/generate_204", handleRedirect);
  server.on("/hotspot-detect.html", handleRedirect);
  server.onNotFound(handleRedirect);
  server.begin();
  statusLedUpdate();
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
}

void checkBootClear() {
  pinMode(0, INPUT_PULLUP);
  uint32_t t0 = millis();
  while (digitalRead(0) == LOW && millis() - t0 < 3500) delay(10);
  if (millis() - t0 >= 3000) clearSavedWifi();
}

void setupNexusCloud() {
  wifiClientTls.setCACert(NEXUS_ROOT_CA);
  mqtt.setClient(wifiClientTls);
  mqtt.setServer(NEXUS_HOST, NEXUS_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(512);
  mqtt.setKeepAlive(30);
}

void setup() {
${serialSetup}
  Serial.printf("\\n[nexus] board=%s (${chipLabel})\\n", BOARD_ID);
  statusLedBegin();
  statusLedUpdate();
${pinModes}
  checkBootClear();
  loadSavedWifi();
  setupNexusCloud();
  if (savedSsid.length() && connectHomeWifi(savedSsid, savedPass)) portalMode = false;
  else startPortal();
  statusLedUpdate();
}

void loop() {
  statusLedUpdate();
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
  if (mqtt.connected() && millis() - lastStatusHbMs > 30000UL) publishBoardOnline();
}
`

  return {
    folderName,
    inoFileName: `${folderName}.ino`,
    ino,
  }
}

/** @deprecated */
export function generateBoardIno(opts: {
  boardLabel: string
  board: ProvisionedBoard
  apSsid: string
  apPass: string
  chip?: EspChip
}): string {
  return generateZeroCodeBundle(opts).ino
}

export function downloadIno(filename: string, contents: string) {
  downloadBlob(filename.endsWith('.ino') ? filename : `${filename}.ino`, contents, 'text/x-arduino')
}

export function downloadZeroCodeZip(bundle: ZeroCodeBundle) {
  const files = [{ name: `${bundle.folderName}/${bundle.inoFileName}`, contents: bundle.ino }]
  downloadBlob(`${bundle.folderName}.zip`, buildStoreZip(files), 'application/zip')
}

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
