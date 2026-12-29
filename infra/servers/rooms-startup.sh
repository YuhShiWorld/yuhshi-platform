#!/usr/bin/env bash
# YuhShi's room server (registers/hosting.v1.json "rooms"; G-YuhGo, YuhEvents, YuhSpace rooms, YuhPub): LiveKit
# (Apache-2.0) behind Caddy (Apache-2.0), which gets and renews the certificate for wss:// by itself once the DNS record
# points here. Runs at every boot of the machine; the keys are read from Secret Manager each time, never written into
# the machine's settings. LiveKit's own TURN stays off: YuhShi's relay (coturn) is separate.
set -euo pipefail
# Any provider (owner, 2026-12-18): on any Debian 12 server, put YUHSHI_HOST, ROOMS_KEY and ROOMS_SECRET in
# /etc/yuhshi/server.env (readable by root only) and run this script as root. On Google Cloud they come from the
# machine's settings and Secret Manager instead.
# YuhPub replays also need where the API is (YUHSHI_API) and S3-compatible storage for the recordings (S3_ENDPOINT,
# S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY), the same storage the API reads.
if [ -f /etc/yuhshi/server.env ]; then
  . /etc/yuhshi/server.env
  host="$YUHSHI_HOST"; api="$YUHSHI_API"
  s3_endpoint="$S3_ENDPOINT"; s3_region="${S3_REGION:-auto}"; s3_bucket="$S3_BUCKET"
  secret() { case "$1" in key) echo "$ROOMS_KEY" ;; secret) echo "$ROOMS_SECRET" ;; s3-key) echo "$S3_ACCESS_KEY_ID" ;; s3-secret) echo "$S3_SECRET_ACCESS_KEY" ;; esac; }
else
  md() { curl -fsS -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"; }
  host=$(md yuhshi-host); prefix=$(md yuhshi-secret-prefix); project=$(md yuhshi-project); api=$(md yuhshi-api)
  # Cloud Storage through its S3-compatible endpoint, with the room server's own storage key (made by deploy.sh).
  s3_endpoint="https://storage.googleapis.com"; s3_region="auto"; s3_bucket=$(md yuhshi-bucket)
  secret() { gcloud secrets versions access latest --project "$project" --secret "$prefix$1"; }
fi

export DEBIAN_FRONTEND=noninteractive
# Redis 7.0 from Debian 12 (BSD-3-Clause) links the room server and its recorder; Docker runs the recorder.
apt-get update -qq && apt-get install -y -qq caddy curl git ca-certificates redis-server docker.io >/dev/null
# The newest LiveKit release (rule 15: always current), checked against its published checksums.
arch=amd64
# From git, not GitHub's API, which refuses a server that shares its address with others (2026-12-29).
tag=$(git ls-remote --tags --refs https://github.com/livekit/livekit.git 'v*' | sed 's|.*refs/tags/||' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | sed -n '$p')
ver=${tag#v}
cd /tmp
curl -fsSLO "https://github.com/livekit/livekit/releases/download/$tag/livekit_${ver}_linux_${arch}.tar.gz"
curl -fsSLO "https://github.com/livekit/livekit/releases/download/$tag/checksums.txt"
grep " livekit_${ver}_linux_${arch}.tar.gz\$" checksums.txt | sha256sum -c -
tar -xzf "livekit_${ver}_linux_${arch}.tar.gz" livekit-server && install -m 0755 livekit-server /usr/local/bin/livekit-server

# Redis on this machine only, with a password made here (it never leaves the machine).
redis_pw_file=/etc/livekit/redis-password
install -d -m 0750 /etc/livekit
[ -s "$redis_pw_file" ] || (umask 077; head -c 32 /dev/urandom | base64 | tr -d '/+=' > "$redis_pw_file")
redis_pw=$(cat "$redis_pw_file")
sed -i 's/^#\? *bind .*/bind 127.0.0.1 -::1/; s/^#\? *requirepass .*//' /etc/redis/redis.conf
echo "requirepass $redis_pw" >> /etc/redis/redis.conf
systemctl restart redis-server

id -u livekit >/dev/null 2>&1 || useradd --system --no-create-home livekit
chown livekit /etc/livekit
umask 077
cat > /etc/livekit/livekit.yaml <<CONF
port: 7880
bind_addresses: ["127.0.0.1"]
rtc:
  tcp_port: 7881
  port_range_start: 50000
  port_range_end: 60000
  use_external_ip: true
turn:
  enabled: false
keys:
  $(secret key): $(secret secret)
redis:
  address: 127.0.0.1:6379
  password: $redis_pw
# Signed notices to the API (YuhPub replays: a finished recording is handed over for the checks).
webhook:
  api_key: $(secret key)
  urls:
    - $api/internal/v1/rooms/notices
room:
  empty_timeout: 300
logging:
  level: info
CONF
chown livekit /etc/livekit/livekit.yaml
umask 022
cat > /etc/systemd/system/livekit.service <<'UNIT'
[Unit]
Description=YuhShi room server (LiveKit)
After=network-online.target
Wants=network-online.target
[Service]
User=livekit
ExecStart=/usr/local/bin/livekit-server --config /etc/livekit/livekit.yaml
Restart=always
RestartSec=3
LimitNOFILE=500000
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/caddy/Caddyfile <<CADDY
$host {
  reverse_proxy 127.0.0.1:7880
}
CADDY
systemctl daemon-reload
systemctl enable --now livekit
systemctl restart livekit caddy

# The recorder (LiveKit Egress, Apache-2.0) for YuhPub replays: the newest image, on this machine's network, writing
# each recording straight to the media storage. Its settings are readable by root only.
umask 077
cat > /etc/livekit/egress.yaml <<CONF
api_key: $(secret key)
api_secret: $(secret secret)
ws_url: ws://127.0.0.1:7880
redis:
  address: 127.0.0.1:6379
  password: $redis_pw
s3:
  access_key: $(secret s3-key)
  secret: $(secret s3-secret)
  region: $s3_region
  endpoint: $s3_endpoint
  bucket: $s3_bucket
  force_path_style: true
CONF
umask 022
docker pull -q livekit/egress:latest
docker rm -f yuhshi-egress >/dev/null 2>&1 || true
docker run -d --name yuhshi-egress --restart=always --network host --cap-add SYS_ADMIN \
  -e EGRESS_CONFIG_FILE=/etc/egress.yaml -v /etc/livekit/egress.yaml:/etc/egress.yaml:ro livekit/egress:latest
