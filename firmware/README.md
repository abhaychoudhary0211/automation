# ESP32 firmware (Nexus Home)

## Commercial product (SoftAP + TLS + claim)

See **`esp32_commercial/`** and **`docs/COMMERCIAL_ONBOARDING.md`**.

- SoftAP portal: home Wi‑Fi only (no MQTT secrets)  
- Broker: `mqtt.iamabhay0211.site:8883` with ISRG Root X1 (no `setInsecure`)  
- Per-device Mosquitto user + QR claim in the app  

**Not production-proven until the doc’s test plan passes.**

## DIY Zero Code (lab)

Downloads from **Devices → Zero Code**: SoftAP + multi-relay MQTT (may use lab broker / optional TLS insecure for LAN).

1. Flash `.ino` (PubSubClient + ArduinoJson; **ESP32-S3-Zero** also needs **Adafruit NeoPixel**).  
2. Phone → ESP hotspot → **http://192.168.4.1**.  
3. Pick home Wi‑Fi → Connect.  
4. Phone on home Wi‑Fi → Nexus app toggles.

**ESP32-S3-Zero onboard RGB (GPIO21, `NEO_RGB`):** cycles while SoftAP / joining Wi‑Fi; solid green when Wi‑Fi + MQTT connected; solid red on failure. Not hardware-verified until flashed on a real board.

Hold **BOOT** ~3–4s at boot to clear Wi‑Fi NVS.
