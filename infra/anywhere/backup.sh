#!/usr/bin/env bash
# Tonight's copy of the database, seven kept, on this server. A server that is lost takes them with it: switch on the
# hosting company's own daily copies of the whole server too.
set -euo pipefail
umask 077
to=/var/backups/yuhshi; mkdir -p "$to"
file="$to/$(date -u +%Y-%m-%d).dump"
docker exec "$(docker ps -q --filter label=com.docker.compose.project=yuhshi --filter label=com.docker.compose.service=database)" pg_dump -U yuhshi -Fc yuhshi > "$file.part"
mv "$file.part" "$file"
ls -1t "$to"/*.dump | tail -n +8 | xargs -r rm --
echo "Kept $file"
