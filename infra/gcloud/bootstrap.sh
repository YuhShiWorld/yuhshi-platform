#!/usr/bin/env bash
# YuhShi on Google Cloud, step 1 (registers/hosting.v1.json): run ONCE by the owner in Google Cloud Shell
# (https://shell.cloud.google.com), signed in with the company account.
#
#   git clone https://github.com/YuhShiWorld/yuhshi-platform && cd yuhshi-platform
#   bash infra/gcloud/bootstrap.sh BILLING_ACCOUNT_ID MONTHLY_BUDGET_USD
#
# It makes the two projects (yuhshi-staging, yuhshi-live), links billing, switches on the Google services YuhShi uses,
# sets a monthly budget alert on each, and lets GitHub deploy without any key (Workload Identity Federation, limited
# to the YuhShiWorld/yuhshi-platform repository). At the end it prints the three values to save in GitHub; nothing
# secret is printed. Running it again changes nothing that is already there.
set -euo pipefail
billing="${1:?Give the billing account id (Billing > Account management, like 0X0X0X-0X0X0X-0X0X0X)}"
budget="${2:?Give the monthly budget alert in US dollars, for example 300}"
repo="${GITHUB_REPO:-YuhShiWorld/yuhshi-platform}"
here="$(cd "$(dirname "$0")/../.." && pwd)"
reg() { python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(eval(sys.argv[2], {'d': d}))" "$here/registers/hosting.v1.json" "$1"; }
# Project ids are worldwide: if Google says one is taken, run again with STAGING_PROJECT=... LIVE_PROJECT=... set.
staging="${STAGING_PROJECT:-$(reg "d['projects']['staging']")}"
live="${LIVE_PROJECT:-$(reg "d['projects']['live']")}"
apis="run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com storage.googleapis.com compute.googleapis.com artifactregistry.googleapis.com iamcredentials.googleapis.com sts.googleapis.com dns.googleapis.com translate.googleapis.com webrisk.googleapis.com billingbudgets.googleapis.com cloudresourcemanager.googleapis.com"

for p in "$staging" "$live"; do
  gcloud projects describe "$p" >/dev/null 2>&1 || gcloud projects create "$p" --name="$p"
  gcloud billing projects link "$p" --billing-account="$billing" >/dev/null
  gcloud services enable $apis --project "$p"
  if ! gcloud billing budgets list --billing-account="$billing" --format='value(displayName)' | grep -qx "$p monthly"; then
    gcloud billing budgets create --billing-account="$billing" --display-name="$p monthly" --budget-amount="${budget}USD" \
      --filter-projects="projects/$p" --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0
  fi
done

# Keyless deploys from GitHub: one pool and provider in the live project, trusted only for this repository.
pnum=$(gcloud projects describe "$live" --format='value(projectNumber)')
gcloud iam workload-identity-pools describe github --location=global --project "$live" >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools create github --location=global --project "$live" --display-name="GitHub"
gcloud iam workload-identity-pools providers describe yuhshi --workload-identity-pool=github --location=global --project "$live" >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools providers create-oidc yuhshi --workload-identity-pool=github --location=global --project "$live" \
    --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition="assertion.repository == '$repo'"
sa="deploy@$live.iam.gserviceaccount.com"
gcloud iam service-accounts describe "$sa" --project "$live" >/dev/null 2>&1 || \
  gcloud iam service-accounts create deploy --project "$live" --display-name="YuhShi deploys from GitHub"
gcloud iam service-accounts add-iam-policy-binding "$sa" --project "$live" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$pnum/locations/global/workloadIdentityPools/github/attribute.repository/$repo" >/dev/null
for p in "$staging" "$live"; do
  for role in roles/run.admin roles/cloudsql.admin roles/secretmanager.admin roles/storage.admin roles/compute.admin roles/artifactregistry.admin roles/iam.serviceAccountAdmin roles/iam.serviceAccountUser roles/resourcemanager.projectIamAdmin roles/dns.admin; do
    gcloud projects add-iam-policy-binding "$p" --member="serviceAccount:$sa" --role="$role" --condition=None >/dev/null
  done
done

cat <<DONE

Done. Save these three values in GitHub (YuhShiWorld/yuhshi-platform > Settings > Secrets and variables > Actions >
Variables). They are not secret.

  GCP_PROJECT                     $live
  GCP_WORKLOAD_IDENTITY_PROVIDER  projects/$pnum/locations/global/workloadIdentityPools/github/providers/yuhshi
  GCP_DEPLOY_SERVICE_ACCOUNT      $sa
$( [ "$staging" != "$(reg "d['projects']['staging']")" ] && echo "  GCP_STAGING_PROJECT             $staging" )

Then tell Claude, and it deploys staging first (Actions > Deploy to Google Cloud).
DONE
