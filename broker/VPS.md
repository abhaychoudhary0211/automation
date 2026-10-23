# Host Mosquitto on Ubuntu 24.04 LTS

Target: **Ubuntu 24.04** VPS → TLS MQTT on port **8883** → Nexus on Vercel + ESP32.

## What you need

- Ubuntu 24.04 LTS VPS (1 vCPU / 1 GB is fine)
- Domain A-record: `mqtt.yourdomain.com` → VPS public IP
- SSH as a sudo user (or root)

## 0. DNS first

```text
mqtt.yourdomain.com  →  YOUR_VPS_PUBLIC_IP
```

Check from your PC:

```powershell
nslookup mqtt.yourdomain.com
```

## 1. SSH in and prepare the box

```bash
ssh you@YOUR_VPS_IP

sudo apt update && sudo apt upgrade -y
sudo apt install -y docker.io docker-compose-v2 certbot ufw curl
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
```

Log out and SSH back in so the `docker` group applies:

```bash
exit
ssh you@YOUR_VPS_IP
docker --version
docker compose version
```

## 2. Firewall (keep SSH, open MQTT TLS only)

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp      # only for certbot; can remove after first cert
sudo ufw allow 8883/tcp
sudo ufw --force enable
sudo ufw status
```

## 3. TLS with Let's Encrypt

Replace the domain. Nothing else should be bound to port 80.

```bash
export MQTT_DOMAIN=mqtt.yourdomain.com   # ← change me

sudo certbot certonly --standalone -d "$MQTT_DOMAIN" --agree-tos -m you@yourdomain.com --non-interactive
```

Certs:

```text
/etc/letsencrypt/live/$MQTT_DOMAIN/fullchain.pem
/etc/letsencrypt/live/$MQTT_DOMAIN/privkey.pem
```

Ubuntu’s certbot timer renews them; after renew, restart Mosquitto (see §7).

## 4. Broker files on the VPS

From your **Windows PC** (PowerShell), upload the ready config:

```powershell
cd C:\Users\abhay\Documents\Projects\automation\broker
scp -r vps you@YOUR_VPS_IP:~/nexus-broker
```

On the **VPS**:

```bash
cd ~/nexus-broker
export MQTT_DOMAIN=mqtt.yourdomain.com   # ← same as above
export MQTT_PASS='CHANGE_ME_STRONG_PASSWORD'   # ← pick a strong password

# Copy certs where Docker can mount them
mkdir -p certs
sudo cp "/etc/letsencrypt/live/$MQTT_DOMAIN/fullchain.pem" certs/
sudo cp "/etc/letsencrypt/live/$MQTT_DOMAIN/privkey.pem" certs/
sudo chown -R "$USER:$USER" certs
chmod 644 certs/fullchain.pem
chmod 600 certs/privkey.pem

# Create MQTT user "nexus"
docker run --rm -v "$PWD":/mosquitto/config eclipse-mosquitto:2 \
  mosquitto_passwd -c -b /mosquitto/config/passwd nexus "$MQTT_PASS"

docker compose up -d
docker compose ps
docker compose logs --tail=40
```

Expect the container `nexus-mosquitto` to be **Up** and listening on **8883**.

Quick local check on the VPS:

```bash
sudo ss -tlnp | grep 8883
```

## 5. Dynamic Security (automatic board users)

After the one-time TLS broker is up, migrate to DynSec so Zero Code can create board MQTT users without `mosquitto_passwd`. Follow **[docs/MQTT_DYNSEC_MIGRATION.md](../docs/MQTT_DYNSEC_MIGRATION.md)** (`init-dynsec.sh` + one restart). Keep the existing **`nexus_bridge`** password.

## 6. Vercel env (Nexus)

Vercel → Project → Settings → Environment Variables (Production):

```text
MQTT_BROKER_URL=mqtts://mqtt.yourdomain.com:8883
MQTT_USERNAME=nexus_bridge
MQTT_PASSWORD=<existing bridge password — do not rotate unless wrong>
MQTT_BRIDGE_TOKEN=<long random string>
MQTT_DYNSEC_ADMIN_USERNAME=nexus_dynsec_admin
MQTT_DYNSEC_ADMIN_PASSWORD=<unique — NOT the bridge password>
MQTT_BOARD_CREDENTIALS_KEY=<long random secret>
```

Redeploy. Then open:

```text
https://automation-nexus.vercel.app/api/mqtt-bridge
```

You want `"configured": true`.

Flush pending commands:

```powershell
curl -X POST https://automation-nexus.vercel.app/api/mqtt-bridge `
  -H "Authorization: Bearer YOUR_MQTT_BRIDGE_TOKEN"
```

## 7. ESP32

Use Zero Code (dashboard) so the sketch embeds the board MQTT user/password registered via DynSec. SoftAP is Wi‑Fi only.

| Setting | Value |
|---------|--------|
| Host / port | Burned into sketch (`mqtt.yourdomain.com:8883`) |
| user / pass | Per-board (from provision API) — not `nexus_bridge` |
| topics | `boards/{boardId}/{switchId}/…` |

Production TLS: NexusHome `setCACert` (ISRG Root X1). Do not use `setInsecure()`.

## 8. Cert renew → restart Mosquitto

```bash
sudo tee /etc/letsencrypt/renewal-hooks/deploy/restart-mosquitto.sh >/dev/null <<'EOF'
#!/bin/bash
DOMAIN_DIR=$(ls -d /etc/letsencrypt/live/*/ 2>/dev/null | head -1)
BASE=/home/REPLACE_USER/nexus-broker
cp "${DOMAIN_DIR}fullchain.pem" "$BASE/certs/"
cp "${DOMAIN_DIR}privkey.pem" "$BASE/certs/"
chown REPLACE_USER:REPLACE_USER "$BASE/certs/"*.pem
chmod 644 "$BASE/certs/fullchain.pem"
chmod 600 "$BASE/certs/privkey.pem"
cd "$BASE" && docker compose restart
EOF

sudo sed -i "s/REPLACE_USER/$USER/g" /etc/letsencrypt/renewal-hooks/deploy/restart-mosquitto.sh
sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/restart-mosquitto.sh
```

Optional dry-run:

```bash
sudo certbot renew --dry-run
```

## 9. Optional: close HTTP after first cert

```bash
sudo ufw delete allow 80/tcp
sudo ufw status
```

## Checklist

- [ ] DNS resolves to VPS  
- [ ] `docker compose ps` shows mosquitto Up  
- [ ] `8883` open in UFW  
- [ ] Vercel `MQTT_*` set + redeployed  
- [ ] `/api/mqtt-bridge` → configured  
- [ ] Device toggle → command `sent`  
- [ ] ESP32 gets `/set`  

## Security

- Strong MQTT password ≠ SSH password  
- Public: **8883** (+ SSH). Not 1883.  
- Keep `MQTT_BRIDGE_TOKEN` secret  
- DynSec admin ≠ bridge password; never expose `MQTT_DYNSEC_*` to the browser 
