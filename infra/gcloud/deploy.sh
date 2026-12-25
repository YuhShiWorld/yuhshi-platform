#!/usr/bin/env bash
# YuhShi on Google Cloud, step 2 (registers/hosting.v1.json): run by the deploy workflow, signed in through Workload
# Identity Federation. Makes or updates everything in one project; running it again changes only what changed.
#
#   infra/gcloud/deploy.sh staging|live API_IMAGE WEB_IMAGE
#
# The API, the app with the Console and the public site on Cloud Run, PostgreSQL on Cloud SQL, the media bucket, the room server (LiveKit) and the relay (coturn) on
# Compute Engine beside the virus check (ClamAV), their keys in Secret Manager (made here when missing, never printed), and the DNS records.
set -euo pipefail
env="${1:?staging or live}"
image="${2:?the API image}"
web="${3:?the web image}"
here="$(cd "$(dirname "$0")/../.." && pwd)"
reg() { python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(eval(sys.argv[2], {'d': d, 's': {x['id']: x for x in d['services']}}))" "$here/registers/hosting.v1.json" "$1"; }
case "$env" in
  staging) project="${GCP_STAGING_PROJECT:-$(reg "d['projects']['staging']")}"; vaultEnv=test; sub="staging."; nodeEnv=staging ;;
  live) project="${GCP_PROJECT:-$(reg "d['projects']['live']")}"; vaultEnv=live; sub=""; nodeEnv=production ;;
  *) echo "staging or live" >&2; exit 1 ;;
esac
region=$(reg "d['firstRegion']")
gc() { gcloud --project "$project" --quiet "$@"; }
rooms="rooms.${sub}yuhshi.com"
relay="relay.${sub}yuhshi.com"
scan="scan.${sub}yuhshi.com"
bucket="$project-media"

# Secrets: the vault's names (packages/providers secretId: "/" becomes "__"), made once with random values.
sid() { echo "yuhshi__${1//\//__}"; }
secret() { # name value-if-missing
  local id; id=$(sid "$1")
  if ! gc secrets describe "$id" >/dev/null 2>&1; then
    gc secrets create "$id" --replication-policy=automatic --labels=owner=yuhshi >/dev/null
    printf '%s' "$2" | gc secrets versions add "$id" --data-file=- >/dev/null
  fi
}
setsecret() { # name value (always the current value; for addresses, not keys)
  local id; id=$(sid "$1")
  gc secrets describe "$id" >/dev/null 2>&1 || gc secrets create "$id" --replication-policy=automatic --labels=owner=yuhshi >/dev/null
  [ "$(gc secrets versions access latest --secret "$id" 2>/dev/null || true)" = "$2" ] || printf '%s' "$2" | gc secrets versions add "$id" --data-file=- >/dev/null
}
random() { python3 -c "import secrets; print(secrets.token_urlsafe($1))"; }
secret "rooms/$vaultEnv/key" "API$(random 9)"
secret "rooms/$vaultEnv/secret" "$(random 36)"
secret "relay/$vaultEnv/secret" "$(random 36)"
secret "scan/$vaultEnv/secret" "$(random 36)"
# The test address is private: its password is made here, and the owner reads or changes it with settings.sh. Live has none.
[ "$env" = live ] || secret "private/$vaultEnv/password" "$(random 9)"
setsecret "scan/$vaultEnv/url" "https://$scan"
setsecret "rooms/$vaultEnv/api" "https://$rooms"
if [ "$env" = staging ]; then
  setsecret "rooms/$vaultEnv/url" "wss://$rooms"
  setsecret "relay/$vaultEnv/urls" "turns:$relay:443?transport=tcp,turn:$relay:3478?transport=udp"
fi

# Service accounts: the API, the web addresses (which may read only the test address's password), and the three servers (which may only read their own keys).
for a in api web rooms relay scan; do
  gc iam service-accounts describe "$a@$project.iam.gserviceaccount.com" >/dev/null 2>&1 || gc iam service-accounts create "$a" --display-name="YuhShi $a"
done
apiSa="api@$project.iam.gserviceaccount.com"
for role in roles/secretmanager.admin roles/cloudsql.client roles/cloudtranslate.user; do
  gc projects add-iam-policy-binding "$project" --member="serviceAccount:$apiSa" --role="$role" --condition=None >/dev/null
done
for n in key secret; do
  gc secrets add-iam-policy-binding "$(sid "rooms/$vaultEnv/$n")" --member="serviceAccount:rooms@$project.iam.gserviceaccount.com" --role=roles/secretmanager.secretAccessor >/dev/null
done
for a in relay scan; do
  gc secrets add-iam-policy-binding "$(sid "$a/$vaultEnv/secret")" --member="serviceAccount:$a@$project.iam.gserviceaccount.com" --role=roles/secretmanager.secretAccessor >/dev/null
done

# Media: private, one region, Archive after 90 days (registers/video.v1.json storage).
if ! gcloud storage buckets describe "gs://$bucket" --project "$project" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://$bucket" --project "$project" --location="$region" --uniform-bucket-level-access --public-access-prevention
fi
printf '{"rule":[{"action":{"type":"SetStorageClass","storageClass":"ARCHIVE"},"condition":{"age":90}}]}' > /tmp/yuhshi-lifecycle.json
gcloud storage buckets update "gs://$bucket" --project "$project" --lifecycle-file=/tmp/yuhshi-lifecycle.json >/dev/null
gcloud storage buckets add-iam-policy-binding "gs://$bucket" --project "$project" --member="serviceAccount:$apiSa" --role=roles/storage.objectAdmin >/dev/null
# The room server's recorder writes YuhPub replays into the same bucket through Cloud Storage's S3-compatible
# endpoint: it may only add files (never read or delete), with its own storage key made once and kept in Secret Manager.
roomsSa="rooms@$project.iam.gserviceaccount.com"
gcloud storage buckets add-iam-policy-binding "gs://$bucket" --project "$project" --member="serviceAccount:$roomsSa" --role=roles/storage.objectCreator >/dev/null
if ! gc secrets describe "$(sid "rooms/$vaultEnv/s3-key")" >/dev/null 2>&1; then
  hmac=$(gcloud storage hmac create "$roomsSa" --project "$project" --format='value(metadata.accessId,secret)')
  secret "rooms/$vaultEnv/s3-key" "$(echo "$hmac" | cut -f1)"
  secret "rooms/$vaultEnv/s3-secret" "$(echo "$hmac" | cut -f2)"
  unset hmac
fi
for n in s3-key s3-secret; do
  gc secrets add-iam-policy-binding "$(sid "rooms/$vaultEnv/$n")" --member="serviceAccount:$roomsSa" --role=roles/secretmanager.secretAccessor >/dev/null
done

# PostgreSQL: one instance, one database, one user whose password only Secret Manager knows.
sql="yuhshi-$env"
tier=$(reg "s['database']['tier']['$env']")
if ! gc sql instances describe "$sql" >/dev/null 2>&1; then
  extra=(); [ "$env" = live ] && extra=(--enable-point-in-time-recovery --availability-type=REGIONAL)
  gc sql instances create "$sql" --database-version=POSTGRES_17 --tier="$tier" --region="$region" --backup-start-time=02:00 --retained-backups-count=7 "${extra[@]}"
fi
gc sql databases describe yuhshi --instance "$sql" >/dev/null 2>&1 || gc sql databases create yuhshi --instance "$sql"
if ! gc secrets describe "$(sid "database/$vaultEnv/url")" >/dev/null 2>&1; then
  pw=$(random 30)
  gc sql users create yuhshi --instance "$sql" --password="$pw" >/dev/null 2>&1 || gc sql users set-password yuhshi --instance "$sql" --password="$pw" >/dev/null
  secret "database/$vaultEnv/url" "postgres://yuhshi:$pw@localhost/yuhshi?host=/cloudsql/$project:$region:$sql"
  unset pw
fi
gc secrets add-iam-policy-binding "$(sid "database/$vaultEnv/url")" --member="serviceAccount:$apiSa" --role=roles/secretmanager.secretAccessor >/dev/null

# The API. HTTP/2 all the way, because Cloud Run takes at most 32 MiB in one HTTP/1 request; its processor stays awake
# between requests, because the API's own clock (reminders, checks, payments) runs there. One of it at a time on staging.
gc run deploy yuhshi-api --image "$image" --region "$region" --service-account "$apiSa" --allow-unauthenticated --use-http2 --no-cpu-throttling \
  --add-cloudsql-instances "$project:$region:$sql" $([ "$env" = live ] && echo --min-instances=1 || echo --min-instances=0 --max-instances=1) --cpu=2 --memory=8Gi --timeout=3600 \
  --set-env-vars "NODE_ENV=$nodeEnv,YUHSHI_VAULT=google,GOOGLE_CLOUD_PROJECT=$project,YUHSHI_FILES_BUCKET=$bucket,YUHSHI_PARTNER_ENV=$vaultEnv,YUHSHI_H2C=1,SITE_ORIGIN=https://${sub}yuhshi.com" \
  --set-secrets "DATABASE_URL=$(sid "database/$vaultEnv/url"):latest"
apiUrl=$(gc run services describe yuhshi-api --region "$region" --format='value(status.url)')

# The two web addresses, one image started twice: the app with the Console, and the public site.
webSa="web@$project.iam.gserviceaccount.com"
door=(); [ "$env" = live ] || { gc secrets add-iam-policy-binding "$(sid "private/$vaultEnv/password")" --member="serviceAccount:$webSa" --role=roles/secretmanager.secretAccessor >/dev/null; door=(--set-secrets "YUHSHI_PRIVATE_PASSWORD=$(sid "private/$vaultEnv/password"):latest"); }
for part in app site; do
  gc run deploy "yuhshi-$part" --image "$web" --region "$region" --service-account "$webSa" --allow-unauthenticated --use-http2 \
    --min-instances=$([ "$env" = live ] && echo 1 || echo 0) --cpu=1 --memory=1Gi --timeout=3600 \
    --set-env-vars "YUHSHI_SERVE=$part,YUHSHI_API_ORIGIN=$apiUrl,YUHSHI_H2C=1" "${door[@]}"
done

# The room server, the relay and the virus check: a fixed address each, the ports they need, and a start-up script that reads their
# keys from Secret Manager at boot (never stored on the machine's disk image or in its settings).
network_rules() { # name target tcp-ports udp-range
  gc compute firewall-rules describe "$1" >/dev/null 2>&1 || gc compute firewall-rules create "$1" --target-tags="$2" --allow="$3" --source-ranges=0.0.0.0/0
}
roomsPorts=$(reg "'tcp:80,tcp:443,tcp:%d,udp:%d-%d' % (s['rooms']['ports']['rtcTcp'], s['rooms']['ports']['rtcUdpFrom'], s['rooms']['ports']['rtcUdpTo'])")
relayPorts=$(reg "'tcp:80,tcp:443,tcp:%d,udp:%d,udp:%d-%d' % (s['relay']['ports']['turn'], s['relay']['ports']['turn'], s['relay']['ports']['relayUdpFrom'], s['relay']['ports']['relayUdpTo'])")
network_rules yuhshi-rooms yuhshi-rooms "$roomsPorts"
network_rules yuhshi-relay yuhshi-relay "$relayPorts"
network_rules yuhshi-scan yuhshi-scan "tcp:80,tcp:443"
records=()
for kind in rooms relay scan; do
  name="yuhshi-$kind"
  host="$kind.${sub}yuhshi.com"
  machine=$(reg "s['$kind']['machine']")
  gc compute addresses describe "$name" --region "$region" >/dev/null 2>&1 || gc compute addresses create "$name" --region "$region"
  ip=$(gc compute addresses describe "$name" --region "$region" --format='value(address)')
  meta="yuhshi-host=$host,yuhshi-secret-prefix=$(sid "$kind/$vaultEnv/"),yuhshi-project=$project,yuhshi-bucket=$bucket,yuhshi-api=$apiUrl"
  if gc compute instances describe "$name" --zone "$region-b" >/dev/null 2>&1; then
    gc compute instances add-metadata "$name" --zone "$region-b" --metadata="$meta" --metadata-from-file=startup-script="$here/infra/servers/$kind-startup.sh"
  else
    gc compute instances create "$name" --zone "$region-b" --machine-type="$machine" --image-family=debian-12 --image-project=debian-cloud \
      --address="$ip" --tags="$name" --service-account="$kind@$project.iam.gserviceaccount.com" --scopes=cloud-platform \
      --metadata="$meta" --metadata-from-file=startup-script="$here/infra/servers/$kind-startup.sh" --shielded-secure-boot
  fi
  records+=("$host A $ip")
done

# The names of the web addresses. Google first asks who owns yuhshi.com (README.md, step 4); until then this says so and
# the addresses Google gives work for the app itself, only not for sign-in, which belongs to yuhshi.com.
named=yes
for pair in "yuhshi-app app.${sub}yuhshi.com" "yuhshi-site ${sub}yuhshi.com" "yuhshi-site status.${sub}yuhshi.com" "yuhshi-site partners.${sub}yuhshi.com" "yuhshi-api api.${sub}yuhshi.com"; do
  set -- $pair
  gc beta run domain-mappings describe --domain "$2" --region "$region" >/dev/null 2>&1 || gc beta run domain-mappings create --service "$1" --domain "$2" --region "$region" >/dev/null 2>&1 || { named=no; continue; }
  while read -r line; do [ -n "$line" ] && records+=("$2 $line"); done < <(gc beta run domain-mappings describe --domain "$2" --region "$region" --format=json | python3 -c "import json,sys; [print(r['type'], r['rrdata']) for r in json.load(sys.stdin).get('status',{}).get('resourceRecords',[])]")
done
[ "$named" = yes ] || echo "yuhshi.com isn't confirmed as yours at Google yet: infra/gcloud/README.md, step 4, then deploy again."

# DNS: straight into Cloud DNS when yuhshi.com's zone is there; otherwise the records to add where it is now.
if gc dns managed-zones describe yuhshi-com >/dev/null 2>&1; then
  # One name can have several addresses of a kind: they are set together.
  printf '%s\n' "${records[@]}" | sort -u | python3 -c "
import sys, collections
d = collections.OrderedDict()
for n, t, v in (l.split() for l in sys.stdin if l.strip()): d.setdefault((n, t), []).append(v)
for (n, t), v in d.items(): print(n, t, ','.join(v))" | while read -r n t v; do
    how=create; gc dns record-sets describe "$n." --type="$t" --zone=yuhshi-com >/dev/null 2>&1 && how=update
    gc dns record-sets "$how" "$n." --type="$t" --ttl=300 --rrdatas="$v" --zone=yuhshi-com >/dev/null
  done
  echo "DNS records set in Cloud DNS."
else
  echo "Add these DNS records for yuhshi.com where its DNS is kept now (then the servers get their certificates by themselves):"
  printf '  %s\n' "${records[@]}"
fi
echo "Deployed $env to $project. The app: $(gc run services describe yuhshi-app --region "$region" --format='value(status.url)')"
