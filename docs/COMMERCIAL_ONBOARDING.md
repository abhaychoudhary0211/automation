# Commercial device onboarding

**Status:** Firmware SoftAP + TLS MQTT + claim API are **implemented in code**.  
**Do not claim the full commercial flow works** until Mosquitto per-device users, CA validation on hardware, SoftAP → home Wi‑Fi, claim, and GPIO toggles are tested end-to-end.

## Architecture

```
Box QR (deviceId + claimSecret)
        │
        ▼
Customer SoftAP ──► 192.168.4.1 (Wi‑Fi SSID/password ONLY)
        │                    MQTT secrets never on this page
        ▼
NVS save + reboot → STA → mqtts://mqtt.iamabhay0211.site:8883
        │                 (per-device Mosquitto user = DEVICE_ID)
        ▼
Nexus app Claim ──► Firestore productDevices → devices doc
        │              mqttTopic = devices/{deviceId}
        ▼
Dashboard toggle → deviceCommands → bridge → …/set → relay
```

## What was added

| Area | Path |
|------|------|
| Commercial firmware | `firmware/esp32_commercial/esp32_commercial.ino` |
| ISRG Root X1 PEM | `firmware/esp32_commercial/isrgrootx1.pem` |
| Mosquitto ACL | `broker/vps/acl.conf` (+ `acl_file` in `mosquitto.conf`) |
| Factory + claim API | `POST /api/factory/*`, `POST /api/devices/claim` |
| App UI | **Devices → Claim device** (also `?claim=&secret=` from QR) |

DIY **Zero Code** provisions a physical **board** (`POST /api/devices?provisionBoard=1`): MQTT user = `boardId`, topics `boards/{boardId}/{switchId}/…`, multi-relay OK. Platform Clerk login is never the Mosquitto password. TLS via NexusHome (`setCACert`). Do not use `setInsecure()`.

## Backend / ops you must do

1. **Vercel / server env**
   - `MQTT_BROKER_URL=mqtts://mqtt.iamabhay0211.site:8883`
   - `MQTT_USERNAME=nexus_bridge` (bridge user — not a device)
   - `MQTT_PASSWORD=…`
   - `MQTT_BRIDGE_TOKEN=…`
   - `FACTORY_PROVISION_TOKEN=…` (factory tooling only)

2. **Mosquitto on VPS**
   - Deploy updated `acl.conf` + `passwd`
   - Create bridge user: `mosquitto_passwd -b passwd nexus_bridge '…'`
   - Per unit: `mosquitto_passwd -b passwd <deviceId> '<mqttPassword>'`
   - Restart container

3. **Factory flash** (per unit)
   - `POST /api/factory/identity` with `Authorization: Bearer FACTORY_PROVISION_TOKEN`
   - `POST /api/factory/devices` with `{ deviceId, claimSecret }`
   - Create Mosquitto user `deviceId` / mqttPassword
   - Flash firmware with `DEVICE_ID`, `CLAIM_SECRET`, `MQTT_USER=deviceId`, `MQTT_PASS`
   - Print QR: claim URL returned as `claimQr` (or encode deviceId+secret)

4. **Customer**
   - SoftAP → home Wi‑Fi Connect
   - Open Nexus → Claim (scan QR)
   - Toggle on Dashboard

## Topic contract (preserved with dashboard)

| Direction | Topic | Payload |
|-----------|--------|---------|
| Bridge → ESP | `devices/{deviceId}/set` | `{"power":true}` |
| ESP → broker | `devices/{deviceId}/state` | `{"power":true,"deviceId":"…"}` |
| LWT | `devices/{deviceId}/status` | `online` / `offline` |

Claimed Firestore `devices.mqttTopic` is set to `devices/{deviceId}` so the existing bridge keeps working.

## Hardware test plan

1. Provision one product in Firestore + Mosquitto + flash commercial sketch.  
2. Erase Wi‑Fi (hold BOOT ~4s) → join SoftAP → portal → Connect to home Wi‑Fi → device reboots.  
3. Serial: `[wifi] ok` then `[mqtt] connected` (TLS must succeed without `setInsecure`).  
4. Claim in app → device appears with topic `devices/…`.  
5. Toggle → `deviceCommands` → bridge POST → relay moves.  
6. Factory-reset Wi‑Fi again; claim secret must **not** reuse after first claim.

## Security notes

- SoftAP page: Wi‑Fi only (+ public deviceId display).  
- Claim secret: SHA-256 in Firestore; invalidated after claim.  
- MQTT password: Mosquitto + flash only — never in SoftAP UI or claim form.  
- TLS: ISRG Root X1 embedded in commercial firmware.
