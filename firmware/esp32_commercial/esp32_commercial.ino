/**
 * Nexus Home — commercial ESP32 (SoftAP Wi‑Fi provisioning + MQTT TLS)
 *
 * FACTORY FLASH (set before programming each unit — never put MQTT secrets on the portal):
 *   DEVICE_ID, CLAIM_SECRET  → printed as QR for app claim
 *   MQTT_USER / MQTT_PASS    → per-device Mosquitto account (ACL locked to this device)
 *
 * CUSTOMER FLOW
 * 1) No saved Wi‑Fi (or factory reset) → SoftAP "Nexus-<last6>" / AP_PASS
 * 2) Phone joins SoftAP → http://192.168.4.1 (captive portal where possible)
 * 3) Select home SSID + password → Connect (validated, stored in NVS, reboot)
 * 4) Device joins home Wi‑Fi → mqtts://mqtt.iamabhay0211.site:8883 with factory MQTT creds
 * 5) Owner claims in Nexus app with QR (deviceId + claimSecret)
 *
 * Portal never shows MQTT credentials.
 * Hold BOOT (GPIO0) ~4s at power-on to erase Wi‑Fi NVS (factory reset of network only).
 *
 * Libraries: PubSubClient, ArduinoJson
 *
 * STATUS: SoftAP + TLS MQTT path is implemented in firmware. End-to-end commercial
 * onboarding is NOT proven until Mosquitto per-device users, claim API, and hardware
 * tests succeed (see docs/COMMERCIAL_ONBOARDING.md).
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// -------- FACTORY / PRODUCT CONFIG (unique per unit) --------
const char* DEVICE_ID = "nx-CHANGE_ME_UNIQUE";       // e.g. nx-a1b2c3d4e5f6
const char* CLAIM_SECRET = "CHANGE_ME_CLAIM_SECRET"; // one-time; QR only — not on portal
const char* MQTT_USER = "nx-CHANGE_ME_UNIQUE";       // must equal DEVICE_ID (Mosquitto ACL %u)
const char* MQTT_PASS = "CHANGE_ME_MQTT_PASS";       // per-device; never show on SoftAP page
const char* AP_PASS = "nexussetup";                  // SoftAP password (min 8) — can be on box

const char* MQTT_HOST = "mqtt.iamabhay0211.site";
const uint16_t MQTT_PORT = 8883;

const int RELAY_PIN = 26;
const bool RELAY_ACTIVE_HIGH = true;
const int FACTORY_RESET_PIN = 0; // BOOT
const uint32_t WIFI_CONNECT_TIMEOUT_MS = 25000;
const uint32_t MQTT_RETRY_MS = 4000;
const uint32_t PORTAL_IDLE_RESTART_MS = 15UL * 60UL * 1000UL;
// -------------------------------------------------------------

// ISRG Root X1 (Let's Encrypt) — required for mqtts without setInsecure()
static const char ISRG_ROOT_X1[] PROGMEM = R"EOF(
-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw
TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh
cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4
WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu
ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY
MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc
h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+
0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U
A5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW
T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyH
B5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UC
B5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUv
KBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWn
OlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTn
jh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbw
qHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CI
rU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNV
HRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq
hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL
ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ
3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KK
NFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5
ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7Ur
TkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdC
jNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVc
oyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq
4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA
mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57d
emyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=
-----END CERTIFICATE-----
)EOF";

Preferences prefs;
WebServer server(80);
DNSServer dnsServer;
WiFiClientSecure wifiTls;
PubSubClient mqtt(wifiTls);

String topicSet;
String topicState;
String topicStatus;
String apSsid;
bool portalMode = false;
bool powerOn = false;
uint32_t portalStartedAt = 0;
uint32_t lastMqttAttempt = 0;
String statusMessage = "boot";

void applyPower(bool on) {
  powerOn = on;
  digitalWrite(RELAY_PIN, (on == RELAY_ACTIVE_HIGH) ? HIGH : LOW);
  Serial.printf("[relay] %s\n", on ? "ON" : "OFF");
}

void publishState() {
  if (!mqtt.connected()) return;
  StaticJsonDocument<128> doc;
  doc["power"] = powerOn;
  doc["deviceId"] = DEVICE_ID;
  char buf[160];
  size_t n = serializeJson(doc, buf);
  mqtt.publish(topicState.c_str(), buf, n);
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, payload, length)) return;
  if (doc.containsKey("power")) {
    applyPower(doc["power"].as<bool>());
    publishState();
  }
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

bool connectHomeWifi(const String& ssid, const String& pass) {
  statusMessage = "wifi_connecting";
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(ssid.c_str(), pass.c_str());
  uint32_t start = millis();
  Serial.printf("[wifi] connecting to %s", ssid.c_str());
  while (WiFi.status() != WL_CONNECTED && millis() - start < WIFI_CONNECT_TIMEOUT_MS) {
    delay(400);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    statusMessage = "wifi_ok";
    Serial.printf("[wifi] ok %s\n", WiFi.localIP().toString().c_str());
    return true;
  }
  statusMessage = "wifi_fail";
  Serial.println("[wifi] failed");
  return false;
}

void ensureMqtt() {
  if (mqtt.connected()) return;
  if (millis() - lastMqttAttempt < MQTT_RETRY_MS) return;
  lastMqttAttempt = millis();
  statusMessage = "mqtt_connecting";
  String clientId = String("nexus-") + DEVICE_ID;
  Serial.printf("[mqtt] %s:%u as %s\n", MQTT_HOST, MQTT_PORT, MQTT_USER);
  if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS, topicStatus.c_str(), 1, true, "offline")) {
    mqtt.publish(topicStatus.c_str(), "online", true);
    mqtt.subscribe(topicSet.c_str(), 1);
    publishState();
    statusMessage = "mqtt_ok";
    Serial.println("[mqtt] connected");
  } else {
    statusMessage = String("mqtt_fail_") + mqtt.state();
    Serial.printf("[mqtt] fail rc=%d\n", mqtt.state());
  }
}

void startPortal(); // forward

String buildPortalPage() {
  statusMessage = "portal";
  int n = WiFi.scanNetworks(/*async=*/false, /*hidden=*/false);
  String opts;
  for (int i = 0; i < n; i++) {
    String ssid = WiFi.SSID(i);
    if (!ssid.length()) continue;
    opts += "<option value=\"" + htmlEscape(ssid) + "\">" + htmlEscape(ssid) +
            " (" + String(WiFi.RSSI(i)) + " dBm)</option>";
  }
  if (!opts.length()) opts = "<option value=\"\">No networks — refresh page</option>";

  String page;
  page += F("<!DOCTYPE html><html><head><meta charset=utf-8>");
  page += F("<meta name=viewport content=\"width=device-width,initial-scale=1\">");
  page += F("<title>Nexus Home Setup</title><style>");
  page += F("body{font-family:system-ui,sans-serif;background:#f4f7f6;margin:0;padding:24px;color:#122}");
  page += F(".card{max-width:420px;margin:0 auto;background:#fff;border-radius:16px;padding:24px;");
  page += F("box-shadow:0 8px 30px rgba(0,0,0,.08)}h1{font-size:1.35rem;margin:0;color:#0d6b5c}");
  page += F("p{color:#567;font-size:.9rem;line-height:1.45}label{display:block;font-size:.7rem;");
  page += F("font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#789;margin:14px 0 6px}");
  page += F("select,input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #cde;");
  page += F("border-radius:12px;font-size:1rem;background:#f8fbfa}");
  page += F("button{margin-top:18px;width:100%;padding:14px;border:0;border-radius:12px;");
  page += F("background:#0d6b5c;color:#fff;font-weight:700;font-size:1rem}");
  page += F(".meta{font-size:.75rem;color:#89a;margin-top:14px}</style></head><body><div class=card>");
  page += F("<h1>Nexus Home</h1><p>Connect this device to your home Wi‑Fi. MQTT broker credentials "
            "are not entered here. After Connect, open the Nexus Home app and claim this device "
            "with the QR code on the box.</p>");
  page += "<p class=meta>Device ID: <b>" + htmlEscape(DEVICE_ID) + "</b></p>";
  page += F("<form method=POST action=/connect>");
  page += F("<label>Home Wi‑Fi (SSID)</label><select name=ssid required>");
  page += opts;
  page += F("</select><label>Password</label>");
  page += F("<input type=password name=pass placeholder=\"Router password\" autocomplete=off>");
  page += F("<button type=submit>Connect</button></form>");
  page += F("<p class=meta>Portal http://192.168.4.1 · status /status</p></div></body></html>");
  return page;
}

void handleRoot() { server.send(200, "text/html", buildPortalPage()); }

void handleStatus() {
  StaticJsonDocument<256> doc;
  doc["deviceId"] = DEVICE_ID;
  doc["portal"] = portalMode;
  doc["wifi"] = WiFi.status() == WL_CONNECTED;
  doc["ip"] = WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : WiFi.softAPIP().toString();
  doc["mqtt"] = mqtt.connected();
  doc["status"] = statusMessage;
  String out;
  serializeJson(doc, out);
  server.send(200, "application/json", out);
}

void handleRedirect() {
  server.sendHeader("Location", "http://192.168.4.1/", true);
  server.send(302, "text/plain", "");
}

void handleConnect() {
  if (!server.hasArg("ssid") || !server.arg("ssid").length()) {
    server.send(400, "text/html", F("<h1>SSID required</h1><a href=/>Back</a>"));
    return;
  }
  String ssid = server.arg("ssid");
  String pass = server.hasArg("pass") ? server.arg("pass") : "";

  server.send(200, "text/html",
              String(F("<!DOCTYPE html><html><body style=\"font-family:system-ui;padding:2rem\">"
                       "<h1>Nexus Home</h1><p>Validating Wi‑Fi… Device will reboot if OK.</p>"
                       "<p>Then join that Wi‑Fi on your phone and claim device <b>")) +
                  htmlEscape(DEVICE_ID) + F("</b> in the Nexus app.</p></body></html>"));
  delay(500);

  dnsServer.stop();
  server.stop();
  portalMode = false;

  if (!connectHomeWifi(ssid, pass)) {
    statusMessage = "wifi_reject";
    startPortal();
    return;
  }

  prefs.begin("nexus", false);
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  prefs.end();
  statusMessage = "wifi_saved_reboot";
  delay(300);
  ESP.restart();
}

void startPortal() {
  portalMode = true;
  portalStartedAt = millis();
  statusMessage = "portal";
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(apSsid.c_str(), AP_PASS);
  delay(150);
  IPAddress ip = WiFi.softAPIP();
  Serial.printf("[portal] %s  http://%s\n", apSsid.c_str(), ip.toString().c_str());

  dnsServer.start(53, "*", ip);
  server.on("/", HTTP_GET, handleRoot);
  server.on("/connect", HTTP_POST, handleConnect);
  server.on("/status", HTTP_GET, handleStatus);
  server.on("/generate_204", handleRedirect);
  server.on("/hotspot-detect.html", handleRedirect);
  server.on("/ncsi.txt", handleRedirect);
  server.onNotFound(handleRedirect);
  server.begin();
}

void clearWifiNvs() {
  prefs.begin("nexus", false);
  prefs.remove("ssid");
  prefs.remove("pass");
  prefs.end();
  Serial.println("[factory] Wi‑Fi NVS cleared");
}

void checkFactoryReset() {
  pinMode(FACTORY_RESET_PIN, INPUT_PULLUP);
  uint32_t t0 = millis();
  while (digitalRead(FACTORY_RESET_PIN) == LOW && millis() - t0 < 4500) delay(10);
  if (millis() - t0 >= 4000) {
    clearWifiNvs();
    statusMessage = "factory_reset";
  }
}

void setupTlsMqtt() {
  wifiTls.setCACert(ISRG_ROOT_X1);
  mqtt.setClient(wifiTls);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(512);
  mqtt.setKeepAlive(30);
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.printf("\n[nexus] commercial boot deviceId=%s\n", DEVICE_ID);

  topicSet = String("devices/") + DEVICE_ID + "/set";
  topicState = String("devices/") + DEVICE_ID + "/state";
  topicStatus = String("devices/") + DEVICE_ID + "/status";

  String id = String(DEVICE_ID);
  String tail = id.substring(id.length() > 6 ? id.length() - 6 : 0);
  apSsid = String("Nexus-") + tail;

  pinMode(RELAY_PIN, OUTPUT);
  applyPower(false);

  checkFactoryReset();
  setupTlsMqtt();

  prefs.begin("nexus", true);
  String ssid = prefs.getString("ssid", "");
  String pass = prefs.getString("pass", "");
  prefs.end();

  if (ssid.length() && connectHomeWifi(ssid, pass)) {
    portalMode = false;
    statusMessage = "sta_mode";
  } else {
    startPortal();
  }
}

void loop() {
  if (portalMode) {
    dnsServer.processNextRequest();
    server.handleClient();
    if (millis() - portalStartedAt > PORTAL_IDLE_RESTART_MS) {
      Serial.println("[portal] idle timeout — restart SoftAP");
      startPortal();
    }
    return;
  }

  if (WiFi.status() != WL_CONNECTED) {
    statusMessage = "wifi_lost";
    prefs.begin("nexus", true);
    String ssid = prefs.getString("ssid", "");
    String pass = prefs.getString("pass", "");
    prefs.end();
    if (!ssid.length() || !connectHomeWifi(ssid, pass)) {
      startPortal();
    }
    return;
  }

  ensureMqtt();
  mqtt.loop();
}
