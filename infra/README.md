# Where YuhShi runs

Google Cloud is first (`gcloud/`), but nothing is tied to it (owner, 2026-12-18: "I can also use a different service
for this and not only google cloud"). What runs anywhere, and the settings each part reads: `registers/hosting.v1.json`
under `providers`.

- **The API:** `apps/api/Dockerfile`, on any container service.
- **The database:** any PostgreSQL 17, through `DATABASE_URL`.
- **Media:** Cloud Storage (`YUHSHI_FILES_BUCKET`) or any S3-compatible storage (`S3_ENDPOINT`, `S3_REGION`,
  `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`).
- **Keys:** Google Secret Manager (`YUHSHI_VAULT=google`), or sealed in the database on any provider
  (`YUHSHI_VAULT=sealed` with `YUHSHI_VAULT_KEY`, made with `openssl rand -base64 32` and kept only in the provider's
  own secret settings).
- **The room server and the relay:** `servers/rooms-startup.sh` and `servers/relay-startup.sh` on any Debian 12 server
  with a fixed public address. Off Google Cloud, put their settings in `/etc/yuhshi/server.env` (root only):
  `YUHSHI_HOST`, `ROOMS_KEY`, `ROOMS_SECRET`, `YUHSHI_API` (the API's address, for the signed notices) and the `S3_*` settings (where YuhPub replays are recorded to) for the room server; `YUHSHI_HOST`, `RELAY_SECRET`, `PUBLIC_IP` and
  `PRIVATE_IP` for the relay. The API then needs the same values in its vault (`rooms/<environment>/key`, `secret`,
  `api`, `relay/<environment>/secret`).

- **The virus check:** `servers/scan-startup.sh` (ClamAV, unchanged, the one exception to G10) on any Debian 12 server with
  4 GB of memory and a fixed public address, with `YUHSHI_HOST` and `SCAN_SECRET` (32 characters or more) in
  `/etc/yuhshi/server.env`. The API then needs `scan/<environment>/url` and `scan/<environment>/secret` in its vault.

Choosing another provider means one deploy script for it beside `gcloud/`; the app, the API and the servers stay as
they are.
