# Nexus Home

Worldwide home automation dashboard — **React, Vite, TypeScript, Tailwind**, **Clerk** auth, **Firebase Firestore** via **Vercel `/api` + Admin SDK**.

## Security model

- Browser: Clerk session + Firebase **web** config only (`VITE_*`)
- Server: verifies Clerk JWT, checks home ownership, reads/writes Firestore with **Firebase Admin**
- `firestore.rules`: **deny all** client access (no public database)
- Demo mode: localStorage fallback when `VITE_DEMO_MODE=true`
- **MQTT/ESP32 is not claimed working** until configured and tested separately (`docs/MQTT.md`)

## Quick start

### Demo (no secrets)

```bash
# .env
VITE_DEMO_MODE=true
npm run dev
```

### Real Clerk + Firestore

1. Keep your `VITE_CLERK_*` and `VITE_FIREBASE_*` values (`VITE_DEMO_MODE=false`).
2. Add **server** env (do not invent — copy from dashboards):
   - `CLERK_SECRET_KEY`
   - `FIREBASE_SERVICE_ACCOUNT_JSON`
3. Deploy rules: `firebase deploy --only firestore:rules,firestore:indexes`
4. Run API + web:

```bash
npm run dev:all
```

5. Sign in → Settings should show API **Ready** → create a home.

Details: [`docs/FIREBASE_CLERK.md`](docs/FIREBASE_CLERK.md)

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Vite only (UI; `/api` proxied to :8787 if API is up) |
| `npm run dev:api` | Local Clerk+Admin API on port 8787 |
| `npm run dev:all` | API + Vite together |
| `npm run build` | Production client build |

## MQTT / ESP32 (hardware)

Cloud toggles already queue `deviceCommands`. To move relays:

1. Create a TLS broker (e.g. HiveMQ Cloud) — see [`docs/MQTT.md`](docs/MQTT.md)
2. Set `MQTT_BROKER_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_BRIDGE_TOKEN` on Vercel
3. Flash [`firmware/esp32_nexus_device`](firmware/esp32_nexus_device/esp32_nexus_device.ino)
4. Toggle a device + `POST /api/mqtt-bridge` with the bearer token

## Deploy

See **[`docs/DEPLOY.md`](docs/DEPLOY.md)** for Firestore rules + Vercel env vars.

```bash
npx firebase-tools login
npm run deploy:firestore
npx vercel login
npx vercel
```

## Missing configuration

If `/api/health` returns `missing: ["CLERK_SECRET_KEY", ...]`, add those variables. The app will **report** gaps instead of fabricating credentials.

## Project layout

```
src/           UI, Clerk, client Firebase init, API client
server/lib/    Clerk verify, Admin SDK, ownership checks, data layer
server/local-api.ts   Local /api for development
api/           Vercel serverless entry (catch-all + mqtt stub)
firestore.rules       Deny-all client access
docs/          FIREBASE_CLERK, AUTH, MQTT
```
