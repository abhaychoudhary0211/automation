# Create your own MQTT broker

Vercel cannot host an MQTT broker. Use one of these:

| Option | Best for |
|--------|----------|
| **A. Docker Mosquitto (this folder)** | Lab / ESP32 on same Wi‑Fi |
| **B. HiveMQ / EMQX free cloud** | Quick hosted broker |
| **C. Mosquitto on a VPS** | Own broker + live Vercel site → **[VPS.md](./VPS.md)** |

## A. Local broker (Docker)

### Prerequisites
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) installed and running

### Create password file (once)

From this `broker/` folder:

```powershell
cd C:\Users\abhay\Documents\Projects\automation\broker
docker run --rm -v ${PWD}:/mosquitto/config eclipse-mosquitto:2 mosquitto_passwd -c -b /mosquitto/config/passwd nexus nexus-dev-pass
```

### Start

```powershell
docker compose up -d
docker compose ps
```

### Point Nexus (local) at it

In project `.env` (server vars, no `VITE_`):

```env
MQTT_BROKER_URL=mqtt://127.0.0.1:1883
MQTT_USERNAME=nexus
MQTT_PASSWORD=nexus-dev-pass
MQTT_BRIDGE_TOKEN=dev-bridge-token-change-me
```

Run `npm run dev:all`, toggle a device, then:

```powershell
curl -X POST http://127.0.0.1:8787/api/mqtt-bridge -H "Authorization: Bearer dev-bridge-token-change-me"
```

ESP32 on the same LAN: set MQTT host to your PC’s IP (not `127.0.0.1`), port `1883`, same user/pass. Use `mqtt://` (no TLS) only for lab.

### Stop

```powershell
docker compose down
```

## B. Cloud broker (internet)

If the phone site is on Vercel and the ESP32 is at home, the broker must be reachable on the public internet (HiveMQ Cloud, etc.). See `docs/MQTT.md`.

## C. Why not “create broker on Vercel”?

MQTT needs a long‑lived TCP server. Vercel functions are short‑lived HTTP workers — they can **publish** as a client (our bridge), but they cannot **be** the broker.
