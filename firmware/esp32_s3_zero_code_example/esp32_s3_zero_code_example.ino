/**
 * Nexus Home — Zero Code SoftAP + MQTT
 * Compatible with: ESP32 and ESP32-S3 Dev Module
 *
 * Arduino IDE (ESP32-S3):
 *   Board: ESP32S3 Dev Module
 *   USB CDC On Boot: Enabled  (if Serial Monitor stays blank)
 *   Upload Speed: 921600 (or 460800 if upload fails)
 * Libraries: PubSubClient, ArduinoJson, Adafruit NeoPixel
 *
 * Status WS2812 (physical LED test on ESP32-S3 Dev Module):
 *   GPIO38, NEO_RGB (not GRB), brightness 40 — ESP32-S3 Dev Module physical LED test
 *   Boot / SoftAP / joining Wi‑Fi → RGB blink (millis, non-blocking)
 *   Wi‑Fi + MQTT up → solid green; either down → solid red (green again after reconnect)
 *
 * SoftAP: Nexus-Setup / nexus1234 → http://192.168.4.1
 * Lab MQTT: 192.168.1.8:1883  nexus / nexus-dev-pass
 *
 * Hold BOOT (GPIO0) ~3s at power-on to clear Wi‑Fi NVS.
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Adafruit_NeoPixel.h>
#include <NexusHome.h> // TLS CA when USE_TLS — never setInsecure()

// Status RGB — GPIO38 + NEO_RGB from physical LED test (ESP32-S3 Dev Module)
#define STATUS_LED_PIN 38
#define STATUS_LED_BRIGHTNESS 40
Adafruit_NeoPixel statusLed(1, STATUS_LED_PIN, NEO_RGB + NEO_KHZ800);

const char* AP_SSID = "Nexus-Setup";
const char* AP_PASS = "nexus1234";

// Lab: USE_TLS false + local broker. Prod: USE_TLS true + NexusHome host (ignore MQTT_HOST below).
const bool USE_TLS = false;
const char* MQTT_HOST = "192.168.1.8";
const uint16_t MQTT_PORT = 1883;
// Must equal DEVICE_ID / Mosquitto username for ACL devices/%u/#
const char* MQTT_USER = "CHANGE_ME_DEVICE_ID";
const char* MQTT_PASS_MQTT = "CHANGE_ME_DEVICE_PASS";
const char* MQTT_LWT = "devices/CHANGE_ME_DEVICE_ID/status";

// NOTE: Production ACL allows only devices/{MQTT_USER}/#. Prefer Zero Code (one device per ESP).
// Fan
#define RELAYPIN_1 12
const char* MQTT_TOPIC_1 = "devices/CHANGE_ME_DEVICE_ID";
bool powerOn_1 = false;

// Extra relays below only work if the same Mosquitto user is allowed those topics (not default ACL).
#define RELAYPIN_2 14
const char* MQTT_TOPIC_2 = "devices/CHANGE_ME_DEVICE_ID_2";
bool powerOn_2 = false;

#define RELAYPIN_3 27
const char* MQTT_TOPIC_3 = "devices/CHANGE_ME_DEVICE_ID_3";
bool powerOn_3 = false;

Preferences prefs;
WebServer server(80);
DNSServer dnsServer;
WiFiClient wifiClientPlain;
WiFiClientSecure wifiClientTls;
PubSubClient mqtt;

bool portalMode = false;
String savedSsid;
String savedPass;
bool wifiConnecting = false;
bool wifiConnectFailed = false;
bool mqttConnectFailed = false;
bool statusLedBootAnim = false;
uint32_t statusLedAnimMs = 0;
uint8_t statusLedAnimStep = 0;
uint32_t lastMqttAttempt = 0;

void startPortal();
void clearSavedWifi();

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

void statusLedUpdate() {
  if (statusLedBootAnim || portalMode || wifiConnecting) {
    if (millis() - statusLedAnimMs < 280UL) return;
    statusLedAnimMs = millis();
    static const uint8_t COLORS[][3] = {
        {180, 0, 0}, {180, 90, 0}, {180, 180, 0}, {0, 180, 0},
        {0, 120, 180}, {0, 0, 180}, {140, 0, 180}};
    const uint8_t n = sizeof(COLORS) / sizeof(COLORS[0]);
    const uint8_t* c = COLORS[statusLedAnimStep % n];
    statusLedAnimStep++;
    statusLedSolid(c[0], c[1], c[2]);
    return;
  }
  if (WiFi.status() == WL_CONNECTED && mqtt.connected()) {
    mqttConnectFailed = false;
    wifiConnectFailed = false;
    statusLedSolid(0, 160, 0);
    return;
  }
  statusLedSolid(180, 0, 0);
}

void publishState_1() {
  if (!mqtt.connected()) return;
  StaticJsonDocument<128> doc;
  doc["power"] = powerOn_1;
  char buf[128];
  size_t len = serializeJson(doc, buf);
  String t = String(MQTT_TOPIC_1) + "/state";
  mqtt.publish(t.c_str(), buf, len);
}

void applyPower_1(bool on) {
  powerOn_1 = on;
  digitalWrite(RELAYPIN_1, on ? HIGH : LOW);
  Serial.printf("[relay 1] %s\n", on ? "ON" : "OFF");
  publishState_1();
}

void publishState_2() {
  if (!mqtt.connected()) return;
  StaticJsonDocument<128> doc;
  doc["power"] = powerOn_2;
  char buf[128];
  size_t len = serializeJson(doc, buf);
  String t = String(MQTT_TOPIC_2) + "/state";
  mqtt.publish(t.c_str(), buf, len);
}

void applyPower_2(bool on) {
  powerOn_2 = on;
  digitalWrite(RELAYPIN_2, on ? HIGH : LOW);
  Serial.printf("[relay 2] %s\n", on ? "ON" : "OFF");
  publishState_2();
}

void publishState_3() {
  if (!mqtt.connected()) return;
  StaticJsonDocument<128> doc;
  doc["power"] = powerOn_3;
  char buf[128];
  size_t len = serializeJson(doc, buf);
  String t = String(MQTT_TOPIC_3) + "/state";
  mqtt.publish(t.c_str(), buf, len);
}

void applyPower_3(bool on) {
  powerOn_3 = on;
  digitalWrite(RELAYPIN_3, on ? HIGH : LOW);
  Serial.printf("[relay 3] %s\n", on ? "ON" : "OFF");
  publishState_3();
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
      Serial.printf("[wifi] reset acknowledgement %s\n", ackPublished ? "published" : "failed");
      delay(300);
      ESP.restart();
    }
    return;
  }
  if (String(topic) == String(MQTT_TOPIC_1) + "/set") {
    if (doc.containsKey("power")) applyPower_1(doc["power"].as<bool>());
    return;
  }
  if (String(topic) == String(MQTT_TOPIC_2) + "/set") {
    if (doc.containsKey("power")) applyPower_2(doc["power"].as<bool>());
    return;
  }
  if (String(topic) == String(MQTT_TOPIC_3) + "/set") {
    if (doc.containsKey("power")) applyPower_3(doc["power"].as<bool>());
    return;
  }
}

void ensureMqtt() {
  if (mqtt.connected()) {
    mqttConnectFailed = false;
    return;
  }
  if (millis() - lastMqttAttempt < 4000UL) return;
  lastMqttAttempt = millis();
  uint64_t mac = ESP.getEfuseMac();
  String clientId =
      String("nexus-board-") + String((uint32_t)(mac >> 16), HEX) + String((uint16_t)mac, HEX);
  Serial.printf("[mqtt] %s:%u...\n", USE_TLS ? NEXUS_HOST : MQTT_HOST, USE_TLS ? NEXUS_PORT : MQTT_PORT);
  if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS_MQTT, MQTT_LWT, 1, true, "offline")) {
    mqttConnectFailed = false;
    {
      String setT = String(MQTT_TOPIC_1) + "/set";
      String stT = String(MQTT_TOPIC_1) + "/status";
      mqtt.publish(stT.c_str(), "online", true);
      mqtt.subscribe(setT.c_str(), 1);
      publishState_1();
    }
    {
      String setT = String(MQTT_TOPIC_2) + "/set";
      String stT = String(MQTT_TOPIC_2) + "/status";
      mqtt.publish(stT.c_str(), "online", true);
      mqtt.subscribe(setT.c_str(), 1);
      publishState_2();
    }
    {
      String setT = String(MQTT_TOPIC_3) + "/set";
      String stT = String(MQTT_TOPIC_3) + "/status";
      mqtt.publish(stT.c_str(), "online", true);
      mqtt.subscribe(setT.c_str(), 1);
      publishState_3();
    }
    String wifiResetTopic = String("boards/") + BOARD_ID + "/wifi/set";
    bool wifiResetSubscribed = mqtt.subscribe(wifiResetTopic.c_str(), 1);
    Serial.printf("[mqtt] Wi-Fi reset subscription %s\n",
                  wifiResetSubscribed ? "ok" : "failed");
    Serial.println("[mqtt] ok — Nexus can control GPIOs");
  } else {
    mqttConnectFailed = true;
    Serial.printf("[mqtt] fail rc=%d\n", mqtt.state());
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
    while (millis() < pauseUntil) {
      statusLedUpdate();
      delay(10);
    }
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
    Serial.printf("[wifi] ok %s\n", WiFi.localIP().toString().c_str());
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
    opts += "<option value=\"" + htmlEscape(ssid) + "\">" + htmlEscape(ssid) + " (" +
            String(WiFi.RSSI(i)) + " dBm)</option>";
  }
  if (!opts.length()) opts = "<option value=\"\">No networks found — refresh</option>";

  String page;
  page += F("<!DOCTYPE html><html><head><meta charset=utf-8>");
  page += F("<meta name=viewport content=\"width=device-width,initial-scale=1\">");
  page += F("<title>Nexus Home Setup</title><style>");
  page += F("body{font-family:system-ui,sans-serif;background:#f4f7f6;margin:0;padding:24px;color:#122}");
  page += F(".card{max-width:420px;margin:0 auto;background:#fff;border-radius:16px;padding:24px;");
  page += F("box-shadow:0 8px 30px rgba(0,0,0,.08)}h1{font-size:1.4rem;margin:0 0 4px;color:#0d6b5c}");
  page += F("p{color:#567;font-size:.9rem;line-height:1.45}label{display:block;font-size:.7rem;");
  page += F("font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#789;margin:14px 0 6px}");
  page += F("select,input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #cde;");
  page += F("border-radius:12px;font-size:1rem;background:#f8fbfa}");
  page += F("button{margin-top:18px;width:100%;padding:14px;border:0;border-radius:12px;");
  page += F("background:#0d6b5c;color:#fff;font-weight:700;font-size:1rem}");
  page += F(".hint{font-size:.75rem;color:#89a;margin-top:12px}</style></head><body><div class=card>");
  page += F("<h1>Nexus Home</h1><p>Connect this ESP32 to your internet Wi‑Fi. After Upload, "
            "join that same Wi‑Fi on your phone and open the Nexus Home app.</p>");
  page += F("<form method=POST action=/save>");
  page += F("<label>Internet Wi‑Fi (SSID)</label><select name=ssid required>");
  page += opts;
  page += F("</select><label>Password</label>");
  page += F("<input type=password name=pass placeholder=\"Router password\">");
  page += F("<button type=submit>Upload</button></form>");
  page += F("<p class=hint>Setup hotspot: Nexus-Setup · Portal IP 192.168.4.1</p>");
  page += F("</div></body></html>");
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
              String(F("<!DOCTYPE html><html><body style=\"font-family:system-ui;padding:2rem\">"
                       "<h1>Nexus Home</h1><p>Connecting to <b>")) +
                  htmlEscape(ssid) +
                  F("</b>… Then join that Wi‑Fi and open Nexus Home.</p></body></html>"));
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
  wifiConnecting = false;
  statusLedUpdate();
  WiFi.mode(WIFI_AP_STA);
  WiFi.setSleep(false);
  WiFi.softAP(AP_SSID, AP_PASS, 1, 0, 4);
  delay(300);
  IPAddress ip = WiFi.softAPIP();
  Serial.printf("[portal] SoftAP %s  open http://%s\n", AP_SSID, ip.toString().c_str());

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

void setupMqttClient() {
  if (USE_TLS) {
    // Install NexusHome library; never setInsecure()
    wifiClientTls.setCACert(NEXUS_ROOT_CA);
    mqtt.setClient(wifiClientTls);
  } else {
    mqtt.setClient(wifiClientPlain);
  }
  mqtt.setServer(USE_TLS ? NEXUS_HOST : MQTT_HOST, USE_TLS ? NEXUS_PORT : MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(512);
}

void setup() {
  Serial.begin(115200);
#if defined(ARDUINO_USB_CDC_ON_BOOT) && (ARDUINO_USB_CDC_ON_BOOT == 1)
  delay(2000);
#else
  delay(300);
#endif
  Serial.println("\n[nexus] Zero Code SoftAP boot (ESP32 / ESP32-S3)");
  statusLedBegin();
  statusLedUpdate();

  pinMode(RELAYPIN_1, OUTPUT);
  applyPower_1(false);
  pinMode(RELAYPIN_2, OUTPUT);
  applyPower_2(false);
  pinMode(RELAYPIN_3, OUTPUT);
  applyPower_3(false);

  pinMode(0, INPUT_PULLUP);
  loadSavedWifi();
  setupMqttClient();

  if (savedSsid.length() && connectHomeWifi(savedSsid, savedPass)) {
    portalMode = false;
  } else {
    startPortal();
  }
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
}
