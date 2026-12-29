#!/usr/bin/env bash
# Adds YuhShi's eight names in Cloudflare, straight to this server. It asks for a Cloudflare API token that may only edit
# yuhshi.com's DNS ("Edit zone DNS", one zone); the token is used once and never kept. Only these names are touched: the
# email records stay as they are, and a name that already holds something else stops it before anything is changed.
set -euo pipefail
set -a; . /etc/yuhshi/yuhshi.env; set +a
[ -n "${CLOUDFLARE_TOKEN:-}" ] || { read -rsp "Cloudflare API token: " CLOUDFLARE_TOKEN < /dev/tty; echo; }
export CLOUDFLARE_TOKEN IP="${YUHSHI_IP:-$(cat /etc/yuhshi/address)}"
exec python3 "$(dirname "$0")/names.py"
