# NexusHome (Arduino library)

Install **once**, then Zero Code sketches only need `#include <NexusHome.h>`.

## Install

1. Download `NexusHome.zip` from Nexus → Devices → Zero Code (Download library), or zip this folder.
2. Arduino IDE → **Sketch → Include Library → Add .ZIP Library…**
3. Board: ESP32 / ESP32-S3. Also install **PubSubClient** and **ArduinoJson**.

Broker host/port/TLS CA live in `src/NexusCloud.cpp` inside the library — not as a tab next to your `.ino`.
