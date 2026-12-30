# Where YuhShi runs

Owner, 2026-12-29: hosting is **Vultr** (servers) and **Cloudflare** (names, files, protection for live). Google is used for
everything else the build needs, never for hosting. `anywhere/` sets YuhShi up, and runs
on any other company's server too.

## The private test address on one server

1. **Vultr:** Deploy, Shared CPU, Debian 12 x64, 16 GB of memory (320 GB of disk), with automatic backups on. Its own
   firewall is opened by the set-up. If you add a Vultr Firewall Group, open 80, 443, 3478, 5349 and 7881 (TCP), and
   3478 and 50000 to 65535 (UDP).
2. On the server, as root:

   ```
   curl -fsSL https://raw.githubusercontent.com/YuhShiWorld/yuhshi-platform/main/infra/anywhere/setup.sh | bash
   ```

   The first run builds YuhShi there, so it takes a while.
3. **Cloudflare, names:** make an API token (My profile, API tokens, "Edit zone DNS", only yuhshi.com), then run
   `bash /opt/yuhshi/infra/anywhere/names.sh`. It adds the eight names, leaves the email records alone and forgets the token.
4. **Cloudflare, files:** make an R2 bucket and an R2 key ("Object Read & Write", only that bucket), then run
   `bash /opt/yuhshi/infra/anywhere/settings.sh`. It also asks for the email company's details, for sign-in codes.
5. Open https://app.staging.yuhshi.com with the password the set-up printed.
6. **Google:** paste its keys in the Console, Partners: Google (translation and Android alerts), Google Web Risk, Sign in
   with Google, Post to YouTube.

| File | What it does |
| --- | --- |
| `anywhere/setup.sh` | Everything, from an empty server; safe to run again. Keys are made once, in `/etc/yuhshi` |
| `anywhere/update.sh` | Every ten minutes: the newest version of main whose checks all passed, or back to the one before |
| `anywhere/backup.sh` | Every night: the database, seven kept |
| `anywhere/names.sh` | The eight names in Cloudflare |
| `anywhere/settings.sh` | Cloudflare R2 and the email company, typed by the owner |
| `anywhere/close.sh` | Closes YuhShi and opens it again when the API itself is off; otherwise use the Console, Maintenance |
| `anywhere/check.sh` | Uses every part once and says what doesn't work |

`.github/workflows/server.yml` sets all of it up on a clean machine and uses it whenever it changes. While the repository
is public the server needs no key for it; once it is private, the server needs a read-only deploy key.
Live runs on Vultr servers of its own, from the same parts below, with Cloudflare in front of the pages. Its free and Pro plans
take at most 100 MB in one upload; everything YuhShi sends stays under that but posting a video straight to another
platform (`share-direct.ts`, 256 MB), which must go in pieces before live opens.

## The parts

What each part reads: `registers/hosting.v1.json` under `providers`.

- **The API:** `apps/api/Dockerfile`, on any container service.
- **The database:** any PostgreSQL 17 or newer, through `DATABASE_URL`.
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
