import type { Device, Room } from '@/types'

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

export const defaultLabBroker = (): FirmwareBrokerConfig => ({
  host: '192.168.1.8',
  port: 1883,
  useTls: false,
  username: 'nexus',
  password: 'nexus-dev-pass',
})

export function deviceTopic(device: Device): string {
  return device.mqttTopic?.trim() || `homes/${device.homeId}/devices/${device.id}`
}

/**
 * SinricPro-style: one ESP, many relays — Nexus MQTT instead of Sinric APP_KEY.
 * Wi‑Fi is baked in at download time (like their Zero Code step 3).
 */
export function generateBoardIno(opts: {
  boardLabel: string
  pins: ZeroCodeDevicePin[]
  broker: FirmwareBrokerConfig
  wifiSsid: string
  wifiPass: string
}): string {
  const { boardLabel, pins, broker, wifiSsid, wifiPass } = opts
  if (!pins.length) throw new Error('Select at least one device')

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

  const pinModes = pins.map((_, i) => `  pinMode(RELAYPIN_${i + 1}, OUTPUT);\n  applyPower_${i + 1}(false);`).join('\n')

  const subscribes = pins
    .map((_, i) => {
      const n = i + 1
      return `    {
      String setT = String(MQTT_TOPIC_${n}) + "/set";
      String stT = String(MQTT_TOPIC_${n}) + "/status";
      mqtt.publish(stT.c_str(), "online", true);
      mqtt.subscribe(setT.c_str(), 1);
      publishState_${n}();
      Serial.printf("[mqtt] sub %s\\n", setT.c_str());
    }`
    })
    .join('\n')

  const lwtTopic = `${deviceTopic(pins[0].device)}/status`

  return `/**
 * Nexus Home — Zero Code board firmware
 * Board: ${escapeC(boardLabel)}
 * Devices: ${pins.map((p) => p.device.name).join(', ')}
 *
 * Generated like SinricPro Zero Code, but uses YOUR MQTT broker (not Sinric cloud).
 * Flash: Arduino IDE → ESP32 + PubSubClient + ArduinoJson.
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

#define WIFI_SSID   "${escapeC(wifiSsid)}"
#define WIFI_PASS   "${escapeC(wifiPass)}"

const bool USE_TLS = ${broker.useTls ? 'true' : 'false'};
const char* MQTT_HOST = "${escapeC(broker.host)}";
const uint16_t MQTT_PORT = ${broker.port};
const char* MQTT_USER = "${escapeC(broker.username)}";
const char* MQTT_PASS_MQTT = "${escapeC(broker.password)}";
const char* MQTT_LWT = "${escapeC(lwtTopic)}";

${deviceBlocks}

WiFiClient wifiClientPlain;
WiFiClientSecure wifiClientTls;
PubSubClient mqtt;

${applyFns}

void onMessage(char* topic, byte* payload, unsigned int length) {
  Serial.printf("[mqtt] %s ← ", topic);
  for (unsigned int i = 0; i < length; i++) Serial.write(payload[i]);
  Serial.println();
  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, payload, length)) return;
${onMessageBody}
}

void ensureMqtt() {
  while (!mqtt.connected()) {
    String clientId = String("nexus-board-") + String((uint32_t)ESP.getEfuseMac(), HEX);
    Serial.printf("[mqtt] connecting %s:%u...\\n", MQTT_HOST, MQTT_PORT);
    if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS_MQTT, MQTT_LWT, 1, true, "offline")) {
${subscribes}
      Serial.println("[mqtt] ok");
    } else {
      Serial.printf("[mqtt] failed rc=%d\\n", mqtt.state());
      delay(2000);
    }
  }
}

void setupWiFi() {
  Serial.printf("[wifi] Connecting");
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    Serial.print(".");
    delay(250);
  }
  Serial.printf("\\n[wifi] IP %s\\n", WiFi.localIP().toString().c_str());
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\\n[nexus] Zero Code board boot");
${pinModes}
  setupWiFi();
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

/** @deprecated single-device helper — prefer generateBoardIno */
export function generateDeviceIno(
  device: Device,
  broker: FirmwareBrokerConfig,
  roomName?: string,
  wifiSsid = 'YOUR_WIFI_SSID',
  wifiPass = 'YOUR_WIFI_PASSWORD',
  relayPin = 26,
): string {
  return generateBoardIno({
    boardLabel: roomName ? `${roomName} / ${device.name}` : device.name,
    pins: [{ device, relayPin }],
    broker,
    wifiSsid,
    wifiPass,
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

export function boardInoFilename(label: string) {
  return `nexus_${sanitizeFilename(label) || 'board'}.ino`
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
