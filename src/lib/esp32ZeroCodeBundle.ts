import { buildStatusLedFragments } from './esp32StatusLed.js'

export type EspChip = 'esp32' | 'esp32s3'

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
  const chipLabel = isS3 ? 'ESP32-S3 Dev Module' : 'ESP32'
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
void clearSavedWifi();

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
  if (String(topic) == String("boards/") + BOARD_ID + "/wifi/set") {
    const char* command = doc["command"] | "";
    if (String(command) == "reset_wifi") {
      Serial.println("[wifi] dashboard reset command received; clearing saved Wi-Fi");
      clearSavedWifi();

      StaticJsonDocument<128> ack;
      ack["command"] = "reset_wifi";
      ack["status"] = "accepted";
      ack["requestId"] = doc["requestId"] | "";
      char ackPayload[160];
      serializeJson(ack, ackPayload, sizeof(ackPayload));
      String ackTopic = String("boards/") + BOARD_ID + "/wifi/state";
      bool ackPublished = mqtt.publish(ackTopic.c_str(), ackPayload, false);
      Serial.printf("[wifi] reset acknowledgement %s\\n", ackPublished ? "published" : "failed");
      delay(300);
      ESP.restart();
    }
    return;
  }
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
    String wifiResetTopic = String("boards/") + BOARD_ID + "/wifi/set";
    mqtt.subscribe(wifiResetTopic.c_str(), 1);
    Serial.println("[mqtt] subscribed to Wi-Fi reset command");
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
  prefs.remove("ssid");
  prefs.remove("pass");
  prefs.end();
  savedSsid = "";
  savedPass = "";
  Serial.println("[wifi] saved SSID/password cleared");
}

void handleWifiResetButton() {
  static uint32_t pressStartedAt = 0;

  if (digitalRead(0) == LOW) {
    if (pressStartedAt == 0) {
      pressStartedAt = millis();
    }

    if (millis() - pressStartedAt >= 3000UL) {
      clearSavedWifi();
      Serial.println("[wifi] BOOT held for 3 seconds. Release BOOT to restart into Nexus-Setup.");

      while (digitalRead(0) == LOW) {
        delay(10);
      }

      delay(150);
      ESP.restart();
    }
  } else {
    pressStartedAt = 0;
  }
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
  pinMode(0, INPUT_PULLUP);
  loadSavedWifi();
  setupNexusCloud();
  if (savedSsid.length() && connectHomeWifi(savedSsid, savedPass)) portalMode = false;
  else startPortal();
  statusLedBootAnim = false;
  statusLedUpdate();
}

void loop() {
  handleWifiResetButton();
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
