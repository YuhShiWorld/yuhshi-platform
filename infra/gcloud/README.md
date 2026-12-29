# YuhShi on Google Cloud

Everything YuhShi runs on Google Cloud is here, built and checked now (rule 47) so it starts the moment the owner's
account is set up. What runs where: `registers/hosting.v1.json`.

## What the owner does, once

1. Make the Google Cloud account with the company address (admin@yuhshi.com) and a billing account (the company card).
2. Open Cloud Shell (https://shell.cloud.google.com) and run:

   ```
   git clone https://github.com/YuhShiWorld/yuhshi-platform && cd yuhshi-platform
   bash infra/gcloud/bootstrap.sh BILLING_ACCOUNT_ID MONTHLY_BUDGET_USD
   ```

3. Save the three values it prints in GitHub (Settings › Secrets and variables › Actions › Variables). They are not
   secret: no key ever leaves Google.
4. Tell Google that yuhshi.com is yours, so it may answer at app.yuhshi.com and the other names: in Cloud Shell run
   `gcloud domains verify yuhshi.com`, add the one TXT record the page shows at yuhshi.com's DNS provider, and press
   Verify. Then add `deploy@…` (the third value of step 3) as an owner on that same page (Settings › Users and
   permissions), because the deploys run under that name.
5. Either move yuhshi.com's DNS to Cloud DNS (zone `yuhshi-com`), or add the records the first deploy prints at the
   current DNS provider. Google makes the certificates by itself, usually within the hour.
6. In Cloud Shell run `bash infra/gcloud/settings.sh staging`: it asks for the password of the private test address and
   for the email company's four values, and keeps them in Secret Manager. Nothing typed is shown.
7. Open https://app.staging.yuhshi.com on any phone and type that password once; it is remembered for 30 days.

## What happens then, by itself

- Every change merged to main deploys to staging (the API, the app with the Console and the public site on Cloud Run, PostgreSQL on Cloud SQL, the media bucket, the
  room server and the relay on Compute Engine, keys in Secret Manager made once and never printed).
- Live deploys only when started by hand (Actions › Deploy to Google Cloud › live). The API refuses to start on live
  until real partners are connected (L4), so nothing reaches people early.
- The room server opens G-YuhGo, YuhEvents, YuhSpace rooms and YuhPub; the relay opens YuhHop and YuhGo calls.

## Files

| File | What it does |
| --- | --- |
| `bootstrap.sh` | The owner's one-time set-up: projects, billing, Google services, budget alerts, keyless GitHub sign-in |
| `deploy.sh` | Makes or updates everything in one project; safe to run again |
| `close.sh` | Closes both addresses for maintenance without the API or the database, and opens them again. The Console's Maintenance switch is the usual way; the next deploy opens what this closed |
| `settings.sh` | The owner's own settings: the private test address's password and the email company, typed once, never shown |
| `../servers/rooms-startup.sh` | The room server (LiveKit with Caddy for its certificate), set up at each boot |
| `../servers/relay-startup.sh` | The relay (coturn with a Let's Encrypt certificate), set up at each boot; never relays into private networks |
| `../../apps/api/Dockerfile` | The API container, with the LGPL FFmpeg build (G10); CI builds and starts it on every change |
| `../../apps/edge/Dockerfile` | app.yuhshi.com and yuhshi.com from one image: the app's files, the Console, the public site, the way to the API and the private door; CI builds and starts it on every change |
| `../../.github/workflows/deploy.yml` | Runs the above; says "not set up yet" and stops until the three values are saved |

## Cost estimate (staging, one European region, before traffic)

From list prices read 2026-12-18; check in Google's pricing calculator before switching on.

| Part | About per month |
| --- | --- |
| Room server, e2-standard-2 (Belgium) | $54 |
| Relay, e2-small | $15 |
| PostgreSQL, db-f1-micro | $10 |
| Two fixed addresses | $7 |
| API on Cloud Run (scales to zero on staging) | $0 to $10 |
| Storage and secrets | under $5 |
| **Total** | **about $90 to $100**, plus data sent out (about $0.08 to $0.12 per GB) |

Live adds a larger database with a standby, one API kept warm, and the other three regions at launch.
