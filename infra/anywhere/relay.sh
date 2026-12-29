#!/bin/sh
# The relay (coturn) with the certificate Caddy keeps. It stops by itself when that certificate is renewed, and Docker
# starts it again with the new one.
set -e
find_cert() { find /caddy/caddy/certificates -name "$RELAY_HOST.crt" 2>/dev/null | head -1; }
until [ -n "$(find_cert)" ]; do sleep 5; done
crt=$(find_cert)
cp "$crt" /tmp/relay.crt; cp "${crt%.crt}.key" /tmp/relay.key; chmod 600 /tmp/relay.key
turnserver -c /etc/turnserver.conf &
pid=$!
while kill -0 "$pid" 2>/dev/null; do
  sleep 60
  cmp -s "$crt" /tmp/relay.crt || { kill "$pid"; exit 0; }
done
