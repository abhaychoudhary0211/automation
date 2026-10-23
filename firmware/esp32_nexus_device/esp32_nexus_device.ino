/**
 * Nexus Home — ESP32 firmware
 *
 * Location: firmware/esp32_nexus_device/esp32_nexus_device.ino
 *
 * Setup:
 * 1) Nexus → Settings → copy this device's mqttTopic (no /set).
 * 2) Edit USER CONFIG below (Wi‑Fi + broker + topic).
 * 3) Arduino IDE: Board = ESP32, install PubSubClient + ArduinoJson.
 * 4) Flash, open Serial Monitor 115200.
 *
 * Lab (PC broker, same Wi‑Fi):
 *   USE_TLS = false, MQTT_PORT = 1883, MQTT_HOST = your PC LAN IP
 *   (run npm run dev:lab on the PC)
 *
 * Production (Mosquitto on VPS):
 *   USE_TLS = true, MQTT_PORT = 8883, MQTT_HOST = mqtt.yourdomain.com
 *
 * Topics:
 *   {MQTT_TOPIC}/set     ← commands from Nexus ({"power":true})
 *   {MQTT_TOPIC}/state   ← ESP32 reports state
 *   {MQTT_TOPIC}/status  ← online / LWT offline
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// -------- USER CONFIG (edit these) --------
const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";

// false = lab (mqtt:// PC:1883) | true = VPS (mqtts:// :8883)
const bool USE_TLS = false;

// Lab: your Windows PC LAN IP (ipconfig → IPv4). Not 127.0.0.1.
// Prod: mqtt.yourdomain.com
const char* MQTT_HOST = "192.168.1.10";
const uint16_t MQTT_PORT = 1883;  // lab 1883 / VPS 8883

const char* MQTT_USER = "nexus";
const char* MQTT_PASS_MQTT = "nexus-dev-pass";

// Paste from Nexus Settings (no /set suffix)
const char* MQTT_TOPIC = "homes/YOUR_HOME_ID/devices/YOUR_DEVICE_UUID";

const int RELAY_PIN = 26;
const bool RELAY_ACTIVE_HIGH = true;
// ------------------------------------------

WiFiClient wifiClientPlain;
WiFiClientSecure wifiClientTls;
PubSubClient mqtt;

String topicSet;
String topicState;
String topicStatus;
bool powerOn = false;

void applyPower(bool on) {
  powerOn = on;
  digitalWrite(RELAY_PIN, (on == RELAY_ACTIVE_HIGH) ? HIGH : LOW);
  Serial.printf("[relay] power=%s\n", on ? "ON" : "OFF");
}

void publishState() {
  StaticJsonDocument<128> doc;
  doc["power"] = powerOn;
  char buf[128];
  size_t n = serializeJson(doc, buf);
  mqtt.publish(topicState.c_str(), buf, n);
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  Serial.printf("[mqtt] %s ← ", topic);
  for (unsigned int i = 0; i < length; i++) Serial.write(payload[i]);
  Serial.println();

  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, payload, length)) return;

  if (doc.containsKey("power")) {
    applyPower(doc["power"].as<bool>());
    publishState();
  }
}

void ensureMqtt() {
  while (!mqtt.connected()) {
    String clientId = String("nexus-esp32-") + String((uint32_t)ESP.getEfuseMac(), HEX);
    Serial.printf("[mqtt] connecting to %s:%u as %s...\n", MQTT_HOST, MQTT_PORT, clientId.c_str());
    if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS_MQTT, topicStatus.c_str(), 1, true, "offline")) {
      mqtt.publish(topicStatus.c_str(), "online", true);
      mqtt.subscribe(topicSet.c_str(), 1);
      publishState();
      Serial.printf("[mqtt] ok — subscribed %s\n", topicSet.c_str());
    } else {
      Serial.printf("[mqtt] failed rc=%d — retry\n", mqtt.state());
      delay(2000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n[nexus] ESP32 boot");

  pinMode(RELAY_PIN, OUTPUT);
  applyPower(false);

  topicSet = String(MQTT_TOPIC) + "/set";
  topicState = String(MQTT_TOPIC) + "/state";
  topicStatus = String(MQTT_TOPIC) + "/status";

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.printf("[wifi] connecting to %s", WIFI_SSID);
  while (WiFi.status() != WL_CONNECTED) {
    delay(400);
    Serial.print(".");
  }
  Serial.printf("\n[wifi] ok %s\n", WiFi.localIP().toString().c_str());

  if (USE_TLS) {
    wifiClientTls.setInsecure();  // lab/VPS with Let's Encrypt; pin CA later for prod hardening
    mqtt.setClient(wifiClientTls);
  } else {
    mqtt.setClient(wifiClientPlain);
  }

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(512);
}

void loop() {
  if (!mqtt.connected()) ensureMqtt();
  mqtt.loop();
}
