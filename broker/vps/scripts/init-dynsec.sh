#!/usr/bin/env bash
# One-time DynSec bootstrap. Does not rotate the bridge password — pass the EXISTING one.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

ADMIN_USER="${MQTT_DYNSEC_ADMIN_USER:-nexus_dynsec_admin}"
ADMIN_PASS="${MQTT_DYNSEC_ADMIN_PASSWORD:?Set MQTT_DYNSEC_ADMIN_PASSWORD (unique — NOT the bridge password)}"
BRIDGE_USER="${MQTT_BRIDGE_USER:-nexus_bridge}"
BRIDGE_PASS="${MQTT_BRIDGE_PASSWORD:?Set MQTT_BRIDGE_PASSWORD to existing Vercel MQTT_PASSWORD}"

DYNSEC_JSON="$ROOT/dynamic-security.json"

echo "[dynsec] init $DYNSEC_JSON admin=$ADMIN_USER"
docker run --rm -v "$ROOT":/mosquitto/config -u 0 eclipse-mosquitto:2 \
  sh -c "mosquitto_ctrl dynsec init /mosquitto/config/dynamic-security.json '$ADMIN_USER' '$ADMIN_PASS' && chmod 666 /mosquitto/config/dynamic-security.json"

echo "[dynsec] start broker"
docker compose up -d
sleep 4

ctrl() {
  docker run --rm --network container:nexus-mosquitto eclipse-mosquitto:2 \
    mosquitto_ctrl -h 127.0.0.1 -p 1883 -u "$ADMIN_USER" -P "$ADMIN_PASS" dynsec "$@"
}

echo "[dynsec] bridge role + client ($BRIDGE_USER) with existing password"
ctrl createRole role-nexus-bridge || true
for ACLTYPE in publishClientSend publishClientReceive subscribePattern unsubscribePattern; do
  for TOPIC in 'boards/#' 'devices/#'; do
    ctrl addRoleACL role-nexus-bridge "$ACLTYPE" "$TOPIC" allow || true
  done
done
ctrl createClient "$BRIDGE_USER" -p "$BRIDGE_PASS" || true
ctrl setClientPassword "$BRIDGE_USER" "$BRIDGE_PASS" || true
ctrl addClientRole "$BRIDGE_USER" role-nexus-bridge || true
ctrl enableClient "$BRIDGE_USER" || true

echo "[dynsec] OK — add to Vercel/server:"
echo "  MQTT_DYNSEC_ADMIN_USERNAME=$ADMIN_USER"
echo "  MQTT_DYNSEC_ADMIN_PASSWORD=<same as MQTT_DYNSEC_ADMIN_PASSWORD>"
echo "  MQTT_DYNSEC_BROKER_URL=mqtts://mqtt.YOURDOMAIN:8883   # or mqtt://127.0.0.1:1883 via SSH tunnel"
echo "  MQTT_USERNAME=$BRIDGE_USER  (unchanged)"
echo "  MQTT_PASSWORD=<existing bridge password>  (unchanged)"
echo "New boards: registered automatically by POST /api/devices?provisionBoard=1"
