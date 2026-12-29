# @yuhshi/api — the YuhShi API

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
| Account enumeration through sign-in | Members whose use of YuhShi is private | Same answer for every email; no "account not found" |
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
| Fraud and money laundering (self-gifting, linked accounts, shared device or card, circles, spikes, stolen cards) | Everyone, and YuhShi's partners | Signals hold the gift for 60 days and send it to a person (`gift_reviews`); never refused by a machine alone; new-account limits |
| Asking for gifts | Members being pressured | Asking phrases flagged for a person to review (rule no-scams); never punished automatically |
| Restricted accounts using Giving | Members a decision protects | Active limit, suspension or removal stops giving, receiving and buying |

### Profile and cover photos (L26, W4)
| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A photo gives away where someone lives | Members | Location and device data removed on the phone; the server then rebuilds every picture from its pixels as fresh WebP (W5), so no metadata, colour profile or hidden chunk can survive (earlier: JPEG APP1–APP15 and comments; WebP EXIF and XMP) before storing |
| Sexual, violent or hateful pictures, or contact and payment details to move people off YuhShi | Everyone who sees profiles | Scanned by YuhShi itself before anyone else sees it (never an outside service); refused pictures deleted at once with the reason and rule; children, violence, weapons, drugs, brands, copies and doubt held for a person; never shown unchecked when the scan service is down |
| Hidden or harmful files (SVG scripts, files with data after the picture, moving pictures, oversized decodes) | Everyone, and YuhShi's servers | Type read from the bytes, never the name; data after the picture, animation and over 36 megapixels refused; size and shape checked per kind |
| Child sexual abuse material | Children | Kept out of view at once, stored under a restricted key only as the law requires, sent to the urgent queue; the account can't add pictures while a person reviews; matched by YuhShi against fingerprint lists, never by sending pictures out |
| Stalking and scraping | Members | Seen by connected people by default (or everyone, or only me); never across a block; signed-in only, so never signed-out visitors, search engines or YuhAPI; `noindex, noimageindex`, `private, no-store` |
| Probing whether someone has a photo | Members | A photo you may not see answers exactly like a missing one |
| Old photos lingering | Members | Replaced, refused and removed pictures are deleted, file and row; photos never enter the event log |
| Photos used for face recognition, matching or age checks | Members | Never: the scan returns labels only, and nothing else reads photos (registers/photos.v1.json `never`) |

### YuhShi's image scan service (L26, W5)
| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Pictures or anything taken from them leave YuhShi | Members | Every check runs inside YuhShi's API (`@yuhshi/scan`): open models and readers shipped in their packages, nothing downloaded or sent at run time (tested with the network cut) |
| Something inside the uploaded file survives (metadata, scripts, polyglot data, colour-profile tricks) | Members and viewers | Only clean WebP rebuilt from pixels is stored and served; the upload is kept privately until the scan decides, then deleted (or kept as received only as evidence where the law requires) |
| Known child sexual abuse material uploaded again, resized or re-saved | Children | MD5, SHA-1 and PDQ fingerprints matched against lists before any other check (distance 31, PDQ quality 50); a match stops everything and goes to the urgent queue; NCMEC and IWF lists added once CruxOmni Group's access is granted (owner) |
| A scan service failure shows pictures unchecked | Everyone | Never shown while Checking; an 8-second limit, then the picture waits and is scanned again every minute |
| Phone numbers, payment handles or ID numbers written on a picture | Members pulled off YuhShi, or exposing themselves | Text read with Tesseract on YuhShi's server (words below 60% confidence ignored); phone, email, web addresses, other apps, cards (Luhn), IBAN, UPI, cashtags, SSN, Aadhaar and CPF found; the words are never stored or logged |
| Fake official accounts using the YuhShi emblem or logo | Members trusting a fake "YuhShi" | Copies are compared on their drawn part against fingerprints of the official masters (any size, position or plain background); held for a person |
| Sexual content | Everyone | Open model (NSFWJS MobileNetV2, MIT): clear cases refused, doubtful ones held for a person; thresholds tuned with the trust-and-safety partner before the launch gate |
| Wrong refusals of ordinary pictures | Members | Only clear results refuse; doubt goes to a person; every decision records the checks and versions behind it (`scanned_by`) so it can be explained and appealed |
| Weapons, drugs, violence, gore, hate symbols, children in profile photos, copied photos | Everyone | An open model on YuhShi's own server asks a person to look, and never refuses by itself; a copy of someone else's photo or shop picture is noticed by its fingerprint. Production does not start while a check was never tried on the real thing (`registers/image-scan.v1.json`, `scenes.unproven`) |
| A sacred sign taken for a hate symbol (a swastika of Hindus, Buddhists and Jains) | Members | A person decides, and the Console says so beside the picture |
| A picture that waits for a person for ever | Members | Console, Pictures: every held picture and short video, oldest first; nobody decides about their own |
| Staff looking into private messages | Members | A picture in YuhChat a check wasn't sure of never reaches staff: it isn't sent, and its sender is told at once |
| Fingerprint lists exposing members | Members | Lists hold fingerprints only, never pictures or who uploaded them; only the register's lists are accepted, malformed values refused |


### Cases: mail, copyright, trademark, brand and username review (W4)
| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Forged mail creating cases or flooding reviewers | Reviewers, members named in fake cases | Mail is accepted only with the email partner's signature (secret in the vault); unknown addresses are dropped; forms are limited to 5 a day per email address |
| A notice probing whether a username or photo exists | Members | Every notice gets the same answer and a case number whether or not the place named exists; reviewers see only "member found" |
| False copyright notices used to silence someone | Members | Notices need the good-faith, accuracy and signature statements; a person decides; the photo is withheld, not deleted, and comes back 10 business days after a counter-notice unless the claimant goes to court; repeat infringers are flagged for a person, never removed automatically |
| Law-enforcement or emergency requests leaking member data | Members, real names above all (L19) | Legal reviewers only; outcomes limited to disclosure with valid legal process, emergency disclosure, asking for process or refusing; every disclosure recorded |
| Urgent mail waiting in a queue | People at risk | Words like child, threat, self-harm and emergency put mail in the urgent queue with a due time of at most 4 hours |
| Reviewers deciding about themselves or seeing what their role does not need | Members, staff | Nobody sees or decides a case about themselves or one they filed; safety reviewers never open legal cases and the other way round |
| Usernames posing as YuhShi or a trademark | Members trusting a fake | Look-alike names wait for a person; a trademark claim can hold a username so nobody else can take it |
| Case data kept too long | Senders, members | Each kind has a keeping period in `registers/cases.v1.json`; decided cases are deleted when it ends unless a decision, a withheld photo or a held name still needs them |

## Safety risk assessment (S1): a YuhShi, stamps and Mutual Yes (W6.1)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Unwanted contact: someone is sent an exchange they did not ask for | Members | Only two people who both asked are paired; YuhConnect connections (Mutual Yes only) are asked and choose Join or Not now; no direct messages exist |
| Minors or unverified accounts meeting adults | Young people | Asking, joining, turns and keeping in touch need both names and the age check (contact events); nobody else is ever paired |
| Harassment across a block or after a decision | Members | Blocked people are never paired, their turns are refused, and the exchange shows as unavailable; anyone under a Limit, Suspension or Removal is not paired; leaving is one tap at any step |
| Pressure, streaks or popularity | Everyone | Lengths are guides, never timers; requests and exchanges end without blame; stamps are once per country, only by the server, never counted for others, ranked or bought |
| Real names or locations exposed | Members | Partners see display name, @username and country only (L19); prompts ask for places without exact locations |
| Words kept for ever | Members | Turn words live in the exchange and are removed after 90 days unless both keep them (G9); the permanent log records only that a turn happened |
| Stamp farming by changing country | Everyone | The account's country changes at most once every 30 days; the same two people are not paired again within 30 days |
| Countries opening before they are ready | Everyone | With live partners, only open countries are paired (E1, G4) |

## Safety risk assessment (S1): photo and voice turns, private feedback, Shared language (W6.2)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Harmful or private pictures sent in a YuhShi | Members | Exchange photos use the same intake as profile photos: type from the bytes, nothing hidden or moving, size and shape, a clean rebuild, then YuhShi's own scan; the other person sees a photo only once it is shown; held and refused photos stay "Checking" for them |
| Photos reaching anyone else | Members | Only the two people in the exchange can open a photo or voice note; never across a block; never in the event log, search, YuhAPI or public pages |
| Voice notes carrying abuse | Members | Voice notes are reportable like everything else; only the two people can play them; kept under the 90-day media rule unless both keep them |
| Files with hidden data | Members | Photos are rebuilt from pixels on the server; voice notes are recorded fresh on the phone and refused unless the bytes are WebM, Ogg or MP4 audio, within the size limit |
| Feedback used to shame people | Members | Feedback is private: never shown to the other person, never in the exchange's log, no public ratings; "uneasy" or a safety concern means the two are never paired again, and a safety concern offers Report someone |
| Languages revealing too much | Members | At most 5 languages, chosen by the person, shown only inside an exchange and never searchable |

## Safety risk assessment (S1): video and sign-language turns (W6.4, L27)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Harmful video sent in a YuhShi | Members | A video stays "Checking" until frames sampled from it (the first, one a second and every scene change, up to 240) each pass YuhShi's own image scan with the same labels and decisions as photos; any frame refused refuses the video and deletes it; any frame held holds it; the other person never sees a video before it is shown. Production does not start while the scan register still lists labels awaiting a model (W5.2) |
| Child-safety material | Children, members | A child-safety match escalates: the file is kept out of view only as evidence, never removed by the 90-day rule, and the account's picture and video uploads pause until a person reviews |
| Location or device data in a phone video | Members | The server keeps only a clean copy: the first picture and sound streams, with every tag, title, chapter, location, device and encoder name removed (tested with a video carrying a location) |
| Malformed files attacking the server | YuhShi, members | The type comes from the bytes (MP4 or WebM only); FFmpeg runs as a separate program with no shell, its own private folder, only local files allowed (no network or references to other files), a 60-second limit and an output size cap; nothing is encoded on the server |
| Videos reaching anyone else | Members | Only the two people in the exchange can watch it, the owner while it is checked and the other person once shown; never across a block; never in the event log, search, YuhAPI or public pages |
| Very long or heavy uploads | Members on slow data, YuhShi | At most 3 minutes and 32 MB, 240 to 1920 px; the app makes videos smaller first (720p on Lite) and sends them through the outbox |
| Sign language treated as silence | Deaf and hard-of-hearing members | A signed video turn is marked as signed for the other person, so the app never asks for sound or captions on it |
| A copyleft program in the phone apps | YuhShi | FFmpeg is LGPL, unchanged and server only (G10); the server refuses to start in production with a build that has GPL or non-free parts |

## Safety risk assessment (S1): YuhGlints and YuhYarns (L28, W6)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Harmful videos reaching people | Members, children | Posting needs both names and the age check; every copy sent (the main and the smaller copy, which could show something else) is cleaned and its frames pass YuhShi's own image scan before anyone else sees it; anything refused is removed with the Community Guideline named; anything held waits for a person |
| A new or bought account flooding Everyone with harmful videos | Members | A person looks at the first 3 videos an account posts to Everyone on YuhShi, including a video opened to Everyone later, before anyone else sees them |
| Child-safety material | Children | A match is kept out of view only as evidence, the owner sees no tip-off, and the account's picture and video uploads pause until a person reviews |
| Removing the wrong video | Creators | The owner sees why, can ask once for a person to look again, and the files are kept out of view for 30 days for that, then deleted |
| Contact through comments (grooming, scams, unsolicited private messages) | Members, young adults | Comments need the age check, never open a private message, refuse phone numbers, addresses, other apps and payment details (also in titles and descriptions), follow the creator's choice (everyone, connected people or off), can be held for the creator's approval, and are never shown across a block |
| Being watched, ranked or picked out | Creators, viewers | No public counts or follower lists. Keep up with and reactions are logged only in the person's own account, so creators never learn who; creators see totals only from 5; viewing history is used only for sets, kept 90 days, and can be seen, paused and cleared |
| Endless watching and popularity loops | Viewers | Sets end (20 Glints or 8 Yarns), nothing plays next on its own, sets start with sound and captions on, several countries in every set, at most 2 videos from one creator and at least 1 creator new to the viewer; Not interested hides a video or a creator silently |
| Blocked people finding each other | Members | Blocks either way remove videos from sets, profiles, comments, keep-up lists and reactions |
| Words in the permanent log | Members | Titles, descriptions, comments, reactions' targets and who someone keeps up with never enter the event log; deleting a video removes its files, words, comments, reactions and history at once |
| Too much data on mobile data | Members on slow or paid data | The app shows each video's size first and asks for the smaller copy under Data Saver (the default); the server never sends a size the player did not ask for |
| Malformed files attacking the server | YuhShi | The same intake as video turns (type from the bytes, FFmpeg with no shell, private folder, local files only, time and size limits); files sent but never posted are deleted after 24 hours |

## Safety risk assessment (S1): Even volume measurement (owner 2026-12-03)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A crafted sound file attacking the measurement | YuhShi | Measured with the same locked-down FFmpeg as the frame check (file protocol only, demuxer named from the bytes, time and size limits); a file that can't be read is simply not turned down |
| Keeping more than needed about a person's voice | Members | Only the file's overall level and a coarse level every half second (whole LUFS) are kept, on the file's own row, and go when the file goes |
| Different players playing the same file at different levels | Viewers | One measure (@yuhshi/loudness) on the server, the web app and phones |

## Safety risk assessment (S1): sign-up, sign-in and recovery (Sign-Up and Sign-In Framework, owner 2026-12-03)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Someone taking over an account with a stolen code (SIM swap, phished email) | Members | A phone or email code is never the only proof for recovery, payouts or a risky sign-in; codes work for 10 minutes and 5 tries; recovery by codes needs both the email and the phone code, then waits 24 hours while the account's own email is told and its devices can stop it |
| Guessing passwords or codes | Members | Growing waits after 5 wrong tries (1, 5, 15, then 60 minutes), never a wipe; passwords of 15+ characters with common ones refused; one answer for a wrong password and for an account that does not exist |
| Learning who uses YuhShi, or someone's number | Members | Every start answers the same whether or not the account exists (decoy requests look real); phone numbers are sealed and found by a keyed hash; only the last two digits are shown, and only to the owner; numbers never enter the event log, are never searchable and never used to find contacts |
| A copied database giving working passwords or codes | Members | Passwords kept only as Argon2id hashes; recovery and backup codes, sign-in codes and links only as SHA-256 hashes; where a code went is sealed and cleared once used |
| Text-message cost and abuse | YuhShi, members | At most 3 text codes a day per number; email offered first; text messages only for codes and chosen basic-phone features, never reminders or marketing |
| Getting locked out for good | Members | Every account keeps a passkey, a password or Google, Microsoft or Apple, plus a recovery code and 10 backup codes; the last strong way in cannot be removed; Can't sign in? offers another device, codes, YuhConnect connections, email and phone codes, or an ID check |
| A recovery by the wrong person | Members | YuhConnect connections are only people who both keep in touch (never across a block), 2 of 3 must approve after Confirm it's you, any friend can say "not them"; waits of 24 or 72 hours with the owner warned; after any recovery every other device is signed out and 24 hours restrict changes to ways in, money and YuhConnect connections |
| A friend pressured into approving | Members | The friend sees only who asked, never how or from where; approving needs Confirm it's you; saying "not them" ends the request at once |
| Someone else already inside | Members | "Someone else got into my account" signs out every device, stops every sign-in and cancels any recovery in progress, until the owner recovers; it is never behind Confirm it's you |
| A new device let in by mistake or by a tricked person | Members | Approving needs the 6-digit code shown on the new device and Confirm it's you; requests end after 5 minutes; 5 wrong codes decline it; the new device learns nothing until approved |
| Safety tools slowed down | Members in danger | Report, block, Leave, Quick hide, Get help now, stopping a recovery and pausing the account are never behind Confirm it's you or the restricted hours |
| Minors signing up | Minors | The birth date is checked and never stored; under 18, the unfinished account is removed with nothing kept but that an account was made; contact still waits for the age check (L4) |
| Money without receipts or a way back | Members | Buying, gifts and payouts need a confirmed email and a confirmed phone number; receipts go to the email |
| ID details kept | Members | The identity partner (Incode, or Smile ID where it is switched on) checks the ID and a live selfie; YuhShi compares the name on the ID with the account's real name in memory and keeps only yes or no; the real name is never sent to the partner; YuhShi keeps no document, selfie, number or birth date, and clears the partner's reference once answered |
| A partner's session token or a forged result | Members | The partner's reference is sealed at rest (AES-GCM, key in the vault) and cleared once answered; Smile ID results count only from its signed callback, checked with the partner's key in constant time; unknown or finished requests are acknowledged and ignored |
| Learning who has an account from a partner gap | Members | Whether the ID check is offered depends only on the country chosen on the device, before any account is looked up; a text or ID check that cannot be started for a real account answers exactly like an unknown account |
| A code sent through an untested or wrong partner | Members, YuhShi | Text messages and ID checks go only through partners switched on for the country after a passing test, in the provider directory's order (Infobip, then Africa's Talking, then Twilio); keys come from the vault each time; if one fails the next is tried; if none can send, the code is removed and the person is told plainly |
| A stolen password or code being enough to get in | Members | The two-step check (2FA), once on, is asked after every password, email or phone code, email link and Google, Microsoft or Apple sign-in on a device not trusted in the last 30 days; the device holds only a 10-minute ticket (5 tries) until it passes; passkeys, approval from a signed-in device or QR, and recovery skip it because they are already two steps or have their own proofs and waits |
| 2FA by text message (SIM swap) | Members | The two-step check is only an authenticator app (TOTP, RFC 6238) or a security key, never a text message |
| A copied database giving working 2FA codes, or a code used twice | Members | The authenticator secret is sealed at rest (AES-GCM, key in the vault) and cleared when removed or the account is closed; each code works once (a used time step is refused) and only within 30 seconds either side; trusted devices are kept only as SHA-256 hashes |
| A security key used as a way in on its own | Members | A security key only completes the two-step check: it is kept apart from passkeys, never offered at passkey sign-in, never counts as a strong way in, and is listed only under Two-step check |
| A trusted device staying trusted after trouble | Members | Never trusted on a shared phone; trust lasts 30 days and is forgotten when 2FA is removed, after any recovery and on "Someone else got into my account" |
| A critical change by someone holding an unlocked phone | Members | Confirm it's you always shows passkey, password and the two-step check, and only those confirm once one is set up (an email or text code only while none is); it guards passwords, passkeys, Google, Microsoft and Apple, contacts, real name changes, recovery codes, YuhConnect connections, approvals, 2FA, turning gifts on, sign out everywhere from a device signed in under 24 hours ago, and (when built) payout details, data download, closing the account, organisation admins and developer keys; a rule test lists the routes |
| Locked out by losing the 2FA phone or key | Members | Backup codes work at the two-step step; Can't sign in? still offers its other ways back, each with its own waits |

## Safety risk assessment (S1): creator-only totals and Share Out of saveable videos (owner, 2026-12-08)

- `GET /v1/me/videos` adds `totals` (reactions, shown comments, Share Outs and saves), each `null` under 5 (`video.reactions.creatorTotalsFrom`). No other route returns them.
- Saves are counted once per person in `video_saves` (migration `029_video_saves`): kept only to count, never shown as who, deleted with the video. The creator's own saves are not counted.
- `video.shared_out` is accepted for someone else's video only when its creator lets people save it; otherwise `forbidden`. Only the platform, shape and number of parts are kept, as before.

## Safety risk assessment (S1): YuhStore, apps from outside developers (owner, 2026-12-08; design approved, not yet built)

Written before the build so the build follows it. Rules in code: `yuhstoreRules` in `@yuhshi/contracts`.

| Risk | What stops it |
|---|---|
| An app reads private talk or finds someone | Exchanges, messages, YuhChat, calls, contacts, location, payment details and ranking or matching are never reachable by any app (`neverReachable`); YuhAPI refuses those scopes for every app, whatever it asks for |
| An app keeps access it no longer needs | Permission by permission; re-asked for anything new; removable in Settings › Connected apps; ends after 90 days unused, warning 7 days before |
| A harmful or scam app reaches members | Review before listing and before new permissions; Verified developer (identity check) for paid apps; Report this app; switched off at once with the reason named, members told and refunded automatically |
| A mini app escapes into YuhShi | Mini apps run in a sealed frame on their own origin, with no access to the YuhShi session, storage or screen outside the frame |
| Under-18s meet unsuitable apps | Age ratings; V1 is adult-only (Master Blueprint 13); stricter review if a teen or classroom edition ever opens apps |
| Members are pushed to pay | Price, tax and renewal shown first; one-tap cancel; 14-day refunds; trial reminder 3 days before; no dark patterns, gambling or loot boxes; bonus YuhPoints can't pay |
| Reviews or ranking are gamed | Ranking never sold (`paidRanking: false`); "YuhShi picks" labelled; reviews only after a day of use, stars from 10 reviews, one reply; developers may not buy or reward reviews |
| An app breaks the screen for disabled members or offline | Accessibility checks before listing; Lite, offline, size and languages shown on the listing |
| Money sent off YuhShi | Asking members to pay outside YuhShi for something bought in the app breaks the developer terms (YuhShi Business Terms, Part 4) |

## Safety risk assessment (S1): joined camera clips, YuhTopics, hashtags and a chosen country (owner, 2026-12-09)

- **What changed:** `POST /v1/videos/uploads?copy=part` takes a camera clip (shorter than a format's minimum is allowed for a part); `POST /v1/videos/uploads/join` joins the person's own unused parts of one format in order with FFmpeg (copy only, file-only protocols, a temporary folder), checks the length and stores one main upload with its still. `video.submitted` takes `topic` (made Title Case) and `hashtags` (lower case, own field; a description with hashtags is refused). `GET /v1/topics/rising` returns rising YuhTopic names only. `exchange.requested` takes `country` (one of the 195, never the asker's own), `topic` and `cameraOff`; pairing meets only someone living in a chosen country.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Joining someone else's clips | Members | Only the asker's own unused parts of the same format; used parts are marked with the joined upload's id in one transaction |
| Files on the server from a crafted list | YuhShi | The concat list is written by the server from stored keys only, `-safe 1`, file protocol only, removed after |
| Rising topics revealing who chose them or how many | Members | Only names leave the server, never counts, people or positions; distinct people, accounts older than the window, at least 5 people, countries in turn |
| Contact or payment details hidden in a topic or hashtag | Members | The same off-platform check as titles and descriptions |
| A chosen country used to find one person | Members in small countries | Both people still ask; blocks, limits, recent pairs and languages still apply; the other person never sees that a country was chosen |

## Safety risk assessment (S1): editing and change rules (owner, 2026-12-09, `registers/edits.v1.json`)

- **Server rules:** comment edits only by the writer, within 15 minutes and 5 edits (24-hour grace for edits made offline in time), with the off-platform and hashtag checks; each edit saves the earlier words in `word_versions`, deleted after 30 days by `sweepVersions` (hourly). Video words, YuhTopic and hashtags change any time with the same checks; restore and bulk (at most 50 videos) run the checks again. Display name: "Confirm it's you" and once every 7 days after sign-up; country: "Confirm it's you" and once every 90 days; username: a free change in the first 7 days, then once every 30, undo within 24 hours. Pronunciation clip at most 250 KB, never served to blocked people. Live and call chat and records (payments, reports, decisions) are never edited.

| Risk | What stops it |
| --- | --- |
| Evidence lost by editing or deleting | Earlier words kept 30 days for safety review; reports keep their own copy |
| Rate-limit bypass by many accounts | Same per-account limits and confirmation; new accounts already limited by sign-up rules |
| Bulk changes used to spam hashtags | Same hashtag checks; at most 50 videos a call; at most 5 hashtags on any video (owner, 2026-12-11), checked for every video before anything changes |

## Safety risk assessment (S1): replies and mentions (owner, 2026-12-09, `registers/video.v1.json` comments.threads, replies, mentions)

- **Server rules:** `video.commented` takes `parent`; a reply joins the top comment's thread (`parent_id`) and answers its writer (`reply_to`); refused across a block either way. Every @username in a comment or an edit is checked: blocked either way → refused; the person replied to → allowed; anyone else only with a keep-up either way. The refusal never says whether a block exists. Removing a top comment with replies keeps it as `removed` with no words.

| Risk | What stops it |
| --- | --- |
| Reply used to reach someone who blocked you | Refused on the server, same "not available" words as a missing comment |
| Mention spam | Keep-up either way needed for a new @; same blocked-word and contact checks as every comment |

## Comments newest first and @ highlights (owner, 2026-12-11)

- `GET /v1/videos/:id/comments` lists newest first (at most 500); the app reads each thread's replies in the order written.
- `POST /v1/videos/:id/mentions` `{ names, replyTo? }` answers which of up to 20 typed @usernames would reach someone from this video's comments, with the same rule as `video.commented` (blocked either way never; the person replied to always; anyone else with a keep-up either way). It never says why a name is left out, so it can't reveal a block.
- No public comment count (owner, 2026-12-11: "No public numerical comment counts", replacing the earlier public `commentCount`): sets carry the YuhComment word in `engagement` instead (see Public engagement levels). Reactions, shares, saves and views stay private (L23).
- `comment.reacted` (outbox op, subject = your own user id) `{ comment, kind | null }`: a private reaction from the video list on someone else's shown comment; refused on your own, across a block, or on a comment you can't see (`notFound`); `null` takes it back. `GET …/comments` adds `reaction` (your own) on other people's comments and `reactions: { total, kinds } | null` on yours, from 5 (`comments.reactions` in `registers/video.v1.json`, migration `039_comment_reactions`).
- Comment media (`comments.attachments`, migration `040_comment_media`): `POST /v1/videos/:id/comment-media/photos|audio|video` (no voice notes since 2026-12-18) uploads one file for a comment the writer may post (photos as `kind: comment` through `uploadPicture`; voice stored shown; video `checking` until `checkVideos` passes it) and answers its id. `video.commented` takes `attachment: { kind: photo|voice|video|sticker, id }`; a comment needs words or an attachment. Files must be the writer's own, for that video, not already used. `GET …/comment-media/{photos,voice,video}/:mediaId` serves a file to its writer, or to others only when shown, in a comment they can read and never across a block. `GET …/comments` adds `attachment` (`{ kind, id, status, mine, seconds?, aspect?, loudness? }` or a sticker id). Removing the comment or deleting the video deletes the file; uploads never sent are deleted after 24 hours (`sweepUnsentCommentMedia`); the 90-day turn rule does not apply.

## Safety risk assessment (S1): notifications and YuhShi turn rules (owner, 2026-12-09, `registers/notifications.v1.json`, `registers/edits.v1.json` turns)

- **Server rules:** `notify()` checks the person's switch and blocks both ways before writing; kinds reply, mention, turn, stamp, comments-waiting; held comments notify only once approved; a block deletes notifications between the two; `sweepNotifications` deletes after 90 days (hourly). Turns: `POST /v1/exchanges/:id/opened` marks the other person's turns opened; `POST /v1/exchanges/:id/turns/:step` edits words (until opened, 15 minutes, 5 edits) or removes for everyone (24 hours, never once the writer or this YuhShi is reported, never after it finishes); the earlier words go to `word_versions` (kind `turn`, 30 days). A removed turn still counts as the step.

| Risk | What stops it |
| --- | --- |
| Notification flooding | One row per thing, grouped; only five kinds, all about people |
| Evidence removed | Reported or finished turns can't be removed; earlier words kept 30 days |

## Safety risk assessment (S1): web addresses, @mentions and Except… (owner, 2026-12-09, `registers/addresses.v1.json` items)

- **Server rules:** each video gets a random code (secure generator, 8 of 31 characters, checked free and against blocked words, growing to 9 past 1% of the space); `GET /v1/public/items/:kind/:code` gives only the title and the creator's names for public videos, "private" for anything else, 410 once deleted or removed (YuhYarns after 24 hours); `GET /v1/public/people/:name` gives only the name people see and the username, and `moved` for old handles. `linkable()` maps @handles to people only when neither has blocked the other. `except_ids` keeps a video from the people the creator chose, in every lookup and every set. The text check no longer mistakes "thanks @ana.souza" for an email address.

| Risk | What stops it |
| --- | --- |
| Guessing addresses to find private videos | Random codes from a 853-billion space; private videos answer only "private" |
| Offensive codes | Blocked-word list in every launch language |
| Old handles taken over to impersonate | Previous usernames stay held by their owner and redirect to the current one |

## Safety risk assessment (S1): YuhHop and gender-based matching (owner, 2026-12-09, `registers/now.v1.json`)

- **What it does:** `/v1/now` (status), `/v1/now/queue` (match: different countries, both sides' gender choices met, language exchange, never blocked or reported either way, not the same pair within 7 days), `/v1/now/relay` (10-minute TURN password, relay only), `/v1/now/call` and `/v1/now/calls/:id/signal|ready|next|end|report|block`, `/v1/me/gender`; job `sweepNowEvidence` (daily).
- **Data:** `users.gender` (self-described, optional), `users.pass_plan`; `now_queue` (dropped after 30 seconds without a check); `now_calls` (who, when, how it ended; never the picture or sound); `now_signals` (connection messages, deleted when taken or when the call ends); `now_evidence` (up to 10 small still frames on Report, in file storage under `safety/now/`, deleted after 90 days unless a case holds them).

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| An internet address leaking through connection messages | Members | Only `typ relay` candidates are passed on; the relay secret stays in the vault |
| Gender exposed through the API | Members | Returned only to the person themselves; never in call views, people lookups, events or logs |
| Paid matching against someone's wishes | Members | Both sides' preferences checked on every match; a locked preference falls back to Anyone |
| Launch before safety is ready | Everyone | Live servers refuse matching in a country until every launch-bar item is true and the country is listed |
| Evidence kept too long | Reported members | 90 days, then deleted by the daily job unless a decision still needs it |
| One-tap start skipping the safety introduction (Live direct start, 2026-12-10) | New members | The YuhHop page with the safety points and choices is shown in full the first time; one tap starts matching only after that, and the server still checks age, country, limits and both sides' choices on every match |

## Report from content (owner, 2026-12-11)

- **What it does:** `report.filed` takes `from: { kind: 'post' | 'exchange', id }` when a report is made from a video or a YuhShi. The person named must be taking part (`takingPart`, `registers/safety.v1.json` `fromContent`): a video's creator or anyone with a comment showing on it (waiting ones count for the creator), a YuhShi's two people. Otherwise the op fails with `notTakingPart` and points to Report someone in Safety. Reporting the video itself (`subjectKind: 'post'`) names only its creator. `GET /v1/videos/:id/taking-part?username=` answers `{ taking }` for the form, with the same answer for unknown names. Migration `038_report_from` keeps `from_kind` and `from_id`; the staff queue returns them as `from`.
- **Safety risk assessment:** in `apps/app/README.md` ("Report on content asks who").

## Public engagement levels (owner, 2026-12-11, `registers/video.v1.json` engagement)

- **What it does:** every hour `engagementSweep` counts, for each posted video, the different age-checked people who watched (`video_posts.viewers`, migration `041_engagement_levels`; kept when someone clears their history), watched in the last 30 days, reacted, wrote YuhComments and replied, and how many shown YuhComments were reported. It compares each video with similar ones (same format, YuhTopic and age band), turns the counts into a word for YuhLike, YuhComment and YuhDate and a mineral for YuhViews (`@yuhshi/registers/engagement`), and keeps them in `video_engagement` with the 7-day settle (a level rises at once and falls only after 7 days below). Sets, `GET /v1/people/:id/videos` and `GET /v1/me/videos` add `engagement: { like, comment, date, mineral }`: ids only, never a number. `GET /v1/me/videos` adds `totals.commentPeople` (from 5) and counts `totals.views` from `viewers`.
- **Data:** one integer per video and one small row of level ids per video; never who.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Levels used to rank or shame creators | Creators | Words and minerals describe one video's reach, never a person; never in sets' order, search, #tags, Keep ups or notifications; the comparison with other videos is never shown |
| Picking out who watched or reacted | Viewers | Nothing shows for fewer than 5 people; only ids go out; never who |
| Inflated levels by fake or blocked accounts | Creators, viewers | Only age-checked people count, each once; the creator and anyone blocked either way never count; more than 10% reported YuhComments caps the YuhComment word at level 2 |
| Levels flickering up and down | Creators | Rises at once, falls only after 7 days below |
