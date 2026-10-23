# ESP32 firmware (Nexus Home)

**Source code:** [`esp32_nexus_device/esp32_nexus_device.ino`](./esp32_nexus_device/esp32_nexus_device.ino)

This is the only device firmware in the repo. Edit Wi‑Fi / broker / topic at the top of that file, then flash with Arduino IDE or PlatformIO.

## Libraries

- PubSubClient  
- ArduinoJson  

## Lab (real hardware on your Wi‑Fi, before VPS)

1. PC: `npm run dev:lab` (MQTT on port **1883**)  
2. Windows: `ipconfig` → note IPv4 (e.g. `192.168.1.10`)  
3. In the `.ino`: `USE_TLS = false`, `MQTT_PORT = 1883`, `MQTT_HOST = <PC IP>`, user/pass `nexus` / `nexus-dev-pass`  
4. Paste `mqttTopic` from Nexus **Settings** (no `/set`)  
5. Flash ESP32, Serial Monitor **115200**  
6. Toggle the device in the dashboard → Serial should show `[mqtt] …/set` and relay GPIO changes  

Allow port **1883** in Windows Firewall if the ESP32 cannot connect.

## Production (after Mosquitto on VPS)

- `USE_TLS = true`, port **8883**, host `mqtt.yourdomain.com`  
- Same username/password as Mosquitto / Vercel `MQTT_*`  
