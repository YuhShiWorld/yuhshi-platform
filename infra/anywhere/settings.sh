#!/usr/bin/env bash
# What only the owner knows, typed once on the server and never shown again: the email company, for sign-in codes. Leave
# an answer empty to keep what is there. It can also be changed later in the Console, Partners.
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
set -a; . /etc/yuhshi/yuhshi.env; set +a
read -rp "Email server (Amazon SES in Ireland: email-smtp.eu-west-1.amazonaws.com): " HOST
read -rp "Email user name: " NAME
read -rsp "Email password: " PASS; echo
export HOST NAME PASS
python3 -c "
import json, os
e = os.environ; at = 'connections/email-company/test/'
print(json.dumps({at + 'host': e['HOST'], at + 'port': '465' if e['HOST'] else '', at + 'user': e['NAME'], at + 'password': e['PASS']}))" |
  YUHSHI_SHA="$(cat /etc/yuhshi/running)" docker compose -f "$here/infra/anywhere/compose.yaml" run --rm -T api node --import tsx src/keep-keys.ts
