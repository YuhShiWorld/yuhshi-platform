#!/usr/bin/env bash
# YuhShi's relay (registers/hosting.v1.json "relay"; registers/now.v1.json relay): coturn (BSD-3-Clause), so people in
# YuhHop and YuhGo never see each other's internet address. TURN on 3478 and TURN over TLS on 443, with time-limited
# passwords made by the API from the shared secret (use-auth-secret); the certificate comes from Let's Encrypt
# (certbot, Apache-2.0) once the DNS record points here, and is renewed by itself. Runs at every boot.
set -euo pipefail
# Any provider (owner, 2026-12-18): on any Debian 12 server, put YUHSHI_HOST, RELAY_SECRET, PUBLIC_IP and PRIVATE_IP
# (the same as PUBLIC_IP when the server has no separate inner address) in /etc/yuhshi/server.env (root only) and run
# this script as root. On Google Cloud they come from the machine's settings and Secret Manager instead.
if [ -f /etc/yuhshi/server.env ]; then
  . /etc/yuhshi/server.env
  host="$YUHSHI_HOST"; ip="$PUBLIC_IP"; inner="${PRIVATE_IP:-$PUBLIC_IP}"
  relaySecret() { echo "$RELAY_SECRET"; }
else
  md() { curl -fsS -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/$1"; }
  host=$(md instance/attributes/yuhshi-host); prefix=$(md instance/attributes/yuhshi-secret-prefix); project=$(md instance/attributes/yuhshi-project)
  ip=$(md instance/network-interfaces/0/access-configs/0/external-ip)
  inner=$(md instance/network-interfaces/0/ip)
  relaySecret() { gcloud secrets versions access latest --project "$project" --secret "${prefix}secret"; }
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq coturn certbot >/dev/null
# The certificate: tried now and every hour until the DNS record is in place, then renewed by certbot's own timer.
cat > /usr/local/bin/yuhshi-relay-cert <<CERT
#!/usr/bin/env bash
set -e
systemctl stop coturn || true
certbot certonly --standalone --non-interactive --agree-tos --register-unsafely-without-email -d $host \
  --deploy-hook "install -m 0640 -g turnserver /etc/letsencrypt/live/$host/fullchain.pem /etc/turnserver-cert.pem; install -m 0640 -g turnserver /etc/letsencrypt/live/$host/privkey.pem /etc/turnserver-key.pem" || true
systemctl start coturn
CERT
chmod 0755 /usr/local/bin/yuhshi-relay-cert
cat > /etc/systemd/system/yuhshi-relay-cert.service <<'UNIT'
[Service]
Type=oneshot
ExecStart=/usr/local/bin/yuhshi-relay-cert
UNIT
cat > /etc/systemd/system/yuhshi-relay-cert.timer <<'UNIT'
[Timer]
OnBootSec=1min
OnUnitActiveSec=1h
[Install]
WantedBy=timers.target
UNIT

umask 077
cat > /etc/turnserver.conf <<CONF
realm=$host
server-name=$host
use-auth-secret
static-auth-secret=$(relaySecret)
listening-port=3478
tls-listening-port=443
listening-ip=$inner
relay-ip=$inner
external-ip=$ip/$inner
min-port=49152
max-port=65535
cert=/etc/turnserver-cert.pem
pkey=/etc/turnserver-key.pem
no-tlsv1
no-tlsv1_1
fingerprint
no-cli
no-multicast-peers
no-loopback-peers
# Never relay into private or Google's own networks (only between people's phones).
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=::1
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
user-quota=12
total-quota=1200
stale-nonce=600
log-file=syslog
simple-log
CONF
chgrp turnserver /etc/turnserver.conf && chmod 0640 /etc/turnserver.conf
umask 022
# coturn binds 443 as its own user.
mkdir -p /etc/systemd/system/coturn.service.d
printf '[Service]\nAmbientCapabilities=CAP_NET_BIND_SERVICE\n' > /etc/systemd/system/coturn.service.d/yuhshi.conf
sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn 2>/dev/null || true
systemctl daemon-reload
systemctl enable coturn yuhshi-relay-cert.timer
/usr/local/bin/yuhshi-relay-cert
systemctl start yuhshi-relay-cert.timer
