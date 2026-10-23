/**
 * Nexus Home — ESP32 starter firmware
 *
 * 1) Copy topic from Settings → ESP32 / MQTT topics (mqttTopic).
 * 2) Fill Wi-Fi + MQTT broker settings below (never commit real passwords).
 * 3) Wire a relay to RELAY_PIN (active HIGH by default).
 * 4) Flash with Arduino IDE / PlatformIO (ESP32 board package).
 *
 * Topics used:
 *   {MQTT_TOPIC}/set     ← subscribe (JSON: {"power":true,...})
 *   {MQTT_TOPIC}/state   ← publish after applying
 *   {MQTT_TOPIC}/status  ← "online" / LWT "offline"
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// -------- USER CONFIG (edit these) --------
const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";

// HiveMQ Cloud example: xxxxx.s1.eu.hivemq.cloud
const char* MQTT_HOST = "YOUR_CLUSTER.s1.eu.hivemq.cloud";
const uint16_t MQTT_PORT = 8883;
const char* MQTT_USER = "YOUR_MQTT_USERNAME";
const char* MQTT_PASS_MQTT = "YOUR_MQTT_PASSWORD";

// Paste from Nexus Settings (no /set suffix)
const char* MQTT_TOPIC = "homes/YOUR_HOME_ID/devices/YOUR_DEVICE_UUID";

const int RELAY_PIN = 26;  // change to your GPIO
const bool RELAY_ACTIVE_HIGH = true;
// ------------------------------------------

WiFiClientSecure wifiClient;
PubSubClient mqtt(wifiClient);

String topicSet;
String topicState;
String topicStatus;
bool powerOn = false;

void applyPower(bool on) {
  powerOn = on;
  digitalWrite(RELAY_PIN, (on == RELAY_ACTIVE_HIGH) ? HIGH : LOW);
}

void publishState() {
  StaticJsonDocument<128> doc;
  doc["power"] = powerOn;
  char buf[128];
  size_t n = serializeJson(doc, buf);
  mqtt.publish(topicState.c_str(), buf, n);
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<256> doc;
  DeserializationError err = deserializeJson(doc, payload, length);
  if (err) return;

  if (doc.containsKey("power")) {
    applyPower(doc["power"].as<bool>());
    publishState();
  }
}

void ensureMqtt() {
  while (!mqtt.connected()) {
    String clientId = String("nexus-esp32-") + String((uint32_t)ESP.getEfuseMac(), HEX);
    if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS_MQTT, topicStatus.c_str(), 1, true, "offline")) {
      mqtt.publish(topicStatus.c_str(), "online", true);
      mqtt.subscribe(topicSet.c_str(), 1);
      publishState();
    } else {
      delay(2000);
    }
  }
}

void setup() {
  pinMode(RELAY_PIN, OUTPUT);
  applyPower(false);

  topicSet = String(MQTT_TOPIC) + "/set";
  topicState = String(MQTT_TOPIC) + "/state";
  topicStatus = String(MQTT_TOPIC) + "/status";

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(400);
  }

  // HiveMQ Cloud uses a public CA; for production prefer embedding the broker CA.
  wifiClient.setInsecure();

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(512);
}

void loop() {
  if (!mqtt.connected()) ensureMqtt();
  mqtt.loop();
}
