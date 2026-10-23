import type { Device, Room } from '@/types'

export type FirmwareBrokerConfig = {
  host: string
  port: number
  useTls: boolean
  username: string
  password: string
  relayPin: number
}

export const defaultLabBroker = (): FirmwareBrokerConfig => ({
  host: '192.168.1.8', // replace with your PC LAN IP for lab, or mqtt.domain for VPS
  port: 1883,
  useTls: false,
  username: 'nexus',
  password: 'nexus-dev-pass',
  relayPin: 26,
})

/**
 * Generates a complete Arduino .ino for one device.
 * Only WIFI_SSID / WIFI_PASS need hand-editing after download.
 */
export function generateDeviceIno(
  device: Device,
  broker: FirmwareBrokerConfig,
  roomName?: string,
): string {
  const topic =
    device.mqttTopic?.trim() || `homes/${device.homeId}/devices/${device.id}`
  const safeName = sanitizeFilename(device.name)
  const room = roomName ? ` // room: ${roomName}` : ''

  return `/**
 * Nexus Home — auto-generated for "${device.name}"${room}
 * Device id: ${device.id}
 *
 * ONLY EDIT Wi‑Fi below. Broker + MQTT topic are already filled.
 * Flash with Arduino IDE (ESP32) + libraries: PubSubClient, ArduinoJson.
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// -------- EDIT ONLY THESE TWO --------
const char* WIFI_SSID = "YOUR_WIFI_SSID";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";
// -------------------------------------

// Pre-filled by Nexus dashboard — change only if you move broker
const bool USE_TLS = ${broker.useTls ? 'true' : 'false'};
const char* MQTT_HOST = "${escapeC(broker.host)}";
const uint16_t MQTT_PORT = ${broker.port};
const char* MQTT_USER = "${escapeC(broker.username)}";
const char* MQTT_PASS_MQTT = "${escapeC(broker.password)}";
const char* MQTT_TOPIC = "${escapeC(topic)}";
const int RELAY_PIN = ${broker.relayPin};
const bool RELAY_ACTIVE_HIGH = true;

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
  Serial.printf("[relay] power=%s\\n", on ? "ON" : "OFF");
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
    String clientId = String("nexus-${safeName}-") + String((uint32_t)ESP.getEfuseMac(), HEX);
    Serial.printf("[mqtt] connecting to %s:%u...\\n", MQTT_HOST, MQTT_PORT);
    if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS_MQTT, topicStatus.c_str(), 1, true, "offline")) {
      mqtt.publish(topicStatus.c_str(), "online", true);
      mqtt.subscribe(topicSet.c_str(), 1);
      publishState();
      Serial.printf("[mqtt] ok — %s\\n", topicSet.c_str());
    } else {
      Serial.printf("[mqtt] failed rc=%d\\n", mqtt.state());
      delay(2000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\\n[nexus] ${escapeC(device.name)} boot");
  pinMode(RELAY_PIN, OUTPUT);
  applyPower(false);
  topicSet = String(MQTT_TOPIC) + "/set";
  topicState = String(MQTT_TOPIC) + "/state";
  topicStatus = String(MQTT_TOPIC) + "/status";
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) { delay(400); Serial.print("."); }
  Serial.printf("\\n[wifi] %s\\n", WiFi.localIP().toString().c_str());
  if (USE_TLS) {
    wifiClientTls.setInsecure();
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
`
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
  const base = sanitizeFilename(
    room ? `${room.name}_${device.name}` : device.name,
  )
  return `nexus_${base}.ino`
}

function sanitizeFilename(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'device'
}

function escapeC(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}
