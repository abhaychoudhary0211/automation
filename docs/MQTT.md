# ESP32 + Secure MQTT Architecture

**Status: not enabled / not tested in this project yet.** Do not claim MQTT or ESP32 remote control works until broker env vars are set and `api/mqtt-bridge.ts` is implemented and verified.

Nexus Home keeps **broker credentials off the browser**. Authorized app data goes through Clerk-verified `/api` + Firebase Admin. Hardware control would go through a separate MQTT bridge.

```
┌─────────────┐     Clerk JWT      ┌──────────────┐
│  React app  │ ─────────────────► │  Firestore   │
│  (Vercel)   │  device state +    │  homes/rooms │
└─────────────┘  deviceCommands    │  devices/... │
                                   └──────┬───────┘
                                          │ Admin SDK (server only)
                                   ┌──────▼───────┐
                                   │ MQTT bridge  │  MQTT_USERNAME /
                                   │ /api/...     │  MQTT_PASSWORD (TLS)
                                   └──────┬───────┘
                                          │ mqtts://
                                   ┌──────▼───────┐
                                   │  MQTT broker │
                                   └──────┬───────┘
                                          │
                                   ┌──────▼───────┐
                                   │    ESP32     │
                                   └──────────────┘
```

## Topic convention

| Direction | Topic | Payload |
|-----------|--------|---------|
| App → device | `homes/{homeId}/devices/{deviceId}/set` | `{ "power": true, "brightness": 80 }` |
| Device → app | `homes/{homeId}/devices/{deviceId}/state` | `{ "power": true, "brightness": 80, "rssi": -61 }` |
| LWT / status | `homes/{homeId}/devices/{deviceId}/status` | `"online"` / `"offline"` |

Store the base topic on each Firestore `devices` document as `mqttTopic` (no secrets).

## Security checklist

1. **TLS only** (`mqtts://` on 8883) with a trusted CA on the ESP32.
2. **Per-device credentials** or ACLs so a device can only pub/sub its own topics.
3. **Never** put `MQTT_PASSWORD`, broker private keys, or Firebase Admin JSON in `VITE_*` vars.
4. Deploy bridge secrets in **Vercel → Settings → Environment Variables** (Production/Preview).
5. Firestore rules: clients can only create `deviceCommands` with `status: "pending"` for homes they own.
6. Prefer short-lived device certs or rotating passwords provisioned out-of-band.

## Client flow (already implemented)

1. User toggles a device in the dashboard.
2. App updates `devices/{id}.state` in Firestore (optimistic UI).
3. App adds `deviceCommands/{id}` with `{ ownerId, homeId, deviceId, mqttTopic, payload, status: "pending" }`.
4. Bridge (future) publishes to MQTT and updates command status.

## ESP32 sketch (pseudocode)

```cpp
// Use WiFi + PubSubClient or esp-mqtt with TLS
// mqttUser / mqttPass from NVS provisioning — not hardcoded in public repos
subscribe(mqttTopic + "/set");
onMessage -> apply relays/PWM -> publish state
setWill(mqttTopic + "/status", "offline");
publish(mqttTopic + "/status", "online", retained);
```

## Enabling the bridge

1. Add server env vars from `.env.example` (non-`VITE_` section).
2. `npm i mqtt firebase-admin @vercel/node` when you implement publishing.
3. Complete `api/mqtt-bridge.ts` using Admin SDK + `mqtt.connect(MQTT_BROKER_URL, { username, password, protocol: 'mqtts' })`.
4. Optionally run on a schedule (`vercel.json` cron) or Cloud Function on `deviceCommands` create.
