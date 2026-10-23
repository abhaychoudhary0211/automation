# Create your own MQTT broker

Vercel cannot host an MQTT broker. Use one of these:

| Option | Best for |
|--------|----------|
| **A. Docker Mosquitto (this folder)** | Lab / ESP32 on same Wi‑Fi |
| **B. HiveMQ / EMQX free cloud** | Quick hosted broker |
| **C. Mosquitto on a VPS** | Own broker + live Vercel site → **[VPS.md](./VPS.md)** |

## A. Local broker (recommended first)

### Option 1 — Node lab broker (no Docker)

Already wired in `.env`. From the project root:

```powershell
cd C:\Users\abhay\Documents\Projects\automation
npm run dev:lab
```

That starts **mqtt** (1883) + **api** (8787) + **vite**. Check:

```powershell
curl http://127.0.0.1:8787/api/mqtt-bridge
# → configured: true

# After toggling a device in the UI:
curl -X POST http://127.0.0.1:8787/api/mqtt-bridge -H "Authorization: Bearer dev-bridge-token-change-me"
```

Broker-only: `npm run dev:mqtt`

ESP32 on the same Wi‑Fi: PC LAN IP, port `1883`, user `nexus` / `nexus-dev-pass`.

### Option 2 — Docker Mosquitto

Needs [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```powershell
cd C:\Users\abhay\Documents\Projects\automation\broker
docker run --rm -v ${PWD}:/mosquitto/config eclipse-mosquitto:2 mosquitto_passwd -c -b /mosquitto/config/passwd nexus nexus-dev-pass
docker compose up -d
```

Same `.env` as above. Stop with `docker compose down`.

## B. Cloud broker (internet)

If the phone site is on Vercel and the ESP32 is at home, the broker must be reachable on the public internet (HiveMQ Cloud, etc.). See `docs/MQTT.md`.

## C. Why not “create broker on Vercel”?

MQTT needs a long‑lived TCP server. Vercel functions are short‑lived HTTP workers — they can **publish** as a client (our bridge), but they cannot **be** the broker.
