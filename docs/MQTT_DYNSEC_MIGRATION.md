# Mosquitto Dynamic Security migration (Nexus Home)

## Inspection summary

| Item | Finding |
|------|---------|
| Image | `eclipse-mosquitto:2` (Mosquitto ≥ 2.0) |
| Plugin | Bundled as `mosquitto_dynamic_security.so` at **`/usr/lib/mosquitto_dynamic_security.so`** (confirmed path used in `broker/vps/mosquitto.conf`; verify on VPS with `docker run --rm eclipse-mosquitto:2 ls /usr/lib/mosquitto_dynamic_security.so`) |
| Today | `password_file` + `acl.conf` (static; new boards need `mosquitto_passwd` + restart) |
| Goal | Runtime `createClient` / roles via `$CONTROL/dynamic-security/v1` — **no SSH / no passwd / no restart per board** |
| App path | `POST /api/devices?provisionBoard=1` → `registerBoardMqttUser` (`server/lib/mosquittoDynsec.js`) before Firestore `status: provisioned` |
| Revoke / reset | `POST /api/devices?revokeBoard=1` · `POST /api/devices?resetBoardCredentials=1` |

DynSec is the supported mechanism inside the official image. No third-party broker required.

### Local plugin check (optional)

```bash
docker run --rm eclipse-mosquitto:2 ls -la /usr/lib/mosquitto_dynamic_security.so
```

If the path differs on your tag, update `plugin` in `broker/vps/mosquitto.conf` before cutover.

## What stays the same

- TLS on **8883**, `allow_anonymous false`
- Existing **`nexus_bridge`** username/password (create as a DynSec **client** with the **same** password you already use on Vercel — do not invent a new bridge password)
- Topic trees: `boards/<boardId>/#`, legacy `devices/<deviceId>/#`
- Vercel bridge + mqtt-worker keep using `MQTT_USERNAME` / `MQTT_PASSWORD` (bridge only)
- **Admin** DynSec user is **separate** (`MQTT_DYNSEC_ADMIN_*`) — never the bridge password, never shipped to React/ESP

## One-time broker cutover (planned restart once)

1. On the VPS, pull updated `broker/vps/` files (`mosquitto.conf`, `docker-compose.yml`, `scripts/`).
2. Set env for init (do not commit secrets):
   ```bash
   export MQTT_DYNSEC_ADMIN_USER='nexus_dynsec_admin'
   export MQTT_DYNSEC_ADMIN_PASSWORD='…strong unique…'   # NOT the bridge password
   export MQTT_BRIDGE_USER='nexus_bridge'
   export MQTT_BRIDGE_PASSWORD='…existing bridge password…'  # same as Vercel MQTT_PASSWORD
   ```
3. Run init (creates `dynamic-security.json` + bridge client/role):
   ```bash
   cd ~/nexus-broker   # or your vps folder
   ./scripts/init-dynsec.sh
   ```
4. `docker compose up -d` (or `restart`) **once** so the plugin loads.
5. On Vercel / `.env` add:
   ```text
   MQTT_DYNSEC_ADMIN_USERNAME=nexus_dynsec_admin
   MQTT_DYNSEC_ADMIN_PASSWORD=…same as step 2…
   MQTT_BOARD_CREDENTIALS_KEY=…32+ byte secret for AES wrapping board passwords in Firestore…
   ```
6. Leave `MQTT_USERNAME=nexus_bridge` / `MQTT_PASSWORD` unchanged.

After cutover, Zero Code **Provision + sketch** registers boards via the API → DynSec automatically.

## Rollback

Restore previous `mosquitto.conf` with `password_file` + `acl.conf`, remount `passwd`, restart once. DynSec JSON can remain unused.

## Security notes

- DynSec admin credentials: server env only (`MQTT_DYNSEC_ADMIN_*`). Never `VITE_*`, never ESP firmware, never bridge password.
- Each board gets role `role-board-<boardId>` with ACL only on `boards/<boardId>/#` (all relays on that board).
- Board MQTT passwords: returned once to the signed-in owner for firmware flash; Firestore stores hash + optional AES (`MQTT_BOARD_CREDENTIALS_KEY`) for reset/re-flash.
- Firestore board doc stays `pending_broker` until DynSec succeeds, then `provisioned`. Failures → `broker_failed` + best-effort DynSec cleanup.
- Existing passwd users are **not** auto-migrated; after cutover, new boards use DynSec only. Leave legacy devices on `devices/<id>/#` via bridge until re-provisioned.

## Environment variables (server)

| Variable | Purpose |
|----------|---------|
| `MQTT_BROKER_URL` | Bridge + default DynSec endpoint (`mqtts://…:8883`) |
| `MQTT_USERNAME` / `MQTT_PASSWORD` | **`nexus_bridge` only** — worker / bridge |
| `MQTT_DYNSEC_ADMIN_USERNAME` / `MQTT_DYNSEC_ADMIN_PASSWORD` | DynSec control client (privileged) |
| `MQTT_DYNSEC_BROKER_URL` | Optional; e.g. `mqtt://127.0.0.1:1883` over SSH tunnel |
| `MQTT_BOARD_CREDENTIALS_KEY` | Optional AES key to seal board passwords in Firestore |

## Tests

```bash
npm test
```

Runs DynSec command-builder + seal unit tests (no live broker / no ESP required).
