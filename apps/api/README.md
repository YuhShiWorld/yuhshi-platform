# @yuhshi/api — the Yuhshi API

One modular monolith (Technical Architecture). Modules: platform, identity, sync so far; social, safety, economy and money follow. Modules talk through the event log, never through each other's tables.

Entry point: `src/main.ts` (`DATABASE_URL` for PostgreSQL; without it a temporary in-memory database, laptop only). The run and deploy scripts come with W5.

| Route | What it does |
| --- | --- |
| `GET /health` | Database reachable |
| `GET /v1/countries/:code` | Availability for one of the 195 countries (all `notOpenYet` before launch) |
| `POST /v1/auth/email/start` | Sends a one-time sign-in link from the no-reply sending address; same answer whether or not an account exists; 5 per hour per address |
| `POST /v1/auth/email/finish` | Uses the link once (15 minutes); creates the account and `user.registered` on first sign-in; returns a 30-day session |
| `POST /v1/auth/signout`, `GET /v1/me` | Session end and check |
| `POST /v1/ops` | Applies up to 100 outbox operations; each op ID once only; device-origin events only |
| `GET /v1/streams/:stream` | Reads a stream the person wrote to (or their own account), with chain check |

## Safety risk assessment (S1)
| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Account enumeration through sign-in | Members whose use of Yuhshi is private | Same answer for every email; no "account not found" |
| Stolen database gives access | Every member | Only SHA-256 hashes of links and sessions are stored |
| Sign-in email flooding | Anyone's inbox | 5 links per hour per address; links expire in 15 minutes and work once |
| Devices forging stamps, payments, moderation or age checks | Everyone relying on fair stamps, money and safety | Devices may send only device-origin events; everything else refused as `forbidden` |
| Double actions on bad connections | Members (double messages, double reports) | Op ID is the idempotency key; retries return the stored result |
| Quiet edits to history | Members, moderators, regulators | Append-only table (trigger) and SHA-256 hash chain verified on read |
| Reading other people's activity | Members | Streams are readable only by people who wrote to them; others get "nothing here" |
| Wrong clocks or replayed old actions | Data quality | Times more than 5 minutes in the future are refused |

Still to come in W1: passkeys, age check before first contact (L4), usernames, country packs and sanctions status, provider layer for payments, age checks and messaging, email sending service, address service. Accessibility: the API returns plain-words messages for screens to show; it has no UI of its own.
