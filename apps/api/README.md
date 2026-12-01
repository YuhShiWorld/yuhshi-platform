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

### Giving (L25, W4)
| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Gifts used to pressure or groom in private | Members in exchanges, chats and messages | Gifts only on posts, lives, events, lessons, experiences and opted-in contributions; never in exchanges, chat, messages or games (`decideGive`) |
| Gifts to or from someone under 18 | Children | Giver and recipient must both have passed the age check; receiving can only be turned on after it |
| Unwanted gifts | Members who blocked someone or don't want gifts | Refused across a block either way; receiving is off until the member turns it on |
| Overspending | Givers | Monthly limit (gentle $100 default for new accounts), raised limits wait 24 hours, cooling-off, self-pause of 1 to 12 months that can't be shortened, $1,000 a day and $2,000 unused, confirm from $20 |
| Fraud and money laundering (self-gifting, linked accounts, shared device or card, circles, spikes, stolen cards) | Everyone, and Yuhshi's partners | Signals hold the gift for 60 days and send it to a person (`gift_reviews`); never refused by a machine alone; new-account limits |
| Asking for gifts | Members being pressured | Asking phrases flagged for a person to review (rule no-scams); never punished automatically |
| Restricted accounts using Giving | Members a decision protects | Active limit, suspension or removal stops giving, receiving and buying |

### Profile and cover photos (L26, W4)
| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A photo gives away where someone lives | Members | Location and device data removed on the phone and again on the server (JPEG APP1–APP15 and comments; WebP EXIF and XMP) before storing |
| Sexual, violent or hateful pictures, or contact and payment details to move people off Yuhshi | Everyone who sees profiles | Scanned by Yuhshi itself before anyone else sees it (never an outside service); refused pictures deleted at once with the reason and rule; children, violence, weapons, drugs, brands, copies and doubt held for a person; never shown unchecked when the scan service is down |
| Hidden or harmful files (SVG scripts, files with data after the picture, moving pictures, oversized decodes) | Everyone, and Yuhshi's servers | Type read from the bytes, never the name; data after the picture, animation and over 36 megapixels refused; size and shape checked per kind |
| Child sexual abuse material | Children | Kept out of view at once, stored under a restricted key only as the law requires, sent to the urgent queue; the account can't add pictures while a person reviews; matched by Yuhshi against fingerprint lists, never by sending pictures out |
| Stalking and scraping | Members | Seen by connected people by default (or everyone, or only me); never across a block; signed-in only, so never signed-out visitors, search engines or YuhAPI; `noindex, noimageindex`, `private, no-store` |
| Probing whether someone has a photo | Members | A photo you may not see answers exactly like a missing one |
| Old photos lingering | Members | Replaced, refused and removed pictures are deleted, file and row; photos never enter the event log |
| Photos used for face recognition, matching or age checks | Members | Never: the scan returns labels only, and nothing else reads photos (registers/photos.v1.json `never`) |
