#!/usr/bin/env bash
# The two things only the owner knows, typed once in Cloud Shell and kept in Secret Manager, never shown again:
# the password of the private test address, and the email company (Amazon SES or any other that takes SMTP).
#
#   bash infra/gcloud/settings.sh staging     (or: live)
#
# Leave an answer empty to keep what is there. The email company can also be changed later in the Console, Partners.
set -euo pipefail
env="${1:?staging or live}"
here="$(cd "$(dirname "$0")/../.." && pwd)"
project=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['projects'][sys.argv[2]])" "$here/registers/hosting.v1.json" "$env")
[ "$env" = live ] && { project="${GCP_PROJECT:-$project}"; vaultEnv=live; } || { project="${GCP_STAGING_PROJECT:-$project}"; vaultEnv=test; }
keep() { # name value
  [ -n "$2" ] || return 0
  local id="yuhshi__${1//\//__}"
  gcloud secrets describe "$id" --project "$project" >/dev/null 2>&1 || gcloud secrets create "$id" --project "$project" --replication-policy=automatic --labels=owner=yuhshi >/dev/null
  printf '%s' "$2" | gcloud secrets versions add "$id" --project "$project" --data-file=- >/dev/null
}
if [ "$env" = staging ]; then
  read -rsp "Password for the private test address (at least 10 characters): " a; echo
  [ -z "$a" ] || [ ${#a} -ge 10 ] || { echo "That is shorter than 10 characters. Nothing was changed."; exit 1; }
  keep "private/$vaultEnv/password" "$a"
fi
read -rp "Email server (Amazon SES in Ireland: email-smtp.eu-west-1.amazonaws.com): " a; keep "connections/email-company/$vaultEnv/host" "$a"
[ -z "$a" ] || keep "connections/email-company/$vaultEnv/port" 465
read -rp "Email user name: " a; keep "connections/email-company/$vaultEnv/user" "$a"
read -rsp "Email password: " a; echo; keep "connections/email-company/$vaultEnv/password" "$a"
unset a
echo "Kept. The next deploy uses the password of the test address; the email company is used within a minute."
