#!/usr/bin/env bash
# Sets up all of YuhShi's private test address on one rented server: Vultr's (owner, 2026-12-29), or any other company's
# (registers/hosting.v1.json "anywhere"). A new Debian 12 server with 16 GB of memory and 160 GB of disk, as root:
#
#   curl -fsSL https://raw.githubusercontent.com/YuhShiWorld/yuhshi-platform/main/infra/anywhere/setup.sh | bash
#
# Safe to run again: keys are made once and kept, and only what changed is changed. Everything secret is in /etc/yuhshi,
# readable by root only. Real people's YuhShi (live) never runs from this script: it asks for servers of its own.
set -euo pipefail
umask 077
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
[ "$(uname -m)" = x86_64 ] || { echo "Choose a server with an Intel or AMD processor (x86)."; exit 1; }
domain="${YUHSHI_DOMAIN:-staging.yuhshi.com}"
home=/opt/yuhshi
keys=/etc/yuhshi
export DEBIAN_FRONTEND=noninteractive
need=(); for c in git curl python3 openssl; do command -v "$c" >/dev/null || need+=("$c"); done
[ -d /etc/apt/apt.conf.d ] && [ ! -f /etc/apt/apt.conf.d/50unattended-upgrades ] && need+=(unattended-upgrades)
[ ${#need[@]} = 0 ] || { apt-get update -qq; apt-get install -y -qq "${need[@]}" ca-certificates >/dev/null; }
# Docker from Docker's own packages, kept current with the rest of the server.
docker compose version >/dev/null 2>&1 || curl -fsSL https://get.docker.com | sh >/dev/null
# The kernel's room for calls, and swap for the moment a new version is built.
printf 'net.core.rmem_max=5000000\nnet.core.wmem_max=5000000\n' > /etc/sysctl.d/60-yuhshi.conf; sysctl -q --system >/dev/null 2>&1 || true
if [ -z "$(swapon --noheadings)" ]; then fallocate -l 4G /yuhshi.swap && chmod 600 /yuhshi.swap && mkswap /yuhshi.swap >/dev/null && swapon /yuhshi.swap && echo '/yuhshi.swap none swap sw 0 0' >> /etc/fstab; fi
# Not under this script's own closed file rights: YuhShi runs from this copy as an ordinary user.
[ -d "$home/.git" ] || (umask 022; git clone -q "${YUHSHI_REPO:-https://github.com/YuhShiWorld/yuhshi-platform}" "$home")

# Every setting, made once.
mkdir -p "$keys/caddy" "$keys/scan"
touch "$keys/yuhshi.env"
once() { grep -q "^$1=" "$keys/yuhshi.env" || printf '%s=%s\n' "$1" "$2" >> "$keys/yuhshi.env"; }
random() { openssl rand -hex "$1"; }
once DOMAIN "$domain"
once DATABASE_PASSWORD "$(random 24)"
once VAULT_KEY "$(openssl rand -base64 32)"
once PRIVATE_PASSWORD "$(random 6)"
once ROOMS_KEY "API$(random 6)"
once ROOMS_SECRET "$(random 32)"
once RELAY_SECRET "$(random 32)"
once SCAN_SECRET "$(random 32)"
once REDIS_PASSWORD "$(random 24)"
# This server's own disk until Cloudflare R2's details are typed in settings.sh.
once S3_ENDPOINT "http://storage:8333"
once S3_REGION us-east-1
once S3_BUCKET yuhshi-media
once S3_ACCESS_KEY_ID "$(random 10)"
once S3_SECRET_ACCESS_KEY "$(random 32)"
once RECORDER_S3_KEY "$(random 10)"
once RECORDER_S3_SECRET "$(random 32)"
set -a; . "$keys/yuhshi.env"; set +a
# Vultr's servers come with a firewall that lets in nothing but SSH; where one is on, YuhShi's doors are opened in it.
if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
  for port in 80/tcp 443/tcp 3478 5349/tcp 7881/tcp 50000:65535/udp; do ufw allow "$port" >/dev/null; done
fi
ip="${YUHSHI_IP:-$(curl -4 -fsS https://api.ipify.org || hostname -I | cut -d' ' -f1)}"
inner=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
own=yes; [ "$S3_ENDPOINT" = http://storage:8333 ] || own=no

cat > "$keys/s3.json" <<CONF
{"identities":[
 {"name":"yuhshi","credentials":[{"accessKey":"$S3_ACCESS_KEY_ID","secretKey":"$S3_SECRET_ACCESS_KEY"}],"actions":["Admin","Read","Write","List","Tagging"]},
 {"name":"recorder","credentials":[{"accessKey":"$RECORDER_S3_KEY","secretKey":"$RECORDER_S3_SECRET"}],"actions":["Write:$S3_BUCKET"]}
]}
CONF
printf 'bind 127.0.0.1\nport 6379\nrequirepass %s\nsave ""\n' "$REDIS_PASSWORD" > "$keys/redis.conf"
cat > "$keys/livekit.yaml" <<CONF
port: 7880
bind_addresses: ["127.0.0.1"]
rtc:
  tcp_port: 7881
  port_range_start: 50000
  port_range_end: 60000
  node_ip: $ip
  use_external_ip: false
turn:
  enabled: false
keys:
  $ROOMS_KEY: $ROOMS_SECRET
redis:
  address: 127.0.0.1:6379
  password: $REDIS_PASSWORD
webhook:
  api_key: $ROOMS_KEY
  urls:
    - http://127.0.0.1:8080/internal/v1/rooms/notices
room:
  empty_timeout: 300
logging:
  level: info
CONF
# The recorder may only add files. It is on the machine's own network, so it reaches the storage by number.
cat > "$keys/egress.yaml" <<CONF
api_key: $ROOMS_KEY
api_secret: $ROOMS_SECRET
ws_url: ws://127.0.0.1:7880
redis:
  address: 127.0.0.1:6379
  password: $REDIS_PASSWORD
s3:
  access_key: $([ $own = yes ] && echo "$RECORDER_S3_KEY" || echo "$S3_ACCESS_KEY_ID")
  secret: $([ $own = yes ] && echo "$RECORDER_S3_SECRET" || echo "$S3_SECRET_ACCESS_KEY")
  region: $S3_REGION
  endpoint: ${S3_ENDPOINT/storage:/127.0.0.1:}
  bucket: $S3_BUCKET
  force_path_style: true
CONF
# The recorder, the storage and Valkey read theirs as users of their own inside their containers; the folder stays closed to
# everyone but root.
chmod 644 "$keys/egress.yaml" "$keys/s3.json" "$keys/redis.conf"
# The relay: the same refusals as infra/servers/relay-startup.sh, so it never leads into private networks. TLS is on 5349,
# because 443 belongs to the pages on a shared server; its numbers never meet the room server's.
{
  cat <<CONF
realm=relay.$DOMAIN
server-name=relay.$DOMAIN
use-auth-secret
static-auth-secret=$RELAY_SECRET
listening-port=3478
tls-listening-port=5349
listening-ip=$inner
relay-ip=$inner
external-ip=$ip/$inner
min-port=60001
max-port=65535
cert=/tmp/relay.crt
pkey=/tmp/relay.key
no-tlsv1
no-tlsv1_1
fingerprint
no-cli
no-tcp-relay
no-multicast-peers
user-quota=12
total-quota=1200
stale-nonce=600
log-file=stdout
simple-log
CONF
  grep '^denied-peer-ip=' "$home/infra/servers/relay-startup.sh"
} > "$keys/turnserver.conf"
printf '%s' "$SCAN_SECRET" > "$keys/scan/secret"
# GitHub's check has no names on the internet: there Caddy makes its own certificates.
[ -z "${YUHSHI_LOCAL:-}" ] || printf '{\n\tlocal_certs\n\tskip_install_trust\n}\n' > "$keys/caddy/local.caddy"

"$home/infra/anywhere/update.sh" now

# Every ten minutes the newest version whose checks all passed; every night a copy of the database, seven kept.
unit() { # name, when, command
  printf '[Unit]\nDescription=YuhShi %s\n[Service]\nType=oneshot\nExecStart=%s\n' "$1" "$3" > "/etc/systemd/system/yuhshi-$1.service"
  printf '[Timer]\n%s\nPersistent=true\n[Install]\nWantedBy=timers.target\n' "$2" > "/etc/systemd/system/yuhshi-$1.timer"
  chmod 644 "/etc/systemd/system/yuhshi-$1."*
}
unit update 'OnCalendar=*:0/10' "$home/infra/anywhere/update.sh"
unit backup 'OnCalendar=*-*-* 02:00' "$home/infra/anywhere/backup.sh"
systemctl daemon-reload
systemctl enable -q --now yuhshi-backup.timer
[ -n "${YUHSHI_LOCAL:-}" ] || systemctl enable -q --now yuhshi-update.timer

echo
printf '%s\n' "$ip" > "$keys/address"
echo "YuhShi is running. Its names in Cloudflare: bash $home/infra/anywhere/names.sh"
echo "Then open https://app.$DOMAIN. Its password: $PRIVATE_PASSWORD"
echo "Files in Cloudflare R2 and sign-in emails: bash $home/infra/anywhere/settings.sh"
