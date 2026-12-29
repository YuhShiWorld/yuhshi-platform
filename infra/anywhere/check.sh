#!/usr/bin/env bash
# Uses every part of this server once, from outside where people come from outside, and says what doesn't work.
set -uo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
set -a; . /etc/yuhshi/yuhshi.env; set +a
ip="${YUHSHI_IP:-127.0.0.1}"; bad=0
export YUHSHI_SHA; YUHSHI_SHA=$(cat /etc/yuhshi/running)
compose() { docker compose -f "$here/infra/anywhere/compose.yaml" "$@"; }
# Up to five minutes for each: certificates and virus signatures arrive in the first ones.
try() { # what, command
  for i in $(seq 1 60); do if out=$("${@:2}" 2>&1); then echo "OK    $1"; return; fi; sleep 5; done
  echo "NOT   $1: $(echo "$out" | tail -5)"; bad=1
}
code() { [ "$(curl -sk -m 20 --resolve "$1:443:$ip" -o /dev/null -w '%{http_code}' "https://$1$2")" = "$3" ]; }
inapi() { compose exec -T api timeout 90 node --import tsx --input-type=module -e "$1"; }
try "The app asks for the password" code "app.$DOMAIN" /home 401
try "The public site asks for the password" code "$DOMAIN" /pricing 401
try "The API answers other companies' servers" code "api.$DOMAIN" /health 200
try "The API opens nothing else there" code "api.$DOMAIN" /v1/me 404
try "The room server" code "rooms.$DOMAIN" / 200
try "Storage keeps, reads and removes" inapi "
import { S3FileStore } from './src/s3-files.ts';
const e = process.env, s = new S3FileStore({ endpoint: e.S3_ENDPOINT, region: e.S3_REGION, bucket: e.S3_BUCKET, accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY, fetch: (u, i) => fetch(u, i) });
const b = new Uint8Array(3_000_000).fill(7);
await s.put('check/a b.bin', b, 'application/octet-stream');
if ((await s.size('check/a b.bin')) !== b.length) throw new Error('wrong size');
await s.putStream('check/c.bin', new Blob([b]).stream(), b.length, 'application/octet-stream');
if (!(await s.has('check/c.bin'))) throw new Error('the stream was not kept');
await s.remove('check/a b.bin'); await s.remove('check/c.bin');
if (await s.has('check/c.bin')) throw new Error('not removed');"
# The industry's harmless test file, put together here so that no virus check stops this script itself.
try "The virus check tells a harmful file from a clean one" inapi "
import { postgresDb } from '@yuhshi/db'; import { sealedVault } from './src/sealed-vault.ts';
const db = postgresDb(process.env.DATABASE_URL), v = sealedVault(db, process.env.YUHSHI_VAULT_KEY);
const ask = async (body) => (await (await fetch((await v.get('scan/test/url')) + '/scan', { method: 'POST', headers: { authorization: 'Bearer ' + (await v.get('scan/test/secret')) }, body })).json()).answer;
const harmful = await ask(['X5O!P%@AP[4', String.fromCharCode(92), 'PZX54(P^)7CC)7}', String.fromCharCode(36), 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!', String.fromCharCode(36), 'H+H*'].join('')), clean = await ask('YuhShi');
await db.close(); if (harmful !== 'harmful' || clean !== 'clean') throw new Error(harmful + ' ' + clean);"
# Running, and for a while already: a part that keeps stopping is never up for long.
running() { [ $(( $(date +%s) - $(date -d "$(docker inspect -f '{{if .State.Running}}{{.State.StartedAt}}{{end}}' "$(compose ps -q "$1")")" +%s) )) -ge 40 ] && docker inspect -f '{{.State.Running}}' "$(compose ps -q "$1")" | grep -q true; }
try "The recorder" running recorder
try "The virus signatures renew themselves" compose exec -T scan pgrep freshclam
inner=$(sed -n 's/^listening-ip=//p' /etc/yuhshi/turnserver.conf)
# Another name each time: the relay gives one person 12 places at most, and a try takes a few minutes to let go of its own.
turn() { user="$(( $(date +%s) + 600 )):check$RANDOM"; pass=$(printf '%s' "$user" | openssl dgst -sha1 -hmac "$RELAY_SECRET" -binary | base64)
  r=$(compose exec -T relay timeout 40 turnutils_uclient "$@" -y -n 5 -m 1 -u "$user" -w "$pass" "$inner"); echo "$r"; echo "$r" | grep -q 'tot_recv_msgs=[1-9]'; }
try "The relay" turn -p 3478
try "The relay over TLS" turn -t -S -p 5349
exit $bad
