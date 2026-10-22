# Deploy Nexus Home (Firebase rules + Vercel)

## 1. Firestore rules (deny-all clients)

From the project root (already pointed at `nexus-home-18f73` via `.firebaserc`):

```bash
npx firebase-tools login
npm run deploy:firestore
```

That deploys `firestore.rules` + `firestore.indexes.json`. Until this succeeds, the database may still be in a looser test mode from when you created the project — deploy ASAP.

## 2. Vercel

```bash
npx vercel login
npx vercel
```

Or connect the Git repo in the Vercel dashboard (Import Project).

### Environment variables (Production + Preview)

**Client (`VITE_*`):**

| Name | Notes |
|------|--------|
| `VITE_DEMO_MODE` | `false` |
| `VITE_CLERK_PUBLISHABLE_KEY` | `pk_test_…` or `pk_live_…` |
| `VITE_FIREBASE_API_KEY` | Firebase web config |
| `VITE_FIREBASE_AUTH_DOMAIN` | |
| `VITE_FIREBASE_PROJECT_ID` | `nexus-home-18f73` |
| `VITE_FIREBASE_STORAGE_BUCKET` | |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | |
| `VITE_FIREBASE_APP_ID` | |

**Server only (never `VITE_`):**

| Name | Notes |
|------|--------|
| `CLERK_SECRET_KEY` | Clerk secret (`sk_…`) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | **Minified one-line** contents of your service-account JSON (not a file path) |

Local file path (`FIREBASE_SERVICE_ACCOUNT_PATH`) does **not** work on Vercel — paste JSON instead.

### Clerk dashboard

Add your Vercel URL(s) under Clerk → Configure → Domains / allowed origins / redirect URLs, e.g.:

- `https://your-app.vercel.app`
- `http://localhost:5173` (dev)

## 3. Smoke test after deploy

1. Open the Vercel URL → sign in with Clerk  
2. Settings → API server should show **Connected**  
3. Create/toggle a device → confirm in Firebase Console → Firestore  
4. MQTT/ESP32 still **not** required for this step  

## 4. After this works → ESP32

See `docs/MQTT.md` (broker + `MQTT_*` server env + bridge implementation).
