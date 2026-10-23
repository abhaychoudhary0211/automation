# ESP32 + Secure MQTT

**Status:** Bridge code is implemented (`api/mqtt-bridge.js`). Hardware control is only real after you configure a broker, add env vars, flash the ESP32, and verify a toggle.

```
Dashboard toggle → Firestore deviceCommands (pending)
                         ↓
              POST /api/mqtt-bridge  (or Vercel cron)
                         ↓
              MQTT publish  {mqttTopic}/set
                         ↓
                       ESP32
```

## 1. Create a broker (you have options)

**You create the broker** — Nexus only connects to it. It cannot run *on* Vercel.

| Option | When to use |
|--------|-------------|
| **Local Mosquitto (Docker)** | Lab test on your PC / ESP32 on same Wi‑Fi → [`broker/README.md`](../broker/README.md) |
| **HiveMQ Cloud (free)** | Live site on Vercel talking to ESP32 at home over the internet |
| **VPS Mosquitto** | Full control + TLS — step-by-step **[broker/VPS.md](../broker/VPS.md)** |

### HiveMQ Cloud (internet)

1. Sign up at [HiveMQ Cloud](https://www.hivemq.com/mqtt-cloud-broker/).
2. Create a cluster → copy the **hostname** (e.g. `xxxx.s1.eu.hivemq.cloud`).
3. Create an MQTT **username + password**.
4. Broker URL:
   ```text
   mqtts://xxxx.s1.eu.hivemq.cloud:8883
   ```

### Local Docker (lab)

```powershell
cd broker
docker run --rm -v ${PWD}:/mosquitto/config eclipse-mosquitto:2 mosquitto_passwd -c -b /mosquitto/config/passwd nexus nexus-dev-pass
docker compose up -d
```

Then set `MQTT_BROKER_URL=mqtt://127.0.0.1:1883` (details in `broker/README.md`).

## 2. Server env vars (never `VITE_`)

Local `.env` **and** Vercel → Environment Variables (Production + Preview):

| Variable | Example |
|----------|---------|
| `MQTT_BROKER_URL` | `mqtts://xxxx.s1.eu.hivemq.cloud:8883` |
| `MQTT_USERNAME` | `nexus_bridge` (bridge only) |
| `MQTT_PASSWORD` | bridge password |
| `MQTT_BRIDGE_TOKEN` | long random secret (you invent), e.g. `openssl rand -hex 24` |
| `MQTT_DYNSEC_ADMIN_USERNAME` / `PASSWORD` | DynSec admin — **not** bridge; see [MQTT_DYNSEC_MIGRATION.md](./MQTT_DYNSEC_MIGRATION.md) |
| `MQTT_BOARD_CREDENTIALS_KEY` | optional AES key to seal board passwords in Firestore |

Also keep `FIREBASE_SERVICE_ACCOUNT_JSON` / path as already configured.

Redeploy Vercel after adding vars.

## 3. Flush commands (bridge)

**Status:**
```bash
curl https://automation-nexus.vercel.app/api/mqtt-bridge
```

**Process pending commands:**
```bash
curl -X POST https://automation-nexus.vercel.app/api/mqtt-bridge ^
  -H "Authorization: Bearer YOUR_MQTT_BRIDGE_TOKEN"
```

After a dashboard **Turn on**, the API also tries a best-effort kick of `/api/mqtt-bridge`. You can always run the POST above. Firestore `deviceCommands` should move from `pending` → `sent`.

Vercel cron (hourly in `vercel.json`) is a backup; Hobby plans may limit cron frequency — manual POST / kick is the reliable path while testing.

## 4. Topics (from Settings)

Each device has `mqttTopic` = `devices/{deviceId}` (Firestore doc id = Mosquitto username):

```text
devices/5e427e2b-f6e2-4ed9-9f80-ebd8bdd5c938
```

| Direction | Topic | Payload |
|-----------|--------|---------|
| Bridge (`nexus_bridge`) → ESP | `{mqttTopic}/set` | `{"power":true}` |
| ESP → broker | `{mqttTopic}/state` | `{"power":true,"deviceId":"…"}` |
| Status / LWT | `{mqttTopic}/status` | `online` / `offline` |

ESP authenticates as `{deviceId}` / per-device password (ACL `devices/%u/#`). Never burn `nexus_bridge` into firmware.

\*Online/offline and state feedback require the long-running worker (below), not Vercel alone.

## 4b. Presence worker (required for real Online)

Vercel cannot hold an MQTT socket. Run on your VPS or PC (same `.env` as the API):

```bash
npm run mqtt:worker
```

Local `npm run dev:api` starts this worker automatically when `MQTT_*` is set.

| ESP publishes | Worker writes |
|---------------|---------------|
| `{topic}/status` = `online` / `offline` | `devices.status` |
| `{topic}/state` JSON | `devices.state` + online |

Dashboard **Online** only after the ESP heartbeats status (Zero Code every ~30s). Stale (~90s) → Offline.

## 5. ESP32 firmware

Starter sketch: [`firmware/esp32_nexus_device/esp32_nexus_device.ino`](../firmware/esp32_nexus_device/esp32_nexus_device.ino)

1. Install ESP32 board support + libraries: **PubSubClient**, **ArduinoJson**.
2. Paste Wi‑Fi, HiveMQ host/user/pass, and the device `mqttTopic` from Settings.
3. Wire a relay to `RELAY_PIN`.
4. Flash, open Serial if needed, then toggle the device in Nexus and run the bridge POST.

## Security

- TLS (`mqtts://` :8883) only in production.
- Never put MQTT passwords in `VITE_*` or commit them.
- Protect `/api/mqtt-bridge` POST with `MQTT_BRIDGE_TOKEN`.
- Prefer broker ACLs so each device user can only access its topic prefix.

## Verify checklist

- [ ] `GET /api/mqtt-bridge` → `configured: true`
- [ ] Toggle device in app → new `deviceCommands` doc `pending`
- [ ] `POST /api/mqtt-bridge` with bearer token → `sent: 1`
- [ ] ESP32 receives `/set` and relay clicks
- [ ] Only then claim hardware control works
