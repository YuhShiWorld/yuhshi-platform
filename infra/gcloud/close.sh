#!/usr/bin/env bash
# Closes YuhShi at both addresses without the API or the database, and opens it again: for when everything behind them is off.
# While the API runs, use the Console instead (Maintenance): it tells people ahead and lets staff look inside.
#   infra/gcloud/close.sh staging|live on|off
set -euo pipefail
env="${1:?staging or live}"; how="${2:?on or off}"
[[ "$env" =~ ^(staging|live)$ && "$how" =~ ^(on|off)$ ]] || { echo "Use: close.sh staging|live on|off"; exit 1; }
here="$(cd "$(dirname "$0")/../.." && pwd)"
read -r project region < <(python3 -c "import json,sys; h=json.load(open(sys.argv[1])); print(h['projects'][sys.argv[2]], h['firstRegion'])" "$here/registers/hosting.v1.json" "$env")
[ "$env" = live ] && project="${GCP_PROJECT:-$project}" || project="${GCP_STAGING_PROJECT:-$project}"
[ "$how" = on ] && change=(--update-env-vars YUHSHI_MAINTENANCE=1) || change=(--remove-env-vars YUHSHI_MAINTENANCE)
for part in app site; do gcloud run services update "yuhshi-$part" --project "$project" --region "$region" "${change[@]}"; done
echo "YuhShi ($env) is $([ "$how" = on ] && echo closed || echo open)."
