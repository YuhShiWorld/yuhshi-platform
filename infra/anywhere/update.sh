#!/usr/bin/env bash
# Brings this server to the newest version of main whose checks all passed (update.sh), or builds and starts what is here
# (update.sh now, used by setup.sh). If the new version doesn't answer, the one before it is started again.
set -euo pipefail
umask 022
here="$(cd "$(dirname "$0")/../.." && pwd)"
keys=/etc/yuhshi
exec 9> /run/yuhshi-update.lock; flock -n 9 || exit 0
cd "$here"
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$here"
before=$(cat "$keys/running" 2>/dev/null || true)
if [ "${1:-}" != now ]; then
  want=$(curl -fsS "https://api.github.com/repos/YuhShiWorld/yuhshi-platform/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1" | python3 -c "import json,sys; r=json.load(sys.stdin)['workflow_runs']; print(r[0]['head_sha'] if r else '')")
  [ -n "$want" ] && [ "$want" != "$before" ] && [ "$want" != "$(cat "$keys/failed" 2>/dev/null || true)" ] || exit 0
  git fetch -q origin main && git checkout -q --detach "$want"
fi
sha=$(git rev-parse HEAD)
set -a; . "$keys/yuhshi.env"; set +a
SETTINGS=$(find "$keys" -type f ! -name running ! -name failed ! -name address -print0 | sort -z | xargs -0 cat | sha256sum | cut -c1-16); export SETTINGS
compose() { YUHSHI_SHA="$1" docker compose -f "$here/infra/anywhere/compose.yaml" "${@:2}"; }
docker image inspect "yuhshi-api:$sha" >/dev/null 2>&1 || { scripts/fetch-ffmpeg.sh "$here/.ffmpeg" >/dev/null; docker build -q -f apps/api/Dockerfile -t "yuhshi-api:$sha" . >/dev/null; }
docker image inspect "yuhshi-web:$sha" >/dev/null 2>&1 || docker build -q -f apps/edge/Dockerfile -t "yuhshi-web:$sha" . >/dev/null
compose "$sha" build -q scan
compose "$sha" pull -q --ignore-buildable --policy always database storage caddy redis rooms recorder relay || true
[ "$S3_ENDPOINT" != http://storage:8333 ] || {
  compose "$sha" up -d storage
  for i in $(seq 1 60); do echo "s3.bucket.create -name $S3_BUCKET" | compose "$sha" exec -T storage weed shell -master=storage:9333 >/dev/null 2>&1 || true
    echo s3.bucket.list | compose "$sha" exec -T storage weed shell -master=storage:9333 2>/dev/null | grep -q "$S3_BUCKET" && break; [ "$i" -lt 60 ] || { echo "The storage did not start"; exit 1; }; sleep 2; done
}
# What the API must know of the others, sealed in the database; given on standard input, so no other program sees it.
python3 - <<'PY' | compose "$sha" run --rm -T api node --import tsx src/keep-keys.ts
import json, os
e = os.environ; d = e['DOMAIN']
print(json.dumps({
  'rooms/test/key': e['ROOMS_KEY'], 'rooms/test/secret': e['ROOMS_SECRET'], 'rooms/test/api': f'https://rooms.{d}', 'rooms/test/url': f'wss://rooms.{d}',
  'relay/test/secret': e['RELAY_SECRET'], 'relay/test/urls': f'turns:relay.{d}:5349?transport=tcp,turn:relay.{d}:3478?transport=udp',
  'scan/test/url': 'http://scan:8080', 'scan/test/secret': e['SCAN_SECRET']}))
PY
compose "$sha" up -d --remove-orphans
# 503 is YuhShi closed for maintenance: it runs, so an update then is not taken back.
answers() {
  for i in $(seq 1 90); do
    case "$(curl -s -o /dev/null -w '%{http_code}' 127.0.0.1:8080/v1/me)" in 401|503) ;; *) sleep 2; continue;; esac
    curl -fsS -o /dev/null 127.0.0.1:8081/health && curl -fsS -o /dev/null 127.0.0.1:8082/health && return 0
    sleep 2
  done
  return 1
}
if answers; then
  echo "$sha" > "$keys/running"; rm -f "$keys/failed"
  for i in api web; do docker images "yuhshi-$i" --format '{{.Tag}}' | grep -vxF -e "$sha" -e "${before:-none}" | sed "s/^/yuhshi-$i:/" | xargs -r docker rmi >/dev/null 2>&1 || true; done
  docker image prune -f >/dev/null; docker builder prune -f --filter until=168h >/dev/null
  echo "YuhShi ${sha:0:8} is running."
else
  echo "$sha" > "$keys/failed"
  compose "$sha" logs --tail 40 api app site
  if [ -n "$before" ] && [ "$before" != "$sha" ]; then compose "$before" up -d; echo "YuhShi ${sha:0:8} did not answer; ${before:0:8} is running again."; fi
  exit 1
fi
