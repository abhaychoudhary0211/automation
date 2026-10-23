# Mosquitto Dynamic Security migration (Nexus Home)

## Inspection summary

| Item | Finding |
|------|---------|
| Image | `eclipse-mosquitto:2` (Mosquitto ≥ 2.0) |
| Plugin | `/usr/lib/mosquitto_dynamic_security.so` (verify on VPS before cutover) |
| Today | Static `password_file` + `acl.conf` |
| Goal | Runtime clients via `$CONTROL/dynamic-security/v1` — no per-board SSH / `mosquitto_passwd` / restart |
| Init | `broker/vps/scripts/init-dynsec.sh` (idempotent; never overwrites existing `dynamic-security.json`) |
| CLI contract | `broker/vps/scripts/dynsecCliSpec.js` (tested) |

### Plugin preflight (on VPS)

```bash
docker run --rm eclipse-mosquitto:2 ls -la /usr/lib/mosquitto_dynamic_security.so
```

If the path differs, update `plugin` in `broker/vps/mosquitto.conf` **before** cutover.

## What stays the same

- TLS on **8883** (compose publishes only 8883)
- Localhost **1883** inside the container for DynSec admin (not published)
- Existing **`nexus_bridge`** password (script sets the **same** password you pass in — does not invent a new one)
- Topic trees: `boards/<boardId>/#`, legacy `devices/<deviceId>/#`
- Vercel bridge / mqtt-worker: `MQTT_USERNAME` / `MQTT_PASSWORD` unchanged
- Unrelated VPS services untouched
- DynSec admin: **`MQTT_DYNSEC_ADMIN_*` only** — never bridge password, never React/ESP

## Legacy static `passwd` clients (read before cutover)

After `mosquitto.conf` switches to **DynSec only** (no `password_file`), clients that exist **only** in the old `passwd` file **will not authenticate**. This is intentional — DynSec does not silently import `passwd`.

| Client type | Action |
|-------------|--------|
| `nexus_bridge` | Created/ensured by `init-dynsec.sh` with **existing** `MQTT_BRIDGE_PASSWORD` |
| New Zero Code boards (`nxb-…`) | Auto-registered by API after cutover |
| Legacy single-device users (`devices/<id>/#`) | **Migrate** (below) or re-flash / re-provision |
| Old board users already in `passwd` | Migrate with **same** password, or Zero Code reset |

### Inventory (on VPS, before cutover)

```bash
cd ~/nexus-broker   # your compose directory
cp -a passwd "passwd.backup-$(date +%Y%m%d)"   # keep for rollback
# List usernames (passwd file format: user:hash) — do not paste hashes into chat/tickets
cut -d: -f1 passwd
```

### Migrate one legacy user into DynSec (same password)

```bash
# After init-dynsec.sh has succeeded and the broker is up:
export ADMIN_USER=nexus_dynsec_admin
export ADMIN_PASS='…existing dynsec admin…'
export LEGACY_USER='deviceOrBoardId'
export LEGACY_PASS='…same password the device already uses…'

ctrl() {
  docker run --rm --network container:nexus-mosquitto eclipse-mosquitto:2 \
    mosquitto_ctrl -h 127.0.0.1 -p 1883 -u "$ADMIN_USER" -P "$ADMIN_PASS" dynsec "$@"
}

# Boards (multi-relay / Zero Code style)
ROLE="role-board-$LEGACY_USER"
TOPIC="boards/${LEGACY_USER}/#"

# OR legacy single-device topic tree instead:
# ROLE="role-device-$LEGACY_USER"
# TOPIC="devices/${LEGACY_USER}/#"

ctrl createRole "$ROLE"
for T in publishClientSend publishClientReceive subscribePattern unsubscribePattern; do
  ctrl addRoleACL "$ROLE" "$T" "$TOPIC" allow 1
done
# Official createClient (dynsec_client__create): username then -p password
ctrl createClient "$LEGACY_USER" -p "$LEGACY_PASS"
ctrl addClientRole "$LEGACY_USER" "$ROLE" 1
ctrl enableClient "$LEGACY_USER"
```

Do **not** remove `passwd.backup-*` until every production device has connected successfully on DynSec.

## Official `mosquitto_ctrl dynsec` forms used

| Command | Correct argv |
|---------|----------------|
| init | `dynsec init <file> <admin-user> <admin-password>` |
| createClient | `createClient <username> -p <password>` (verified: `dynsec_client__create` uses `argv[0]` as username) |
| setClientPassword | `setClientPassword <username> <password>` |
| createRole | `createRole <rolename>` |
| addRoleACL | `addRoleACL <rolename> <acltype> <topic> allow\|deny <priority>` |
| addClientRole | `addClientRole <username> <rolename> <priority>` |
| enableClient | `enableClient <username>` |

Priority is set explicitly to **1** (higher evaluates first). Do not omit it in production scripts.

**Secrets:** `init-dynsec.sh` mounts passwords from chmod-600 temp files into the helper container so they are not placed on the host `docker run` argv, and logs redact `-p` / password fields. Prefer MQTT DynSec from the API (`mosquittoDynsec.js`) for routine board provisioning (passwords in TLS MQTT payloads, not shell argv).

**Binary check on VPS** (Docker was not available on the authoring host):

```bash
docker run --rm eclipse-mosquitto:2 sh -c "mosquitto_ctrl help dynsec 2>&1 | head -40"
# Optional: confirm createClient help mentions username before options
```

## One-time production cutover (for review — do not run until approved)

**This repo change does not rotate credentials and does not execute migration.** On the VPS, after review:

1. **Maintenance window** — expect one Mosquitto container recreate/restart when compose applies the new `mosquitto.conf`.
2. Copy updated files into the broker directory (`mosquitto.conf`, `docker-compose.yml`, `scripts/`).
3. Inventory + backup `passwd` (see above). Migrate critical legacy users **or** accept they go offline until re-provisioned.
4. Export env (do not commit):

   ```bash
   export MQTT_DYNSEC_ADMIN_USER='nexus_dynsec_admin'
   export MQTT_DYNSEC_ADMIN_PASSWORD='…strong unique…'   # NOT the bridge password
   export MQTT_BRIDGE_USER='nexus_bridge'
   export MQTT_BRIDGE_PASSWORD='…EXISTING Vercel MQTT_PASSWORD…'
   ```

5. Make the script executable and run **once**:

   ```bash
   cd ~/nexus-broker
   chmod +x scripts/init-dynsec.sh
   ./scripts/init-dynsec.sh
   ```

   Behaviour:

   - Preflight: Docker, compose file, TLS certs, plugin path, distinct passwords, DynSec JSON not a directory
   - If `dynamic-security.json` already exists and is non-empty → **skip** `dynsec init` (no overwrite)
   - Permissions: owner `1883:1883`, mode **0640** (not 666)
   - `docker compose up -d` (preserves published **8883** only)
   - Ensures bridge role/ACLs/client with **existing** bridge password; hard-fails on real errors; soft-skips only “already exists”

6. Re-run is safe: second run skips init, re-ensures bridge (idempotent).
7. On Vercel / server `.env` add (leave bridge password unchanged):

   ```text
   MQTT_DYNSEC_ADMIN_USERNAME=nexus_dynsec_admin
   MQTT_DYNSEC_ADMIN_PASSWORD=…same as step 4…
   MQTT_BOARD_CREDENTIALS_KEY=…32+ byte secret…
   ```

8. Smoke-check bridge (not ESP): `GET /api/mqtt-bridge` → configured; flush one pending command.
9. Only after a real ESP connects, treat hardware verification as done.

## Rollback

1. Restore previous `mosquitto.conf` with `password_file` + `acl.conf`.
2. Remount `passwd` (from backup) in compose.
3. `docker compose up -d` once.
4. Leave `dynamic-security.json` in place unused (or move aside). Bridge password unchanged if you did not rotate it.

## Security notes

- DynSec admin: server env only.
- Board passwords: returned once for flash; Firestore hash + optional AES seal.
- Provision marked `provisioned` only after DynSec registration succeeds.
- `dynamic-security.json` must be writable by Mosquitto (uid 1883) so runtime `createClient` persists — hence 0640 + correct owner, never world-writable 666.

## Environment variables (server)

| Variable | Purpose |
|----------|---------|
| `MQTT_BROKER_URL` | Bridge + default DynSec endpoint |
| `MQTT_USERNAME` / `MQTT_PASSWORD` | **`nexus_bridge` only** |
| `MQTT_DYNSEC_ADMIN_USERNAME` / `MQTT_DYNSEC_ADMIN_PASSWORD` | DynSec control (privileged) |
| `MQTT_DYNSEC_BROKER_URL` | Optional override (e.g. SSH tunnel to localhost:1883) |
| `MQTT_BOARD_CREDENTIALS_KEY` | Optional AES seal for board passwords in Firestore |

## Tests (no live broker required)

```bash
npm test
```

Includes:

- DynSec API command builders (`server/lib/mosquittoDynsec.test.js`)
- Official CLI argv + ACL priority + init idempotency + failure classification (`broker/vps/scripts/dynsecCliSpec.test.js`)

**Live broker / ESP tests were not run as part of this change.**
