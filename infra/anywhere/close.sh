#!/usr/bin/env bash
# Closes YuhShi at both addresses without the API or the database, and opens it again: for when everything behind them is
# off. While the API runs, use the Console instead (Maintenance): it tells people ahead and lets staff look inside.
#   bash /opt/yuhshi/infra/anywhere/close.sh on|off
set -euo pipefail
how="${1:?on or off}"
[[ "$how" =~ ^(on|off)$ ]] || { echo "Use: close.sh on|off"; exit 1; }
here="$(cd "$(dirname "$0")/../.." && pwd)"
keys=/etc/yuhshi
sed -i '/^YUHSHI_MAINTENANCE=/d' "$keys/yuhshi.env"
[ "$how" = off ] || echo 'YUHSHI_MAINTENANCE=1' >> "$keys/yuhshi.env"
set -a; . "$keys/yuhshi.env"; set +a
[ "$how" = on ] || unset YUHSHI_MAINTENANCE
YUHSHI_SHA="$(cat "$keys/running")" docker compose -f "$here/infra/anywhere/compose.yaml" up -d --no-deps app site
echo "YuhShi is $([ "$how" = on ] && echo closed || echo open)."
