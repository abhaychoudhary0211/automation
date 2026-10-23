# ESP32 firmware (Nexus Home)

Zero Code downloads from the **Devices** page include SoftAP Wi‑Fi setup + MQTT GPIO control.

## User setup flow

1. Flash the downloaded `.ino` (libraries: **PubSubClient**, **ArduinoJson**).
2. Phone joins the ESP hotspot (default `Nexus-Setup` / `nexus1234` — set in Zero Code step 3).
3. Open **http://192.168.4.1** → Nexus-styled page on the ESP.
4. Pick home router SSID + password → **Upload**.
5. Phone returns to home Wi‑Fi → open Nexus Home (Vercel/local) → toggle devices.

While on the ESP hotspot there is **no internet**, so the live Nexus website cannot load. The setup UI is served by the ESP itself. After Upload, control goes through MQTT to your broker (Credentials).

Hold **BOOT** ~3 seconds after power-on to clear saved Wi‑Fi and re-open the portal.

## Template in repo

`esp32_nexus_device/esp32_nexus_device.ino` is a simpler lab sketch. Prefer **Devices → Zero Code** for SoftAP + multi-relay boards.
