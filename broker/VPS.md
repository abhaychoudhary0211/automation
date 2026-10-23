# Host your own MQTT broker on a VPS

This is the recommended “own broker” path for Nexus Home on Vercel + ESP32 at home.

## What you need

- A VPS (Ubuntu 22.04/24.04): Hetzner, DigitalOcean, Linode, Oracle free tier, etc.
- A domain name pointed at the VPS (e.g. `mqtt.yourdomain.com`) — needed for free TLS
- SSH access as root or a sudo user

Minimum size: **1 vCPU / 512 MB–1 GB RAM** is enough for home automation.

## 1. Point DNS

Create an **A record**:

```text
mqtt.yourdomain.com  →  YOUR_VPS_PUBLIC_IP
```

Wait until it resolves (`nslookup mqtt.yourdomain.com`).

## 2. Install Docker on the VPS

```bash
ssh you@YOUR_VPS_IP
sudo apt update && sudo apt install -y docker.io docker-compose-v2 certbot
sudo usermod -aG docker $USER
# log out and back in
```

## 3. TLS certificate (Let's Encrypt)

Stop anything on port 80 briefly, then:

```bash
sudo certbot certonly --standalone -d mqtt.yourdomain.com
```

Certs land in:

```text
/etc/letsencrypt/live/mqtt.yourdomain.com/fullchain.pem
/etc/letsencrypt/live/mqtt.yourdomain.com/privkey.pem
```

Renewal: `certbot renew` (timer usually installed automatically). Mosquitto must be able to **read** the certs (see compose below).

## 4. Upload broker config

On your PC (from the project):

```powershell
cd C:\Users\abhay\Documents\Projects\automation\broker
scp -r vps you@YOUR_VPS_IP:~/nexus-broker
```

Or create the files on the VPS under `~/nexus-broker` using the contents of `broker/vps/`.

On the VPS:

```bash
cd ~/nexus-broker
# Create MQTT user (change password!)
docker run --rm -v "$PWD":/mosquitto/config eclipse-mosquitto:2 \
  mosquitto_passwd -c -b /mosquitto/config/passwd nexus 'CHANGE_ME_STRONG_PASSWORD'

# Edit docker-compose.yml: set your domain in the cert paths if needed
docker compose up -d
docker compose logs -f
```

## 5. Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 8883/tcp
sudo ufw enable
sudo ufw status
```

(Do **not** open 1883 to the public internet if you only use TLS on 8883.)

## 6. Connect Nexus (Vercel)

Vercel → Environment Variables:

```text
MQTT_BROKER_URL=mqtts://mqtt.yourdomain.com:8883
MQTT_USERNAME=nexus
MQTT_PASSWORD=CHANGE_ME_STRONG_PASSWORD
MQTT_BRIDGE_TOKEN=long-random-secret
```

Redeploy the site.

Check:

```text
https://automation-nexus.vercel.app/api/mqtt-bridge
→ configured: true
```

Test flush:

```powershell
curl -X POST https://automation-nexus.vercel.app/api/mqtt-bridge `
  -H "Authorization: Bearer YOUR_MQTT_BRIDGE_TOKEN"
```

## 7. ESP32

In `firmware/esp32_nexus_device.ino`:

- `MQTT_HOST` = `mqtt.yourdomain.com`
- `MQTT_PORT` = `8883`
- Same username/password
- Topic from Settings (without `/set`)

For TLS on ESP32, start with `wifiClient.setInsecure()` (lab), then later embed the Let's Encrypt root/intermediate for production.

## Verify checklist

- [ ] `mosquitto` container healthy on VPS  
- [ ] Port 8883 open  
- [ ] Vercel `MQTT_*` set + redeployed  
- [ ] Toggle device → bridge POST → command `sent`  
- [ ] ESP32 receives `/set` and relay moves  

## Cost (typical)

| Provider | Ballpark |
|----------|----------|
| Hetzner CX22 / similar | ~€4–6 / month |
| DigitalOcean droplet | ~$4–6 / month |
| Oracle Cloud free tier | $0 (limits / availability vary) |

## Security tips

- Strong MQTT password; different from SSH  
- Only 8883 public; SSH key login only  
- Keep `MQTT_BRIDGE_TOKEN` secret  
- Prefer Mosquitto ACLs later so devices only see their topic prefix  
