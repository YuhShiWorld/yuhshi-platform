#!/usr/bin/env bash
# YuhShi's room server (registers/hosting.v1.json "rooms"; G-YuhGo, event rooms, YuhSpace rooms, YuhPub): LiveKit
# (Apache-2.0) behind Caddy (Apache-2.0), which gets and renews the certificate for wss:// by itself once the DNS record
# points here. Runs at every boot of the machine; the keys are read from Secret Manager each time, never written into
# the machine's settings. LiveKit's own TURN stays off: YuhShi's relay (coturn) is separate.
set -euo pipefail
# Any provider (owner, 2026-12-18): on any Debian 12 server, put YUHSHI_HOST, ROOMS_KEY and ROOMS_SECRET in
# /etc/yuhshi/server.env (readable by root only) and run this script as root. On Google Cloud they come from the
# machine's settings and Secret Manager instead.
if [ -f /etc/yuhshi/server.env ]; then
  . /etc/yuhshi/server.env
  host="$YUHSHI_HOST"
  secret() { case "$1" in key) echo "$ROOMS_KEY" ;; secret) echo "$ROOMS_SECRET" ;; esac; }
else
  md() { curl -fsS -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"; }
  host=$(md yuhshi-host); prefix=$(md yuhshi-secret-prefix); project=$(md yuhshi-project)
  secret() { gcloud secrets versions access latest --project "$project" --secret "$prefix$1"; }
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq caddy curl ca-certificates >/dev/null
# The newest LiveKit release (rule 15: always current), checked against its published checksums.
arch=amd64
tag=$(curl -fsS https://api.github.com/repos/livekit/livekit/releases/latest | python3 -c "import json,sys; print(json.load(sys.stdin)['tag_name'])")
ver=${tag#v}
cd /tmp
curl -fsSLO "https://github.com/livekit/livekit/releases/download/$tag/livekit_${ver}_linux_${arch}.tar.gz"
curl -fsSLO "https://github.com/livekit/livekit/releases/download/$tag/checksums.txt"
grep " livekit_${ver}_linux_${arch}.tar.gz\$" checksums.txt | sha256sum -c -
tar -xzf "livekit_${ver}_linux_${arch}.tar.gz" livekit-server && install -m 0755 livekit-server /usr/local/bin/livekit-server

id -u livekit >/dev/null 2>&1 || useradd --system --no-create-home livekit
install -d -m 0750 -o livekit /etc/livekit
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
