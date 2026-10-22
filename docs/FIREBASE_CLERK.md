# Firebase + Clerk secure integration

Nexus Home keeps **Firestore locked down**. The browser never gets Admin credentials and cannot read/write collections directly.

```
React (Clerk session) --Bearer JWT--> /api/* (Vercel or local :8787)
                                        | verifyToken(CLERK_SECRET_KEY)
                                        | require home ownership
                                        v
                                   Firebase Admin SDK
                                   (file path local / JSON env on Vercel)
                                        v
                                   Firestore (rules: deny all)
```

## What you already have (client)

From your `.env` / Firebase web app:

- `VITE_CLERK_PUBLISHABLE_KEY`
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_DEMO_MODE=false` for real auth UI

These initialize the Firebase **web** app and Clerk UI only.

## What is still required (server) — not invented for you

| Variable | Where to get it |
|----------|-----------------|
| `CLERK_SECRET_KEY` | [Clerk Dashboard](https://dashboard.clerk.com) → API Keys → **Secret key** (`sk_…`) |
| Admin credentials | Firebase Console → Project settings → **Service accounts** → Generate new private key |

Use **one** of:

| Env | When | Value |
|-----|------|--------|
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Local dev (recommended) | Relative path from project root, e.g. `secrets/firebase-service-account.json` |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Vercel / CI | Entire service-account JSON as a **single-line** string (no raw line breaks in `.env`) |

### Exact `FIREBASE_SERVICE_ACCOUNT_JSON` format

Must be valid JSON parsing to the standard Google service-account object Firebase downloads (same fields as the `.json` file):

```json
{
  "type": "service_account",
  "project_id": "your-project-id",
  "private_key_id": "…",
  "private_key": "-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----\n",
  "client_email": "firebase-adminsdk-…@your-project-id.iam.gserviceaccount.com",
  "client_id": "…",
  "auth_uri": "https://accounts.google.com/o/oauth2/auth",
  "token_uri": "https://oauth2.googleapis.com/token",
  "auth_provider_x509_cert_url": "https://www.googleapis.com/oauth2/v1/certs",
  "client_x509_cert_url": "https://www.googleapis.com/robot/v1/metadata/x509/…",
  "universe_domain": "googleapis.com"
}
```

Requirements:

- **One line** in the environment variable (minify the file, or paste into Vercel’s env UI which stores it as one value).
- `private_key` must keep the `\n` escape sequences inside the JSON string (as in the downloaded file), not real line breaks outside JSON.
- Required fields for Admin init: at least `client_email` and `private_key` (plus `project_id` recommended).
- Never use a `VITE_` prefix. Never import this into `src/`. Never commit the file or env value.

**Do not** put multiline pretty-printed JSON directly under `FIREBASE_SERVICE_ACCOUNT_JSON=` in `.env` — the local env loader does not support multiline values. Use `FIREBASE_SERVICE_ACCOUNT_PATH` locally instead.

Until Clerk secret + Admin credentials are set:

- `/api/health` reports `ok: false` and lists `missing`
- Dashboard data calls return **503** with the same list
- Demo mode (`VITE_DEMO_MODE=true`) still works offline via localStorage

## Deploy Firestore rules (deny all clients)

```bash
# Once: npm i -g firebase-tools && firebase login && firebase use nexus-home-18f73
firebase deploy --only firestore:rules,firestore:indexes
```

`firestore.rules` allows **no** client reads/writes. Admin SDK used by `/api` bypasses rules after Clerk verification.

## Local development

```bash
# 1) Copy the downloaded Firebase private key file into the repo (gitignored):
#    secrets/firebase-service-account.json
#
# 2) In .env:
#    CLERK_SECRET_KEY=sk_test_…
#    FIREBASE_SERVICE_ACCOUNT_PATH=secrets/firebase-service-account.json
#
# 3) Run API + Vite (Vite proxies /api → :8787)
npm run dev:all
```

1. Keep `VITE_DEMO_MODE=false` and your existing `VITE_*` keys.
2. Sign in with Clerk → create a home → data should land in Firestore under your Clerk `userId` as `ownerId`.
3. Open **Settings** → Integrations → API server should show **Ready**.

If the API process is not running, Settings will say it cannot reach `/api`.

## Vercel

Add under Project → Settings → Environment Variables (Production + Preview):

- All `VITE_*` used by the frontend
- `CLERK_SECRET_KEY`
- `FIREBASE_SERVICE_ACCOUNT_JSON` = minified one-line service account JSON (not the file path)

Redeploy after changing env vars. Do not upload the JSON file to the Vercel project filesystem for production secrets.

## Collections written by the API

| Collection | Purpose |
|------------|---------|
| `homes` | User-owned homes (`ownerId` = Clerk user id) |
| `rooms` | Rooms scoped by `homeId` |
| `devices` | Devices + state |
| `automations` | Automation rules |
| `deviceCommands` | Pending command queue for a **future** MQTT bridge |
| `activityLogs` | Audit trail (create/update actions) |

Authorization: every nested resource checks that `homes/{homeId}.ownerId ===` verified Clerk `userId`.

## Demo mode

`VITE_DEMO_MODE=true` skips Clerk + API and uses localStorage seed data (“Sunset Villa”). Use this until server env vars are in place and `/api/health` returns `ok: true`.

## MQTT / ESP32

**Not enabled by this integration.** See `docs/MQTT.md`. Do not claim remote hardware control works until MQTT env vars are set and the bridge is implemented and tested.
