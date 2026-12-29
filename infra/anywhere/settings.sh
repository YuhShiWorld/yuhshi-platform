#!/usr/bin/env bash
# What only the owner knows, typed once on the server and never shown again: Cloudflare R2, for the files, and the email
# company, for sign-in codes. Leave the first answer of a part empty to keep what is there. The email company can also be
# changed in the Console, Partners.
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")/../.." && pwd)"; keys=/etc/yuhshi
set -a; . "$keys/yuhshi.env"; set +a
export YUHSHI_SHA; YUHSHI_SHA=$(cat "$keys/running")
run() { docker compose -f "$here/infra/anywhere/compose.yaml" run --rm -T "$@"; }

echo "Files: Cloudflare R2"
read -rp "Address (https://….r2.cloudflarestorage.com): " address
if [ -n "$address" ]; then
  read -rp "Bucket name: " S3_BUCKET
  read -rp "Access key ID: " S3_ACCESS_KEY_ID
  read -rsp "Secret access key: " S3_SECRET_ACCESS_KEY; echo
  # Cloudflare shows the address with the bucket behind it too; only the first part is wanted.
  S3_ENDPOINT=$(printf '%s' "$address" | sed -E 's#^(https?://[^/]+).*#\1#') S3_REGION=${YUHSHI_S3_REGION:-auto}
  export S3_ENDPOINT S3_REGION S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY
  # Tried before anything changes.
  if ! run -e S3_ENDPOINT -e S3_REGION -e S3_BUCKET -e S3_ACCESS_KEY_ID -e S3_SECRET_ACCESS_KEY api node --import tsx src/check-storage.ts < /dev/null; then
    echo "R2 did not take a file with these details, so nothing was changed. The key needs 'Object Read & Write' on this bucket."; exit 1
  fi
  python3 - "$keys/yuhshi.env" <<'PY'
import os, re, sys
path = sys.argv[1]; names = ('S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY')
for n in names:
    if not re.fullmatch(r'[A-Za-z0-9:/._+=-]+', os.environ[n]): sys.exit(f'{n} has a letter that does not belong there. Nothing was changed.')
kept = [l for l in open(path) if l.split('=')[0] not in names]
with open(path + '.new', 'w') as f: f.writelines(kept + [f'{n}={os.environ[n]}\n' for n in names])
os.replace(path + '.new', path)
PY
  bash "$here/infra/anywhere/setup.sh" > /dev/null < /dev/null
  echo "Files go to R2 from now on. What was put on this server's disk before stays there."
fi

echo "Sign-in emails"
read -rp "Email server (Amazon SES in Ireland: email-smtp.eu-west-1.amazonaws.com): " HOST
if [ -n "$HOST" ]; then
  read -rp "Email user name: " NAME
  read -rsp "Email password: " PASS; echo
  export HOST NAME PASS
  python3 -c "
import json, os
e = os.environ; at = 'connections/email-company/test/'
print(json.dumps({at + 'host': e['HOST'], at + 'port': '465', at + 'user': e['NAME'], at + 'password': e['PASS']}))" | run api node --import tsx src/keep-keys.ts
fi
