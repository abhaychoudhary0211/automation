#!/usr/bin/env bash
# Safe DynSec bootstrap / re-run for Nexus Home Mosquitto (eclipse-mosquitto:2).
#
# - Does NOT overwrite an existing dynamic-security.json
# - Does NOT invent a new nexus_bridge password — uses MQTT_BRIDGE_PASSWORD as-is
# - Does NOT rotate admin if JSON already exists (supply the existing admin password)
# - createClient order: <username> -p <password> (dynsec_client__create / official examples)
# - Secrets: written to chmod-600 temp files and mounted — not passed on docker/host argv; logs redact passwords
#
# Review docs/MQTT_DYNSEC_MIGRATION.md before running on production.
# Do not claim a live broker verification unless you actually ran this against a broker.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

IMAGE="${MOSQUITTO_IMAGE:-eclipse-mosquitto:2}"
CONTAINER_NAME="${MOSQUITTO_CONTAINER:-nexus-mosquitto}"
ADMIN_USER="${MQTT_DYNSEC_ADMIN_USER:-${MQTT_DYNSEC_ADMIN_USERNAME:-nexus_dynsec_admin}}"
ADMIN_PASS="${MQTT_DYNSEC_ADMIN_PASSWORD:?Set MQTT_DYNSEC_ADMIN_PASSWORD (unique — NOT the bridge password)}"
BRIDGE_USER="${MQTT_BRIDGE_USER:-nexus_bridge}"
BRIDGE_PASS="${MQTT_BRIDGE_PASSWORD:?Set MQTT_BRIDGE_PASSWORD to the EXISTING Vercel MQTT_PASSWORD}"
BRIDGE_ROLE="role-nexus-bridge"
ACL_PRIORITY="${DYNSEC_ACL_PRIORITY:-1}"
ROLE_PRIORITY="${DYNSEC_ROLE_PRIORITY:-1}"
MOSQUITTO_UID="${MOSQUITTO_UID:-1883}"
MOSQUITTO_GID="${MOSQUITTO_GID:-1883}"
PLUGIN_PATH="/usr/lib/mosquitto_dynamic_security.so"
DYNSEC_DIR="$ROOT/dynsec-data"
DYNSEC_JSON="$DYNSEC_DIR/dynamic-security.json"
LEGACY_DYNSEC_JSON="$ROOT/dynamic-security.json"
PASSWD_FILE="$ROOT/passwd"
COMPOSE_FILE="$ROOT/docker-compose.yml"
CONF_FILE="$ROOT/mosquitto.conf"

SECRET_DIR=""
ADMIN_SECRET_FILE=""
BRIDGE_SECRET_FILE=""

die() { echo "[dynsec] ERROR: $*" >&2; exit 1; }
info() { echo "[dynsec] $*"; }

cleanup_secrets() {
  if [[ -n "$SECRET_DIR" && -d "$SECRET_DIR" ]]; then
    rm -rf "$SECRET_DIR"
  fi
}
trap cleanup_secrets EXIT

write_secret_file() {
  local dest="$1"
  local value="$2"
  # No trailing newline in the secret file (exact password bytes)
  printf '%s' "$value" >"$dest"
  chown "${MOSQUITTO_UID}:${MOSQUITTO_GID}" "$dest"
  chmod 400 "$dest"
}

setup_secret_files() {
  SECRET_DIR="$(mktemp -d "${TMPDIR:-/tmp}/nexus-dynsec.XXXXXX")"
  chmod 700 "$SECRET_DIR"
  ADMIN_SECRET_FILE="$SECRET_DIR/admin_pass"
  BRIDGE_SECRET_FILE="$SECRET_DIR/bridge_pass"
  write_secret_file "$ADMIN_SECRET_FILE" "$ADMIN_PASS"
  write_secret_file "$BRIDGE_SECRET_FILE" "$BRIDGE_PASS"
  # Drop in-shell copies where practical (still in this process environ from export — unset locals)
  unset ADMIN_PASS BRIDGE_PASS || true
}

# Run mosquitto_ctrl as DynSec admin. Admin password comes from mounted secret file (not docker argv).
ctrl() {
  [[ -n "$ADMIN_SECRET_FILE" && -f "$ADMIN_SECRET_FILE" ]] || die "admin secret file missing"
  docker run --rm \
    --network "container:${CONTAINER_NAME}" \
    -v "$ADMIN_SECRET_FILE:/run/nexus/admin_pass:ro" \
    -e "NEXUS_ADMIN_USER=$ADMIN_USER" \
    "$IMAGE" \
    sh -c 'PASS=$(cat /run/nexus/admin_pass); exec mosquitto_ctrl -h 127.0.0.1 -p 1883 -u "$NEXUS_ADMIN_USER" -P "$PASS" dynsec "$@"' \
    -- "$@"
}

# Idempotent ensure: soft-skip only "already exists"; never log raw argv that may include -p secrets.
ensure_ctrl() {
  local label="$1"
  shift
  local out rc
  set +e
  out="$(ctrl "$@" 2>&1)"
  rc=$?
  set -e
  if [[ "$rc" -eq 0 ]]; then
    info "ok: $label"
    return 0
  fi
  if echo "$out" | grep -qiE 'already exists|already present|acl already exists'; then
    info "exists (skip): $label"
    return 0
  fi
  # Strip anything that looks like our passwords from error text (best-effort)
  echo "$out" | sed -e 's/-p [^ ]*/-p ***/g' >&2
  die "required operation failed: $label (exit $rc)"
}

preflight() {
  info "preflight checks…"

  command -v docker >/dev/null 2>&1 || die "docker not found"
  docker compose version >/dev/null 2>&1 || die "docker compose not available"
  mkdir -p "$DYNSEC_DIR"
  chown "${MOSQUITTO_UID}:${MOSQUITTO_GID}" "$DYNSEC_DIR"
  chmod 750 "$DYNSEC_DIR"

  [[ -f "$COMPOSE_FILE" ]] || die "missing $COMPOSE_FILE"
  [[ -f "$CONF_FILE" ]] || die "missing $CONF_FILE"
  grep -q 'mosquitto_dynamic_security' "$CONF_FILE" \
    || die "$CONF_FILE does not load Dynamic Security plugin"
  grep -q 'listener 8883' "$CONF_FILE" || die "$CONF_FILE missing TLS listener 8883"
  grep -q 'listener 1883 127.0.0.1' "$CONF_FILE" \
    || die "$CONF_FILE must keep localhost-only 1883 for DynSec admin (not published)"

  [[ -f "$ROOT/certs/fullchain.pem" ]] || die "missing certs/fullchain.pem"
  [[ -f "$ROOT/certs/privkey.pem" ]] || die "missing certs/privkey.pem"

  [[ -n "${MQTT_DYNSEC_ADMIN_PASSWORD:-}" && -n "${MQTT_BRIDGE_PASSWORD:-}" ]] \
    || die "empty admin or bridge password"
  [[ "${MQTT_DYNSEC_ADMIN_PASSWORD}" != "${MQTT_BRIDGE_PASSWORD}" ]] \
    || die "MQTT_DYNSEC_ADMIN_PASSWORD must not equal MQTT_BRIDGE_PASSWORD"

  info "checking plugin in image $IMAGE"
  docker run --rm "$IMAGE" ls -la "$PLUGIN_PATH" >/dev/null \
    || die "plugin not found at $PLUGIN_PATH in $IMAGE — update mosquitto.conf plugin path"

  if grep -qE '^\s*password_file\s+' "$CONF_FILE"; then
    info "NOTE: password_file still enabled in mosquitto.conf (legacy auth may remain)."
  else
    info "mosquitto.conf is DynSec-only (no password_file)."
  fi

  if [[ -f "$PASSWD_FILE" ]]; then
    info "WARNING: static passwd present at $PASSWD_FILE"
    info "  After DynSec-only cutover, those clients will NOT authenticate unless migrated."
    info "  See docs/MQTT_DYNSEC_MIGRATION.md § Legacy static passwd clients"
  fi

  if [[ -e "$DYNSEC_JSON" && ! -f "$DYNSEC_JSON" ]]; then
    die "$DYNSEC_JSON exists but is not a regular file (Docker often creates a directory if the mount target was missing). Remove it and re-run."
  fi

  info "preflight OK"
}

create_dynsec_json_if_needed() {
  # Preserve existing state when moving from a file mount to a writable directory mount.
  if [[ ! -s "$DYNSEC_JSON" && -f "$LEGACY_DYNSEC_JSON" && -s "$LEGACY_DYNSEC_JSON" ]]; then
    info "migrating existing DynSec config from $LEGACY_DYNSEC_JSON to $DYNSEC_JSON"
    cp "$LEGACY_DYNSEC_JSON" "$DYNSEC_JSON" || die "failed to migrate existing DynSec config"
  fi

  if [[ -f "$DYNSEC_JSON" && -s "$DYNSEC_JSON" ]]; then
    info "preserving existing $DYNSEC_JSON (will NOT run dynsec init / will NOT recreate admin)"
    return 0
  fi

  if [[ -f "$DYNSEC_JSON" && ! -s "$DYNSEC_JSON" ]]; then
    info "removing empty $DYNSEC_JSON before init"
    rm -f "$DYNSEC_JSON"
  fi

  info "creating new DynSec config (one-time init) admin=$ADMIN_USER"
  # Admin password from mounted secret — not on docker argv / not in logs
  docker run --rm -u 0 \
    -v "$DYNSEC_DIR:/mosquitto/dynsec" \
    -v "$ADMIN_SECRET_FILE:/run/nexus/admin_pass:ro" \
    -e "NEXUS_ADMIN_USER=$ADMIN_USER" \
    "$IMAGE" \
    sh -c 'PASS=$(cat /run/nexus/admin_pass); exec mosquitto_ctrl dynsec init /mosquitto/dynsec/dynamic-security.json "$NEXUS_ADMIN_USER" "$PASS"' \
    || die "mosquitto_ctrl dynsec init failed"

  [[ -f "$DYNSEC_JSON" && -s "$DYNSEC_JSON" ]] || die "init did not create $DYNSEC_JSON"
}

secure_dynsec_permissions() {
  chown "${MOSQUITTO_UID}:${MOSQUITTO_GID}" "$DYNSEC_DIR"
  chmod 750 "$DYNSEC_DIR"
  chown "${MOSQUITTO_UID}:${MOSQUITTO_GID}" "$DYNSEC_JSON"
  chmod 640 "$DYNSEC_JSON"
  info "host directory mode: $(stat -c '%a %u:%g' "$DYNSEC_DIR" 2>/dev/null || echo unknown)"
  info "host file mode: $(stat -c '%a %u:%g' "$DYNSEC_JSON" 2>/dev/null || echo unknown)"
}

start_or_restart_broker() {
  info "bringing up broker via docker compose (TLS 8883 preserved; 1883 not published)"
  docker compose -f "$COMPOSE_FILE" up -d
  info "waiting for Mosquitto…"
  local i
  for i in $(seq 1 30); do
    if docker exec "$CONTAINER_NAME" true >/dev/null 2>&1; then
      if ctrl listClients 1 >/dev/null 2>&1; then
        info "broker accepting DynSec admin on 127.0.0.1:1883"
        return 0
      fi
    fi
    sleep 1
  done
  die "broker did not accept DynSec admin within 30s — check: docker compose logs"
}

ensure_bridge() {
  info "ensuring bridge role + client ($BRIDGE_USER) with EXISTING password (not rotated to a new secret)"

  ensure_ctrl "createRole $BRIDGE_ROLE" createRole "$BRIDGE_ROLE"

  local acltype topic
  for acltype in publishClientSend publishClientReceive subscribePattern unsubscribePattern; do
    for topic in 'boards/#' 'devices/#'; do
      ensure_ctrl "addRoleACL $BRIDGE_ROLE $acltype $topic allow $ACL_PRIORITY" \
        addRoleACL "$BRIDGE_ROLE" "$acltype" "$topic" allow "$ACL_PRIORITY"
    done
  done

  # createClient <username> -p <password> — password only from file inside container
  local out rc
  set +e
  out="$(
    docker run --rm \
      --network "container:${CONTAINER_NAME}" \
      -v "$ADMIN_SECRET_FILE:/run/nexus/admin_pass:ro" \
      -v "$BRIDGE_SECRET_FILE:/run/nexus/bridge_pass:ro" \
      -e "NEXUS_ADMIN_USER=$ADMIN_USER" \
      -e "NEXUS_BRIDGE_USER=$BRIDGE_USER" \
      "$IMAGE" \
      sh -c '
        ADMIN_PASS=$(cat /run/nexus/admin_pass)
        CLIENT_PASS=$(cat /run/nexus/bridge_pass)
        mosquitto_ctrl -h 127.0.0.1 -p 1883 -u "$NEXUS_ADMIN_USER" -P "$ADMIN_PASS" \
          dynsec createClient "$NEXUS_BRIDGE_USER" -p "$CLIENT_PASS"
      '
  2>&1)"
  rc=$?
  set -e
  if [[ "$rc" -eq 0 ]]; then
    info "ok: createClient $BRIDGE_USER -p ***"
  elif echo "$out" | grep -qiE 'already exists|already present'; then
    info "exists (skip): createClient $BRIDGE_USER -p ***"
  else
    echo "$out" | sed -e 's/-p [^ ]*/-p ***/g' >&2
    die "required operation failed: createClient (exit $rc)"
  fi

  set +e
  out="$(
    docker run --rm \
      --network "container:${CONTAINER_NAME}" \
      -v "$ADMIN_SECRET_FILE:/run/nexus/admin_pass:ro" \
      -v "$BRIDGE_SECRET_FILE:/run/nexus/bridge_pass:ro" \
      -e "NEXUS_ADMIN_USER=$ADMIN_USER" \
      -e "NEXUS_BRIDGE_USER=$BRIDGE_USER" \
      "$IMAGE" \
      sh -c '
        ADMIN_PASS=$(cat /run/nexus/admin_pass)
        CLIENT_PASS=$(cat /run/nexus/bridge_pass)
        mosquitto_ctrl -h 127.0.0.1 -p 1883 -u "$NEXUS_ADMIN_USER" -P "$ADMIN_PASS" \
          dynsec setClientPassword "$NEXUS_BRIDGE_USER" "$CLIENT_PASS"
      '
  2>&1)"
  rc=$?
  set -e
  if [[ "$rc" -eq 0 ]]; then
    info "ok: setClientPassword $BRIDGE_USER ***"
  elif echo "$out" | grep -qiE 'already exists|already present'; then
    info "exists (skip): setClientPassword $BRIDGE_USER ***"
  else
    echo "$out" | sed -e 's/-p [^ ]*/-p ***/g' >&2
    die "required operation failed: setClientPassword (exit $rc)"
  fi

  ensure_ctrl "addClientRole $BRIDGE_USER $BRIDGE_ROLE $ROLE_PRIORITY" \
    addClientRole "$BRIDGE_USER" "$BRIDGE_ROLE" "$ROLE_PRIORITY"
  ensure_ctrl "enableClient $BRIDGE_USER" enableClient "$BRIDGE_USER"

  ctrl getClient "$BRIDGE_USER" >/dev/null \
    || die "getClient $BRIDGE_USER failed after ensure"
  info "bridge client verified: $BRIDGE_USER"
}

print_summary() {
  cat <<EOF

[dynsec] SUCCESS — review before changing Vercel:

  MQTT_DYNSEC_ADMIN_USERNAME=$ADMIN_USER
  MQTT_DYNSEC_ADMIN_PASSWORD=<same as used for this run — not printed>
  MQTT_DYNSEC_BROKER_URL=mqtts://mqtt.YOURDOMAIN:8883
  MQTT_USERNAME=$BRIDGE_USER
  MQTT_PASSWORD=<EXISTING bridge password — unchanged, not printed>

  DynSec JSON: $DYNSEC_JSON (mode 0640, uid $MOSQUITTO_UID)
  New boards: POST /api/devices?provisionBoard=1 (no mosquitto_passwd)

  Legacy static passwd: $( [[ -f "$PASSWD_FILE" ]] && echo "PRESENT — migrate before removing backup; see docs/MQTT_DYNSEC_MIGRATION.md" || echo "none" )

EOF
}

main() {
  preflight
  setup_secret_files
  create_dynsec_json_if_needed
  secure_dynsec_permissions
  start_or_restart_broker
  ensure_bridge
  print_summary
}

main "$@"
