# @yuhshi/app

The YuhShi app (W3): one codebase (Expo SDK 58, React Native 0.88, react-native-web) for Android, iOS, Lite and the web app at app.yuhshi.com.

## What is in it

- **Five tabs** from `registers/navigation.v1.json` (World, Discover, YuhShi, Phrasebook, Profile), each with its own history. Every screen has an address on the web and a parent chain, so Back, reload and shared links always work. Unknown addresses show "We can't find that page" with Back and Go to Home.
- **Sign-in** in the ways-in register's order: email link, username, passkey (web), then Google, Microsoft and Apple where they are connected for the person's country. "Last used" beside the last way. Results of outside sign-in in plain words. Signed-in addresses opened while signed out come back after sign-in.
- **Settings**: language and country (currency follows the country only), display (theme, Lite mode, media on slow connections), security (devices, sign out everywhere, ways in, passkeys), storage (what is kept on the device against the register's budgets, every waiting change with its status) and sign out.
- **Offline first** with `@yuhshi/sync`: IndexedDB on the web, SQLite on phones and Lite. The app opens signed in with no connection. Work kept locked on a shared phone is sealed with its owner's key from YuhShi (`GET /v1/me/lock-key`), held only in memory.
- **Words** from `@yuhshi/i18n`. Arabic is a draft for right-to-left checks and shows only in preview builds until it passes the full translation testing (11 checks; no native-speaker review).

## Commands

```sh
pnpm start                     # Expo dev server (Android, iOS, web)
pnpm test                      # app tests (jsdom + react-native-web)
pnpm build                     # web export to dist/
EXPO_PUBLIC_PREVIEW=1 pnpm build && python3 checks/l20.py /tmp/l20   # L20 screen checks
```

`checks/l20.py` serves the web export with a fake API and checks every screen and state at 360, 390, 768 and 1280 px, light and dark, Arabic, 200% text, reduced motion and keyboard only, for console errors, sideways scrolling and cut-off text.

## Settings for phones

- `EXPO_PUBLIC_API_ORIGIN`: API address for phone builds (default `https://app.yuhshi.com`).
- `EXPO_PUBLIC_PREVIEW=1`: preview builds also offer language packs still being reviewed.

## Look: Hybrid Premium Layout V1 (owner, 2026-12-08)

Two moods, one language. Clean mode (Home, Keep ups, Profile, Settings): titled sections are cards on the soft canvas (`background.canvas`, `elevation.card`). Immersive mode (Watch, live, exchanges, camera and editors): the stage (`cinema.background`, Universe Night in dark), solid glass with Data Saver on and on Lite. Taps press in (`pressStyle`), and the change between moods is eased over 280 ms (`moodStyle`), none of it with reduced motion. Flags are YuhShi's own (`Flag` in `@yuhshi/ui`).

## Safety risk assessment (S1): one search rule (owner, 2026-12-11)

Rule "search" (CLAUDE.md rule 27): every search field (drop-down searches of languages and places, Search, Countries, Create's country sheet and the staff console's country and partner filters) finds things with `findMatches` in `@yuhshi/registers/find`: names that start with what was typed first, then, from two letters, other words of the name, other names (English or native) and an exact code. Never letters from the middle of a word.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Choosing the wrong country or language because a list full of unrelated names was shown | Members, staff switching partners on by country | Only names whose words start with what was typed are shown, names that start with it first |
| Something hard to find after the change (a name known by another word, a native or English name) | Members | From two letters other words of the name, English and native names and exact codes still find it, listed after |
| Different results on different phones | Members | Case and accents are folded without the device's locale, so Turkish or other locales give the same results |
| Search revealing people or private items | Members | None changed: these searches cover screens, places, languages and partners only; people search does not exist yet |

## Safety risk assessment (S1): Home (Hybrid Premium Layout V1, 2026-12-08)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Home showing someone's details to others | Members | Home is only ever seen by its owner; partners appear by display name and country only, never real names, usernames of strangers or locations |
| A passport count turning into pressure or ranking | Members | "N of 195 countries" is shown only to the owner, with no levels, percentages, streaks or comparisons; every country's flag the same size and shape |
| Invented content on an empty Home | Members | Empty parts say what comes next ("Your first stamp comes with your first YuhShi"); nothing is made up and no sample people are shown |
| Keep ups list seen over a shoulder | Members | The list stays private to its owner (as on Keep ups) and Quick hide covers Home like every screen |
| A flag standing in for a name, or a contested flag | Members, every country | Flags are decorative and always beside the country's written name; one set for all 195 countries from a single source (flag-icons, MIT) |

## Safety risk assessment (S1): Get help now and Age check (W4.4)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A wrong or dead crisis number in a crisis | Anyone reaching out, or worried about someone | Numbers only from `registers/crisis.v1.json`, each checked against the government, the service or its network with the page and date; the register test fails if a source or date is missing; a country cannot open while its entry is missing or older than 180 days |
| Help is out of reach when it matters | People without a connection, or not signed in | The register ships in the app (works offline); Get help now is one tap from Settings > Safety, from the sign-in page and from Report someone when self-harm or threats are chosen |
| Emergency services are delayed by a helpline | People in immediate danger | The emergency number is always shown first, with a Call button, before any helpline |
| Call costs stop someone calling | People with little credit | Each number says Free or Normal call rates, as its source states; free numbers listed first |
| Opening help is seen or used against someone | People in crisis, and people on shared or watched phones | Opening the screen is never logged, counted or sent; calls and messages go straight from the phone; Quick hide works on this screen |
| Numbers shown for a country YuhShi hasn't checked | People in countries without an entry | No guessed numbers: the screen says so, tells them to call their local emergency number and links an independent helpline directory |
| An age check keeps sensitive data | Every member | Only adult yes, method and date are kept; no birth date, ID or face picture reaches YuhShi; nothing at all is kept about a check that does not pass |
| A device fakes a passed age check | Members, especially anyone under 18 | Only the server writes `age.check_passed` after the partner's answer; devices that send it are refused (`forbidden`) |
| Returning from the partner lands on a missing page | Members finishing the check | The partner returns people to the app's Age check screen (app.yuhshi.com/settings/age-check), which finishes the check |

## Safety risk assessment (S1): Picture and YuhShi avatar (L26, W3)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A photo gives away where someone lives | Members | The phone crops, shrinks and re-encodes the photo (`expo-image-manipulator`), which drops location and device data; the server removes any left and checks it before anyone else sees it |
| A photo reaches people the member didn't choose | Members | "Who can see your photo" on the same screen (connected by default, everyone, only me); others see the avatar or initials; blocked people see nothing |
| Pressure to pay or show status through avatars | Everyone | Every part is free and from `registers/avatars.v1.json`; no ranks, badges, frames, counts, gift-earned or paid parts (test) |
| Avatars that copy the YuhShi logo or real people | Members, YuhShi's brand | Only YuhShi's own shapes: leaf-wings (never the logo's three wings or emblem), no faces, skin tones or bodies (register `never`) |
| Losing work offline | Members on weak connections | The choice and avatar are saved on the phone and sent through the outbox; a photo needs a connection and says so honestly |
| Heavy downloads on Lite | Members with little data | Avatars are under 2 KB vectors drawn on the phone (tested for all 5,184 combinations), flat on Lite; photos 256 px on Lite |

## Safety risk assessment (S1): Cover photo and YuhShi cover (L26, W3)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A cover photo shows a home, street sign, school or plate | Members, especially young members | Cropped to 3:1, shrunk and re-encoded on the phone (no location or device data); YuhShi's own scan checks it before anyone else sees it, and refused photos say why (for example contact details) |
| A cover photo reaches people the member didn't choose | Members | "Who can see your cover photo" on the Cover screen (connected by default, everyone, only me); everyone else sees the YuhShi cover or the plain cover; blocked people see nothing |
| Covers used for contact details, ads or links off YuhShi | Members, YuhShi | The same picture rules as profile photos (`registers/photos.v1.json`, kind `cover`): contact details and off-platform links are refused |
| Pressure to pay or show status through covers | Everyone | Every cover part is free and from `registers/avatars.v1.json` `cover`; no paid, ranked or gift-earned covers (test) |
| Losing work offline | Members on weak connections | The cover choice and YuhShi cover save on the phone and go through the outbox (`profile.cover_set`); a cover photo needs a connection and says so honestly |
| Heavy downloads on Lite | Members with little data | YuhShi covers are under 2 KB vectors drawn on the phone (all 288 combinations tested), flat on Lite; cover photos 600 px wide on Lite and load only when a profile is opened |

## Safety risk assessment (S1): Copyright, trademark and brand notices, and shared phones (W4, G6)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| False or bad-faith notices used to silence a member | Members | Every notice needs a name, email, good-faith and accuracy statements and a signature (`registers/cases.v1.json` `needs`); a person decides, never a machine; the photo is withheld, not deleted, and the member can send a counter-notice from "Decisions about me"; it comes back after 10 business days unless the claimant goes to court; repeated false notices are visible to reviewers |
| Notice forms used to find out whether an account or photo exists | Members | The answer is the same whether or not the place named exists; five notices per email address a day |
| A claimant learns more about a member than needed | Members | The claimant sees only the case number and outcome; a member's name and email go to the claimant only when the member agrees in their counter-notice |
| A rights holder without an account can't reach anyone | Rights holders | The form is open from the sign-in page, and copyright@ and lawenforcement@ mail turns into cases |
| Someone signs in on a shared phone and the next person sees their account | Members on shared or borrowed phones | "Whose phone is this?" on sign-in; a shared phone gets a 12-hour session that ends when the browser closes, and the way in is not remembered; the choice is asked again each time |
| Losing a notice offline | Rights holders and members | Notices need a connection and say so; nothing is sent or kept half-done |

## Safety risk assessment (S1): Save to phone (L27, W6.3)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Someone saves another member's photo without their say | Members | The person who sent a photo decides, per photo, whether the other person may save it (off by default) and can change it later; the screen says files already saved can't be pulled back |
| Saved files reveal location or identity | Members | The saved file is drawn fresh from YuhShi's rebuilt copy (no location, device or account data); only a visible @username, which is the creator's own |
| Reposting as someone else's | Creators | The still Orbit Mark and @username are on by default; only a person's own photo can go without them |
| Gallery access abused | Members | Add-only permission on phones (YuhShi never reads the gallery to save); the capture lives in the cache only until it is in the gallery |

## Safety risk assessment (S1): the photo editor (L27, W6.3)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Filters that lighten skin or treat skin tones differently | Everyone, especially people with darker skin | Every YuhShi filter is tested in CI on the ten Monk skin tones: never lightens skin by more than 0.08 in perceived lightness, and the change across tones stays within 0.08; no face or body reshaping exists |
| Edits used to get around safety checks (text with contact details, hidden content) | Members | The finished picture is a fresh JPEG that goes through the same intake and YuhShi's own scan, including the text check, before anyone else sees it |
| Fakes of real people | Members | No face swap, morphing or AI changes to people; effects are visual styles only |
| Exposing faces, plates or screens | Members and bystanders | Blur areas (pixelated so they can't be read back); the original on the phone is never changed or sent |
| Hard to use for some people | People using screen readers, keyboards, large text or right-to-left languages | Every control is a labelled button (no drag-only gestures), with Undo and Redo, "See original" as a button as well as hold, checked at 200% text and in Arabic |

## Safety risk assessment (S1): video and sign-language turns in the app (L27, W6.4)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A video seen before it is checked | Members | The other person sees "A video is on its way" until YuhShi's frame scan shows it; the player is only made once it is shown; the sender sees their own while it is checked, with words saying the other person can't yet |
| Heavy uploads on slow or paid data | Members on Lite and mobile data | Videos are made smaller on the phone (720p on Lite, at most 1080p); the size is said before sending; anything over 3 minutes or 32 MB is stopped on the phone with the reason; uploads need a connection and say so offline |
| Videos playing by surprise | Members, people nearby | Nothing plays by itself or loops; the person presses play; full-screen and sound controls are the device's own |
| Sign language missed | Deaf and hard-of-hearing members | The sender can mark a video as sign language; the other person sees "In sign language" in words, also read by screen readers, before and after it is checked |
| Layout breaking at large text or right to left | Members using 200% text or Arabic | The player takes the video's own shape and never grows taller than 480 points; every new state is in `checks/l20.py` (sending, added, checking, shown, signed) |

## Safety risk assessment (S1): the video editor and saving videos (L27, L22, W6.4)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Editing around the safety check | Members | The edited video is a fresh file and goes through the same server intake and frame scan as any video turn; nothing is sent until "Use this video" |
| Hidden data in the result | Members | Every frame is painted again and encoded fresh, and the MP4 is written new; nothing from the original file is copied, so no location, device or account data can be in it (sending and saving alike) |
| A saved video passed off as someone else's, or without consent | Members | Saved videos always carry the moving Orbit Mark with the creator's @username and the end card; the mark can't be switched off on videos; another member's video is offered for saving only when they allowed it for that turn |
| Fakes of people | Members, the public | The editor only cuts, orders, changes speed, colours the whole picture, adds text and keeps or mutes sound: no face or body reshaping, face swap, voice cloning or changing what someone said |
| Unfair filters | Members with darker skin | Video uses the same filters as photos, tested in CI on the ten Monk skin tones; nothing lightens skin |
| Motion that bothers people | Members sensitive to motion | With reduced motion set on the device, the mark fades in and stays still: no glide, breath or trail. The editor never plays by itself |
| Large text or right to left breaking the editor | Members using 200% text or Arabic | Every control is a labelled button; the preview takes at most half the screen's height; every editor state is in `checks/l20.py` |
| A heavy page for everyone | Members on Lite and slow data | The editor and the encoder load only when a video is edited or saved, never with the screen |
| Phones without the encoder yet | Members on phone builds | Until the YuhShi encoder module runs on real devices, phones send the video as chosen and the Save button is not shown, so there is no dead end |

## Safety risk assessment (S1): trim, crop and sound in the video editor (L27, owner 2026-12-09, built 2026-12-15 in #188)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Copyrighted music in a sound file from the phone | Rights holders, members | Picking a file asks the person to confirm it is theirs or that they may use it; the Community Guidelines and Terms say so; the existing report and takedown flow; the copyright check (B12) when it is built |
| YuhShi's library tracks taken out and sold alone | CruxOmni | Tracks are YuhShi's own and licensed only for content made on YuhShi; the Terms forbid extracting or selling them alone (YuhMarket included) |
| A voice-over used to mislead | The public, people in the video | Covered by the existing fakes rules; YuhShi never alters or clones voices (L27's never list); the voice-over is recorded live by the person only |
| The microphone or a sound file used beyond the edit | Members | The microphone is on only while recording a voice-over, with the system indicator; a chosen sound file is mixed on the device and never uploaded on its own (Privacy Policy) |
| Loud mixes hurting ears | Members, viewers | Each volume stops at 200% with a soft limiter above 0.9, and Even volume levels every posted video; library tracks sit at -16 LUFS |
| Crop used to hide context | Viewers | Crop never upscales and keeps the whole video's safety intake and frame scan; the edited file is checked like any new upload |
| Drag-only controls shutting people out | Members without touch, screen reader users | Every handle and the crop frame are sliders for the keyboard and screen readers, with Zoom, Across and Down sliders where there is no touch (rule 19) |
| Large text or right to left breaking the editor | Members using 200% text or Arabic | The six new states are in `checks/l20.py`: full matrix 0 problems (2026-12-15) |
| Joining clips on the device leaking or keeping data | Members | Clips are joined in the phone's memory into one new MP4 (picture copied, sound re-encoded); nothing extra is stored or sent, and the joined video goes through the same intake and frame scan as any upload |
| Discover's sections showing someone who didn't agree to be seen (YuhConnect, YuhInvites) | Members | YuhConnect lists only people with a Mutual Yes, both ways, and never anyone blocked either way (the server's own query). YuhInvites shows only exchanges someone asked you to. Nothing is counted or ranked for others. Leaving YuhConnect stays silent for the other person. |
| YuhMeet used to find, contact or pressure strangers | Members, especially women and people from minority groups | Off until a person chooses to be shown; age-checked adults only; never the real name, address or exact place; never anyone blocked either way, restricted or frozen; an ask is one YuhShi invitation the other can pass on silently, within the existing open-exchange limit; intros can't carry phone numbers, addresses, other apps or payment details; every card has Report, with Also block them on by default (reports from YuhMeet reach only someone shown there). No counts or rankings. |
| YuhSpotlight showing someone's video without their yes, or becoming a popularity contest | Creators, viewers | Staff choose with a written reason; the creator is asked and it shows only after their yes, only if the video is public, and they can take it out at any time; never paid, never counted or ranked. |
| YuhMissions turning into country rankings or streak pressure | Members | One mission system with no streaks, no country-versus-country rankings and nothing counted for others; taking part is posting on the mission's YuhTopic, checked like any post. |
| A YuhAtlas page taking a side on a disputed place, or treating small places as lesser | The public, people from those places | Every place uses the same page template with the neutral names and classification of the shared places register (sensitive entries reviewed by counsel); the overview shows only register facts (languages, money, local time), never members, size or rankings. |
| YuhRoots content stereotyping a culture | People from that culture | Plays only real members' videos on the area's YuhTopics, checked like every post under the Community Guidelines (no stereotypes; sacred things only with the community's consent); Report on every video. |
| YuhDiscoveries favouring some places | Everyone | A fresh handful each day from a hash of the day, the person and the place: every undiscovered place has the same chance; never popularity, size or members. The person's own YuhPassport stays private. |
| Turning, mirroring or cropping a video so a face, name or sign that was hidden comes into view, or the picture is saved too small to read a safety notice | Members, people in the video | Turn and Flip only change how the same picture is shown; nothing outside the recording can appear. The panel shows the exact size it saves at and says when that is below HD, so nobody posts a blur by surprise. Posted videos go through the same checks as any other. The snap tap respects reduced motion and is silent where there is no vibration. | Low |
| Trimming frame by frame to cut out a moment that changes what a video means (a reply, a warning, a correction) | The public, people in the video | Trimming was already possible to a tenth of a second; frame steps, zoom and snapping only make it exact. Posted videos go through the same checks and Report as any other, and the fakes rules cover misleading edits. The sound wave is worked out from the video's own sound in the phone's memory and never stored or sent. | Low |

## Safety risk assessment (S1): YuhGo and YuhCheck (owner 2026-12-08, MVP2 6.6; built 2026-12-16)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Unwanted calls or calls used to pressure someone | Members | YuhGo rings only between people who keep up with each other, both ways; never across a block either way; both age-checked; it rings for 30 seconds and stops ("didn't answer"); Decline is one tap and says nothing to the caller beyond "can't talk right now". |
| A call going badly with no quick way out | Members | Leave, Report and Block are always one tap away, plus Mic, Camera and Sound beside your picture (MVP2 10.3). Report ends the call, keeps only the last seconds of the other picture, and can block too, as in YuhHop. |
| YuhCheck mistaken for a safety tool, or covering safety controls | Members | It is only a check-in (MVP2: "not a safety mechanism"). It sits between the top bar and the bottom tools and never covers Leave, Report, Block, Mic, Camera, Sound or Next (checked in `checks/l20.py`); it never makes a sound, goes after 10 seconds, never stacks, and waits while a sheet, a softened start, ringing or a break is open. |
| Pressure to stay ("Marathon", "Still Rolling") or to end | Members | Yes is always the first choice and ends nothing; leaving is never behind YuhCheck. No streaks, counts or rewards for long calls. |
| Wrap Up in 5 Minutes used to cut someone off | Members | It is only a quiet countdown both sides see (from 60 minutes on); nothing ends when it runs out, and either person can still end the call or keep going (owner, 2026-12-16). |
| A short break showing a frozen picture or keeping the microphone on | Members | Take a Break turns your camera and microphone off on your phone; the other side sees only "is taking a short break". |
| Gifts or money in a private two-person call | Members | No gifts in a two-person YuhGo (owner, 2026-12-08). |
| Free's daily video limit cutting a call off | Members on Free | Only the video stops after 60 minutes a day; the call goes on with sound, with a plain note. |
| Recording or posting a call | Members | Nothing is recorded. YuhDrop & End and Save for Later stay hidden until recording together and planning calls are built. |
| Large text or right to left breaking the call | Members using 200% text or Arabic | The eleven new states are in `checks/l20.py` (full matrix). |

## Safety risk assessment (S1): G-YuhGo group calls (owner 2026-12-16: "Own LiveKit server (Recommended)")

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Being pulled into a group with strangers or someone you blocked | Members | Only the host's mutual Keep ups (both ways, age-checked) can be rung; never two people with a block between them, in either direction, and the host is not told who blocked whom; each person answers or declines on their own; it rings for 30 seconds. |
| Seeing where people are from their internet address | Members | Every picture and sound goes through YuhShi's own group server (LiveKit, Apache-2.0); phones never connect to each other, so nobody sees anyone's address. Passes to the server last 10 minutes and are given only to people in the room right now. |
| Someone staying in the room after leaving, blocking or being blocked | Members | Leave, Block and Report take the person out on the server too (the group server is told to remove them) and they get no new pass; Block or Report takes you out at once, so you are never in a call together again. |
| A host using the room to pressure people | Members | Every member can Leave, Report or Block in one tap, whatever the host does; the host can't mute, remove, record or keep anyone; when the host leaves the first person who joined becomes host; the room ends when fewer than 2 are left. |
| Someone made bigger or ranked | Members | Every picture is the same size (equal presence); only a ring shows who is speaking; Grid or Overlay changes only your own screen; no counts or ranks. |
| Members seeing who said no | Members | Only the host sees who declined or didn't answer; members see who is in and who is still being rung. |
| Evidence and recording | Members | Nothing is recorded. Report sends only the last 10 seconds of the reported person's picture, kept in memory on your phone until then, as in YuhHop. |
| YuhCheck in a group | Members | The host and each member get their own quiet check-ins; a member's answer never ends the room; Wrap Up in 5 Minutes is the host's, a countdown everyone sees that ends nothing. |
| Free video running out | Members on Free | Group video counts toward the same 60 minutes a day; after that only video stops, sound goes on. |
| Many people on a small screen or at 200% text | Members using large text, small phones, Arabic | Pictures never get smaller than 72 points across; when they can't all fit, their space scrolls and Leave, Mic, Camera, Sound, Report, Block and Layout stay on the screen (`checks/l20.py`, eight group states, full matrix). |

## Safety risk assessment (S1): YuhEvents (MVP2; owner 2026-12-16: "Event room", "Free events first", "Any adult, 100; Extras 1,000")

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Children in live rooms with strangers | Young people | Hosting, going and coming into the room need the age check (adults only). |
| Being seen or heard without meaning to | Audience members | The audience only receives: their camera and microphone are never asked for. Going on stage needs the host's invitation and the person's own yes, said before anything turns on. The server gives a speaking pass only to people on stage. |
| A speaker or host behaving badly | Audience, speakers | Report and Block are always on the screen and take you out of the room at once. Report keeps only the last 10 seconds of that person's picture. The host can move a speaker back to the audience or take anyone out, and the group server removes them too. |
| A host using events to gather or pressure people | Members | Events are online only and never in search engines. "Keep ups only" (the default) shows an event only to mutual Keep ups. Blocked people never see each other's events. Nobody but the host sees who or how many are going, and the host sees numbers only, never a list of the audience. |
| Popularity and ranking | Members | No public counts, no ranking of events or hosts; "Full" is said in words. |
| Internet addresses | Members | Everything goes through YuhShi's own group server; nobody connects to anyone else directly. |
| Spam events | Members | At most 10 upcoming events per host. Each event can be reported, and a report can block the host. |
| Time confusion | Members everywhere | Times are kept exactly and shown in each person's own time zone, with the zone named; a changed time or a cancellation tells everyone going. |
| Small screens and large text | Members using 200% text, small phones, Arabic | The stage keeps 72-point pictures and scrolls; the invitation stays compact so both answers stay in view; every control stays on screen (`checks/l20.py`, nine event states, full matrix). |

## Safety risk assessment (S1): YuhSpace (MVP2 5.5; owner 2026-12-16: "Two parts", "Any adult, up to 5", "Age-checked adults", "No member limit"; part 2: "Channels", "Drop-in live rooms", "Hosts and above")

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Children in adult communities | Young people | Creating and joining a space need the age check (adults only). |
| Hidden groups used to gather or pressure people | Members | Invitation-only spaces are hidden from everyone but members and invitees, and only moderators invite, only people who keep up with them both ways, never across a block. Anyone who can see a space can report it to YuhShi's safety team. |
| Being exposed by membership | Members | Only a space's own members see who belongs; restricted content is never shown on public profiles (MVP2 line 773); there are no member counts. |
| Harassment inside a space | Members | Blocked people never see each other's posts, discussions or replies. Every post, discussion and reply can be reported; moderators hide, close and remove people below their own role, and can stop someone coming back. |
| Moderators misusing power | Members | Roles are given only downwards; only the owner hands on ownership and the founder role is never given. Moderators see what was reported, never who reported it. YuhShi's safety team reviews every report whatever the space decides. |
| Spam spaces | Members | At most 5 spaces per founder; reports reach the safety team. |
| Popularity and ranking | Members | No public counts of members, posts or replies; spaces are listed newest first, never ranked. |
| Live rooms with strangers in a community | Members | Part 2: rooms only for a space's own age-checked members; whoever opened the room and the moderators decide who speaks; listeners are never seen or heard and their camera and microphone are never asked for; going on stage needs an invitation and the person's own yes. Report (with the last 10 seconds of that person's picture) and Block are always on screen and take you out at once. Rooms are never recorded and never made public. |
| Chat used to harass or spam | Members | Chat follows the space's posting rule; blocked people never see each other's messages; any message can be reported; moderators hide messages; channels only by moderators, at most 10 besides General. No read receipts or counts. |
| Forgotten open rooms | Members | A room closes when its opener or a moderator closes it, when the last person leaves, or after 5 minutes with nobody in it. |
| Small screens and large text | Members using 200% text, small phones, Arabic | Sections and channels open from drop-downs; every tool opens in a sheet; people's own words keep their own direction; the room uses the event stage's compact layout (`checks/l20.py`, twenty YuhSpace states, full matrix). |

## Safety risk assessment (S1): YuhKin (MVP2; owner 2026-12-16: "YuhShi's list + proposals", "Discover › YuhInterests", "Feed + linked spaces and events")

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Children in worldwide groups | Young people | Joining, posting and proposing need the age check (adults only). |
| Harmful or misleading groups | Members | Only YuhShi creates the core groups; members' proposals open only after YuhShi's content team approves them, and a decline says why. Safety staff can remove a members' group at any time; its linked spaces are unlinked. |
| Harassment in a worldwide feed | Members | Every post can be reported to YuhShi's safety team, which hides posts; blocked people never see each other's posts; your own posts can be deleted. |
| Private spaces exposed through a group | Members | A group never lists invitation-only spaces or a space's own events; only public YuhEvents show. |
| Popularity and ranking | Members | No member counts, no ranking of groups or posts; members' groups are listed by name. |
| Small screens and large text | Members using 200% text, small phones, Arabic | Group pages use the standard rows and the docked writing bar; people's words keep their own direction (`checks/l20.py`, three YuhKin states; console YuhKin tab). |

## Safety risk assessment (S1): YuhPoints and YuhWallet (MVP2 section 9; owner 2026-12-16)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Paying people to keep scrolling | Everyone | No points for watching (owner: "Drop watch points"); the sets that end stay as they are. |
| Streak pressure | Everyone, especially people who need breaks | No streaks; the weekly bonus comes from any 3 days in a week and a missed day or week costs nothing. |
| Bots and farms | YuhShi, honest members | Earning needs the age check; each thing earns once (the ledger refuses a repeat for the same call, video, person or report); daily and monthly caps; earned points are spending only, so farming never turns into money. |
| YuhShi paying out of its own pocket | YuhShi | Only points from a gift someone paid money for can be cashed out (Master Blueprint 25); every line keeps its source. |
| False reports to earn points | Reported members | Only reports YuhShi's safety team confirms earn, at most 5 a month, spending only. |
| Exposing someone's money | Members | YuhWallet is shown only to its owner; no balances, ranks or totals anywhere public. |
| Small screens and large text | Members using 200% text, small phones, Arabic | Standard rows and cards (`checks/l20.py`, three wallet states). |

## Safety risk assessment (S1): Send YuhGift with YuhPoints, the receiver's choice and cash-out (owner 2026-12-16)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Pressure to give, or paid intimacy | Members in calls | Never in two-person YuhGo or YuhHop, chats, messages or games; only on other people's videos and in G-YuhGo. No totals, values, rankings or leaderboards; the call shows only who sent what, for the one prompt timing. Self-pause and new-account limits still apply. |
| Overspending | Givers | From $20 a gift asks once more ("Send for 20,000 YuhPoints?"); the new-account limit of $50 to one person a day; the self-pause; activity points are spent first so bought points last longer. |
| Laundering or farming points into cash | YuhShi, honest members | What reaches the receiver keeps its source: points from activity stay spending only, only points that came from a real payment can be cashed out. A circle of gifts or a sudden spike is held for a person (never refused by a machine). |
| Gifts to someone who doesn't want them, or across a block | Receivers | Receiving is switched on by the receiver after the age check, both contacts and Confirm it's you; blocks either way stop every gift; restricted accounts neither give nor receive. |
| Room gifts reaching the wrong person | Hosts and speakers | The split is said before Send (half to the host, half to whoever is speaking, or all to the host); the server checks both are in the call. |
| Cash-out taken over by someone else | Receivers | Pro and above only, once a month, from $10, both contacts confirmed and Confirm it's you; paid by the licensed payout partner where the country's lawyer-confirmed convert switch is on. |
| Exposing what someone earns | Receivers | The giver never sees the receiver's share; staff see held gifts only with the safety role, and never decide on a gift they are part of. |
| Small screens and large text | Members using 200% text, small phones, Arabic | Shared sheet, Choice and Button (`checks/l20.py`: four gift states on a video, three in G-YuhGo, three wallet states; the console's held gifts). |

## Safety risk assessment (S1): Save to lists (2026-12-17, PR #223)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| A public list used to target someone | People whose videos are collected | It only shows what each viewer may already see; the public page shows only videos posted to Everyone; never across a block; it can be reported from the person card, and staff can make it private. |
| A list name used for contact details | Everyone | The same off-platform check as titles (no phone numbers, addresses, other apps or payment details). |
| Private viewing exposed | People who save videos | Watch later can never be public; lists are private by default; nothing reaches the creator and no public number grows; a list made private again stops answering at once. |
| Minors | Young people | A public list needs the age check. |
| Offline copies leaving the app | Creators | Watch later's offline copies are sealed with the account's key like every download, never a file on the phone, and removed at sign-out. |
| Small screens and large text | Members using 200% text, small phones, Arabic | `checks/l20.py`: discover-saved-later, settings-video-keep-undo and profile-list-settings; the list's address breaks only after a slash. |

## Safety risk assessment (S1): @mentions in a video's own words (2026-12-17)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Naming a stranger to pull them into a video, or to pile on someone | People named | The YuhComments rule: you can name someone only if one of you keeps up with the other; never across a block; the box says so before posting and the server refuses it anyway. |
| Finding out who blocked you | People who blocked someone | A blocked person and someone you don't keep up with get the same words ("only if one of you keeps up with the other"), so a block is never revealed. |
| Being told about a video you can't watch, or told again and again | People named | Told once, when the video is first posted (or when an edit first names them), and only if they can watch it: never someone left out with Except…, never Keep ups only when they aren't one; the notice can be turned off in Settings › Notifications. |
| A mention reaching someone through an old handle | People who changed their username | Links open only the current person and never across a block, as in YuhComments; notices go only to current usernames. |
| Small screens and large text | Members using 200% text, small phones, Arabic | `checks/l20.py`: the reason under the box with a long username (`create-text-mention`) and the video mention in Notifications. |

## Safety risk assessment (S1): missed YuhGo calls, passport stamps from calls, weak connections (open build list B6, 2026-12-17)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Repeated ringing used to pressure someone | People being called | YuhGo rings only between people who keep up with each other both ways; a missed call is one quiet row, never a sound of its own; never from someone blocked either way, and a block removes the ones already there; it can be turned off in Settings › Notifications and follows quiet hours. A declined call is not shown as missed. |
| Calls made only to collect stamps | Everyone | A stamp needs 3 minutes from the moment the call was really on (both clear in YuhHop, answered in YuhGo); once per country and kind; never after a Report or Block; never between people of the same country; never ranked or shown to others; worth nothing but the stamp. |
| Being moved to sound only without knowing why or against their wish | Both people in a call | Both phones show the same countdown and the reason (whose connection is weak) before anything changes, and screen readers say it; either person can choose Keep video during the countdown, and the call is then not switched again; the call never ends because of it; the person whose connection was weak brings video back with one tap. |
| The connection numbers saying something about where someone is | Both people | Measured only on the phone from the call's own numbers (loss, round trip, what can be sent); only "weak" or "not weak" is sent, and only for this call; nothing is kept. Calls still go through YuhShi's relay only. |
| Small screens and large text | Members using 200% text, small phones, Arabic | `checks/l20.py`: the countdown, sound only (yours and theirs) with Video again, the missed call in Notifications and the passport page; names and dates keep their own direction in Arabic. |

## Safety risk assessment (S1): text YuhYarns (MVP2 decision 5, owner 2026-12-16)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Words used to move people off YuhShi or to ask for money | Everyone | The same check as titles: no phone numbers, addresses, other apps or payment details; refused with the reason before posting. |
| Harmful words reaching many people at once | Everyone | Keep ups only by default; a new account's first 3 public ones are looked at by a person, who sees the words and card; Report and Block on every one, like any YuhYarn; gone after 24 hours. |
| Unreadable words | People with low vision, 200% text, small phones, Arabic | Only the brand colours, each with an ink that passes AA on every part of the card (tokens test); the words take the largest step of the type scale that fits and never break in the middle of a word; screen readers read the words. |
| A saved picture spreading without credit | Creators | Saving is the creator's choice (off by default) and the picture carries the YuhShi mark with their @username, like saved photos; no location or device data. |
| Small screens and large text | Members using 200% text, small phones, Arabic | `checks/l20.py`: writing (short and 500 characters), the post screen, the player (short and 500 characters) and My videos. |

## Safety risk assessment (S1): YuhGlints and YuhYarns in the app (L28, W6)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Endless watching | Viewers | Discover shows sets that end ("Video 3 of 20", then "You've seen this set" with four choices); nothing plays the next video; a new set only on a tap; no video tab |
| Unexpected data costs | Members on mobile data or slow connections | Data Saver for anyone who has not chosen; on mobile data a video waits for a tap with its size on the button; the smaller copy is used when there is one; Lite takes the smallest copy; the setting shows megabytes a minute for each choice |
| Sound in public or a shared room | Viewers | Videos start with sound everywhere (owner, 2026-12-10) and never loop; Even volume turns loud videos down, and the sound button and swipe down are one move away |
| Posting to everyone by mistake | Creators | No default for who can see a video: the post button explains what is missing until the person chooses; Everyone on YuhShi says it never reaches search engines or blocked people; visibility changes at any time |
| Being watched or ranked | Creators, viewers | Keep up with and reactions say they are private; totals show only from 5, never who; no counts on anyone's videos |
| Unwanted contact through comments | Members | Comments say they can't carry contact details and that a YuhShi is the way to talk; creators can turn comments off, limit them to connected people or approve each one; removing a comment is one tap |
| A removed video with no way forward | Creators | Your videos shows why in plain words and offers "Ask a person to look again" once |
| Offline confusion | Members on weak connections | Reactions, Keep up with, comments, visibility changes and deletes go through the outbox; watching and posting say plainly that they need a connection |
| Seeing a video you don't want | Viewers | Not interested, Fewer from this person and Report on every video |

## Safety risk assessment (S1): the YuhShi mark on saved and shared files (owner decisions 2026-12-02 and 2026-12-03)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| YuhShi content passed off as someone else's, or its source cropped away | Creators, YuhShi | Photos carry the full logo and @username in a corner plus a faint full logo (16%) across the middle; videos carry the full logo through the Sequential Signature (3 places a minute round the picture, resting about 10 to 20 seconds in each, fading between them) and the closing card; cropping a side or cutting the closing can't remove it |
| The mark hiding what matters in a photo | Creators | The middle logo is faint (16%) and drawn in the light or dark version for the picture under it; a person may switch both off only for a photo of only themselves saved to their own phone, never when sharing out |
| A loud sound at the end of every video | Viewers | The audio logo is matched to the video's own loudness, a little under it, and never louder than its mastered level |
| Motion sensitivity | Viewers | The mark never slides, bounces or rotates; it only fades; with reduced motion the closing animation fades in without moving |
| Rights in the audio logo | YuhShi | A signed release from the woman who voices "You-She" is required before launch (registers/create.v1.json) |

## Safety risk assessment (S1): Download for later (L28, W6)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A downloaded video leaving YuhShi or being copied off the phone | Creators | Kept only inside the app, sealed with the account's lock key (AES-256-GCM), which YuhShi hands over only while the person is signed in; never in the gallery, no export, no mark needed because it never leaves the app |
| Someone else on a shared phone watching downloads | Members | Cleared at sign-out; sealed for one account, so another account on the same phone cannot open them |
| A removed or deleted video staying on phones | Creators, members | Each time Discover opens online, YuhShi says which downloads the person may still watch; the rest go at once (deleted, removed, visibility changed, blocked) |
| Unexpected data costs | Members on mobile data | Wi-Fi only by default, size on the button before anything downloads; mobile data only by the person's choice in Settings > Videos |
| Filling the phone | Members on small phones | 200 MB (50 MB on Lite) from the storage register, said in Settings > Videos; removed 30 days after last watched; Clear space removes them; waiting work is never touched |

## Safety risk assessment (S1): Even volume (owner 2026-12-03)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A sudden loud video or voice note hurting ears or startling someone | Viewers, members with hearing aids | Every video and voice note is measured when it reaches YuhShi (ITU-R BS.1770-4) and turned down to -14 LUFS in every player; with Even volume on (the default) sudden loud moments are softened too |
| Quiet speech made worse by turning it up | Viewers | Nothing is ever turned up, so noise and hiss are never raised |
| Music losing what makes it music | Creators | "Mainly music" on posting keeps the moment-to-moment part off; the overall turn-down still applies |
| A saved or shared file blasting on another app | Viewers outside YuhShi | Saved and shared files are turned down to -14 LUFS in the file; the audio logo sits 2 LU under the video, between -26 and -17 LUFS |
| A person who needs the full dynamics | Members | The moment-to-moment part can be turned off in Settings > Videos; the creator's own file is never changed for playback |

## Safety risk assessment (S1): Premium Fusion player (owner 2026-12-03)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Endless watching | Viewers | Sets still end; Next is a tap, never automatic; the end card offers a stop and, late at night, says so kindly |
| Safety hidden behind fading controls | Viewers | Report is always one tap away in More; Leave is always on screen; every action is a labelled button, never a gesture alone |
| Words unreadable over bright video | Viewers, low vision | Scrims over the top and bottom (contrast guard); the stage is always in the dark theme; glass turns solid on Lite |
| Reactions turning into popularity | Creators | Reactions stay private; the stamp shows only to the person who reacted; no counts anywhere on the player |
| Motion sickness | Viewers | The stamp only scales when motion is allowed; with reduced motion it simply appears |

## Safety risk assessment (S1): player controls, quick actions and ambient glow (owner 2026-12-03)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A gesture-only action people can't find or perform | Viewers using a screen reader, keyboard or one hand | Every control is a labelled button: Playback controls and Sound in the top bar; the press-and-hold radial repeats More, which always has the list; where the circle does not fit, holding opens the list |
| Pocket or child taps changing things | Viewers | Lock leaves a single Unlock button; nothing else responds |
| Ambient glow revealing anything | Viewers | Colours are read from a tiny 8×8 copy on the device once a second and never kept or sent; off on Lite; no glow if the frame can't be read |
| Speed changes making voices hard to follow | Viewers | Pitch is kept at every speed; the speed resets with each video |

## Safety risk assessment (S1): captions (registers/video.v1.json captions, owner 2026-12-03; one language from 2026-12-11)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Captions used to move people off YuhShi (phone numbers, addresses, other apps, payment details) | Viewers | The server runs the same text check as titles and comments on every line, at posting and on every change; a refused line says why |
| Captions that say something different from the video (misleading or hateful words added later) | Viewers, people in the video | Only the creator can write or change them; they are part of the video, so Report covers them and a removed video's captions can't be changed; deleting the video deletes them |
| A translation shown as if the creator said it | Viewers, creators | Viewers see no Machine-made label (owner, 2026-12-11: "Remove it entirely", accepting this risk); every line is still recorded as the creator's or machine-made for the creator and safety review, and the creator can check and correct machine lines; nothing is sent to outside caption or translation services; until Language Bridge models run on the phone, a translation shows only when the creator wrote it |
| Captions covering safety controls | Viewers | Captions sit in the overlay's flow above the name and the action rail, never over Leave, Report or the safety buttons; at large text the overlay scrolls |
| Words too fast or too long to read, or flashing | Deaf and hard-of-hearing viewers, slow readers | Each line shows 0.8 to 7 seconds, at most 84 characters, never overlapping; words appear in their places as they are said, spread over the first 80% of the line so the whole line stays up to read; nothing moves or flashes |
| Viewers who don't want them, or want another language | Viewers | Captions turn off in the player and in Settings > Videos; Caption language (More while watching, and Settings) offers Automatic, the video's own words or any of the 122 languages, and says plainly when the video has none in that language yet rather than showing a made-up translation; the choices stay on the phone |
| Captions hard to read over bright or busy video (2026-12-11, Standard Clean Captions) | Deaf and hard-of-hearing viewers, people watching without sound | Pure white Figtree semibold with a neutral black shadow (a tight edge over a wide faint halo, never tinted), the same in both themes; white keeps at least 4.5:1 against the edge and against the halo alone over white video, key words 4.5:1 against the edge (tokens test); one language and never more than two rows on screen, a size smaller before a third, then two rows at a time |
| Key words used to mislead or to push people (shouting colour, flashing) | Viewers | At most three per line, only the creator marks them, one calm YuhShi colour (Living Teal), never flashing or moving; they are part of the captions, so the text check and Report cover them |
| Captions hiding the creator's face or the controls (2026-12-11) | Viewers, people in the video | No box at all, only the words and their shadow, low and centred above the name; one language, two rows at most; when the details are hidden they sit low over the video on their own, still clear of Show and More |
| Motion that bothers some viewers | Viewers with motion sensitivity | Each word appears in its place over 120 ms, at once with reduced motion; words never move, bounce, flash or change colour |

Accessibility: every editor control is a labelled button or field (keyboard, screen reader, 200% text, right to left); key-word toggles are checkboxes with their word as the name. A caption line is read whole, once, by screen readers, whatever words have appeared. Checked with `checks/l20.py` (discover-captions, discover-post-captions, discover-post-caption-start, discover-mine-captions, discover-mine-caption-keys, discover-controls, settings-video).

## Safety risk assessment (S1): Save to phone for YuhGlints and YuhYarns (L27, registers/video.v1.json saveToPhone)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A creator's video copied and reposted elsewhere as someone else's | Creators | Others can save only when the creator ticks "Let people save this video" (off by default, changeable any time); every saved file carries the YuhShi mark with the creator's @username and the closing, never off; reposts can be reported through copyright (W4 cases) |
| Saving by people who shouldn't have the video | Creators, people in the video | The server hands the file only to the creator or, when allowed, to someone who may watch it: never blocked people, removed videos, "Only me" or connected-only videos to others |
| Hidden data in saved files (location, device, account) | Creators, viewers | The phone paints a fresh MP4 frame by frame; nothing but the visible mark goes in it |
| Creators feeling watched or ranked by saves | Creators, viewers | Saving adds no counts and nothing is kept about who saved |
| Confusing Save to phone with Download for later | Viewers | Two labelled buttons with a line under each; when saving is off, More says so and points to Download for later |
| Phones without the encoder | Viewers | The Save button shows only where saving works, so there is no dead end |

Checked with `checks/l20.py` (discover-more, discover-post-saveable, discover-mine-save) and by eye at 360 and 1280, light, dark, Arabic and 200% text.

## Safety risk assessment (S1): Share Out for YuhGlints and YuhYarns (L22, registers/platforms.v1.json)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Someone shares a video that isn't theirs | Creators, people in videos | Share out appears only on the member's own posted videos in Your videos; the server records a share only for the creator's own video that passed the checks |
| A shared file carries location, device or account data | The member | The phone paints a fresh MP4 frame by frame; only the visible mark goes in |
| The video is passed off as someone else's, or loses where it came from | Creators | The YuhShi mark (Sequential Signature and the closing) is always on; @username on by default, off only for that share |
| YuhShi posting or reading anything on another platform | Members | YuhShi never posts for the member and reads nothing back; the file goes to the phone's share sheet or the member's downloads; direct posting waits for each platform's review and stays off until then |
| Tracking where people share | Members | The log keeps only the platform, shape and number of parts, never where it was posted or who saw it |
| Burned-in captions covering the platform's buttons or the YuhShi mark | Viewers elsewhere | Captions stay above the platform's safe zone and the mark's bottom places, keep to the middle column or drop the second language for that moment rather than cover the mark |
| A video too long for a platform failing to post | Members | Split into equal parts within that platform's limit, named in order; limits from the register, using the shorter figure where sources disagree |
| Platforms not available in a country | Members | Platforms carry where they aren't available (TikTok in India), and the list follows the account country |
| Phones without the encoder | Members | Share out shows only where files can be made, so there is no dead end |

Checked with `checks/l20.py` (discover-mine-share, discover-mine-shared) and real files made in Chromium and read with ffprobe: square with the blurred fill, the original shape, burned-in captions clear of the mark, the closing. Looked at by eye at 360 and 1280, light, dark, Arabic and 200% text.

## Safety risk assessment (S1): pull-up sheets and the compact turn composer (owner 2026-12-03)

What changed: writing a turn is now the words, then one line with Attach, Cards and Send. Photo, voice note and video are in an Attach sheet, the 12 cards in a Cards sheet; what was added shows as a chip with a way to take it off. The "answer by" date sits by the exchange title. The sheet is one shared part (`parts.sheet`, `Sheet` in `@yuhshi/ui`). No new data, no new sharing, no new people can see anything.

| Risk | What we do |
| --- | --- |
| Something attached by mistake is sent | Every added item shows as a chip above Send; one tap takes it off. The signed and "let them save" choices still show whenever a photo or video is added. |
| A sheet traps keyboard or screen-reader users | The sheet is a dialog with a title and a Close button first; Escape, the back button and tapping outside close it. Focus returns to the composer. |
| A sheet hides the safety tools | Report, Block and Leave stay on the exchange, outside any sheet. The sheet only holds optional extras. |
| Large text or small phones cut the sheet or push Send away | The sheet takes the full screen at 150% text and scrolls; on narrow rows Attach and Cards become labelled icons so Send stays on the same line. L20 checks the composer, both sheets and a chosen card at every size, light and dark, Arabic and 200% text. |
| Offline | Attach is off while offline (the photo, voice and video uploads need a connection); words and cards still queue and send later, as before. |

The same pattern now runs through Your videos, Post a video, captions and Report someone (same PR):

| Change | Risk | What we do |
| --- | --- | --- |
| Your videos: Who can see it, captions, Share out, saving and Delete are in a Manage sheet; the card shows who can see the video in its first line | A creator can't find who sees their video | The first line of every card says who can see it; Manage is one tap away and the choice is first in the sheet. |
| Share out is its own sheet with Make it fixed at the bottom | Nothing new is shared | The same Share Out rules (own posted video, mark and closing, YuhShi posts only what you send). |
| The caption editor is a sheet with Add line and Save fixed at the bottom | Captions lost by closing the sheet | Close works like Cancel did before: nothing is saved until Save. |
| Post a video: Post is fixed under the page | Posting by mistake | Post still needs a chosen video and every required choice; problems show right above the button. |
| Report someone: the reasons open in a sheet | A reporter misses the urgent reasons or help | The sheet lists every reason with its hint, urgent ones first as before; the chosen reason, the urgent note and the help banner show on the form. The report still works offline. |

## Safety risk assessment (S1): Appearance and the Data Saver still (owner 2026-12-03)

What changed: light and dark is one tap from Profile (Appearance) and first in Settings, and Jump to finds it by "dark", "light", "theme" or "night". Under Data Saver on mobile data, a video now shows a small still (one JPEG, at most 480 px, a few KB) behind Play and its size, instead of a dark screen (registers/video.v1.json `withoutSmallCopy` already promised a still).

| Risk | What we do |
| --- | --- |
| The still shows something the checks did not see | It is cut from the same clean main copy, at the 1-second mark (or a third of the way in), and the scan reads the first frame and one every second of that copy, so the still is one of the checked frames. |
| The still reaches people who may not watch the video | `GET /v1/videos/:id/still` uses the same rule as the video itself: signed in, may see it, not removed, nobody blocked. Private cache only. |
| The still outlives the video | It is removed with the video's files (deleted, removed, escalated, unused uploads cleared). Tested. |
| The still costs data | A few KB against the video's hundreds; it is decorative (screen readers hear only Play and the size). |

## Safety risk assessment (S1): the new bottom bar, Watch with sound and gestures, the Start a menu and Search (owner, 2026-12-03)

What changed: the bottom bar is Home · Keep ups · ＋ · Watch (End set while a video plays) · Profile, replacing the five tabs. YuhShi exchanges, the passport and the Phrasebook are sections of Home. Opening YuhShi, signing in or signing up lands on Watch, playing with sound at once; Balanced is the default and Data Saver a choice offered by a tip on every open. Watch has five sections (Discover, Go, Yarns, Glints, Lessons) and gestures (swipes for next, previous and volume, holds for fast-forward, rewind and the controls circle, taps for pause and to hide everything). The ＋ opens Start a (YuhShi, YuhGo, YuhGlint, YuhYarn, YuhLesson). The search circle opens Search (screens and countries).

| Risk | What we do |
| --- | --- |
| Sound starts unexpectedly in a quiet or unsafe place | It is the owner's decision; Even volume still turns loud videos down, the sound button and swipe down are one move away, and browsers that refuse sound get a muted start with "Tap for sound", and the sound comes back at the first tap or key anywhere. This holds for every video in the app (owner, 2026-12-10), not only Watch. |
| Data costs on mobile data | Every open shows the Data Saver tip with Turn on; Data Saver plays the 360p copy. Nothing preloads beyond the next video, none on Data Saver. |
| Endless watching | Sets still end ("Set finished"), nothing plays the next video by itself, a swipe is a deliberate choice, and the late-night line stays. End set is always in the bar. |
| Safety tools hidden by full screen or a double tap | More (with Report) and Show stay one tap away when everything is hidden; Report, Block and Leave are unchanged on exchanges; Get help now is unchanged. |
| Gestures nobody can use (screen readers, keyboards, motor needs) | Every gesture is also a button: Next and Previous in More, the controls circle in More, the line adjustable 10 s at a time, keyboard Space and arrows on the web. A first-time guide explains the gestures. |
| Search exposes people | Search finds screens and countries only for now. People will join with the server's search, which never shows blocked people and never opens a message. |
| Starting something not open to the person | YuhGo (Plus and above) and YuhLesson (teachers in YuhLearn) say so instead of opening; nothing is posted without the usual checks. |
| Wrong tab after the change | Every old address still works (/world, /yuhshi, /phrasebook open their Home sections, /discover is Watch) and Back follows the new parents. |

## Safety risk assessment (S1): the icon rail, Keep up beside the name, Share out and Save from the rail, creator-only totals and YuhGifts (owner, 2026-12-03 and 2026-12-08)

- **What changed:** the rail is the set pill, React, Comments, YuhGifts (other people's videos only), Share out, Save to phone and More, as solid white icons with no words over the video (named for screen readers and as web tooltips). Keep up sits beside the creator's name. Everything drawn over a playing video is white on dark scrims in both themes (`OnVideo`); sheets and screens keep the theme.
- **Creator-only totals:** on your own videos (Your videos > Watch with your totals) the numbers sit under React, Comments, Share out and Save, each only from 5 so nobody can be picked out, never who. Other people never receive them (`totals` comes only from `GET /v1/me/videos`). The locked rule "no public counts" is unchanged.
- **Share out of other people's videos:** only when the creator lets people save the video, the same consent as Save to phone; their @username always stays under the mark and cannot be turned off. The server refuses it otherwise.
- **Save from the rail:** says the progress and the result over the video; says the creator's choice when saving is off, and never saves a video the creator keeps in YuhShi.
- **YuhGifts:** only on other people's YuhGlints and YuhYarns (contracts `giftPlaces`), never on your own, in exchanges, chats, messages or games. Giving is closed in every country until a lawyer signs that country's row, so the sheet shows the gifts (stills only, L25) and says honestly that giving is not open yet. Nothing can be bought or sent from it.
- **Risks and checks:** pressure from counts (kept private, from 5); impersonation through Share Out (creator's @username always shown, consent required); gifts pressure (not open; W4 asking-for-gifts detection comes before opening). Checked in `checks/l20.py` (discover-share, discover-keeping, discover-gift, discover-mine-watch) at every width, light and dark, Arabic, 200% text and the smallest phones.

## Safety risk assessment (S1): normal colour for HDR videos, Enhance and the light copy (owner, 2026-12-08)

- **What changed:** every video made in the editor is saved in normal colour (BT.709, the colours every phone shows). HDR recordings (iPhones record HLG by default) go through YuhShi's own converter (`src/create/video/hdr.ts`), in the preview and in the saved file alike, instead of each browser's own, which made HLG washed out. An HDR video is always made again, even with no other change. **Enhance** in the video editor brightens a dim or dull video and adds a little colour, only when the person taps it. For YuhGlints and YuhYarns the phone also makes a **light copy** (360p) and sends it first, so Data Saver viewers get it at once; the server and the player already took a small copy.
- **No cost, no licence issue:** all of it runs on the person's phone with the browser's (later the phone's) own encoder; YuhShi ships no encoder and the server encodes nothing (G10 unchanged).

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Videos changed without the creator knowing | Members | Nothing is changed on its own (owner decision 4). Enhance is off until tapped, shows "Enhanced" and what it did, and one more tap takes it away; HDR conversion is said on screen ("Recorded in HDR…") and the preview shows exactly what will be sent |
| Enhance lightening darker skin | Members with darker skin | Enhance never aims the picture at an average grey: it reads the brightest and darkest 1% of the whole picture, so a well-lit person is left as they are whatever their skin; only a picture with nothing near white is lifted, by the same amount for every tone. Tested on the ten Monk skin tones (`test/video-shine.test.ts`), within the editor's own skin limits |
| Over-processed, fake-looking faces (YouTube Shorts' problem) | Members, viewers | No sharpening, smoothing or AI: Enhance only sets the editor's own light controls (exposure, contrast, colour) on their usual steps and limits |
| A different smaller copy for Data Saver viewers | Viewers | Unchanged server rule: every copy's frames pass YuhShi's own image scan, and the small copy must match the main copy's length |
| Extra data for creators | Creators on mobile data | The light copy is about 30% of the full copy's size; it is sent only for YuhGlints and YuhYarns, never for exchange turns, and the screen says so while it goes |
| Highlights or colours lost | Members | Reference white sits at about 95% of white and brighter highlights roll off smoothly up to white instead of clipping; checked against the BT.2100 curves in tests and end to end in a browser (HLG and PQ test clips made to the standard) |
| Phones without the encoder yet | Members on phone builds | Unchanged: phones send videos as chosen until the YuhShi encoder module runs on real devices; it will use the phone's own encoder, the same rules and tests |

Checked in `checks/l20.py` (video-editor-enhanced, video-editor-hdr with an HLG test clip, discover-post-light) at every width, light and dark, Arabic, 200% text and the smallest phones.

## Safety risk assessment (S1): ＋ Create as a camera, YuhTopics and hashtags (owner, 2026-12-09)

- **What changed:** ＋ now opens the camera at once, full screen (replacing the Start a sheet). The mode strip reads Glint · Yarn · YuhShi · Live · Lesson; the camera opens on YuhShi the first time, then on the mode used last. Glint, Yarn and Lesson record clip by clip (tap, or hold while pressed) with Flip, Timer, Length, Speed, Enhance and More (flash, grid); each clip is kept on the device as it is recorded, Undo clip and Next sit beside the record button, and Close with clips asks Keep or Discard. Upload takes one or several videos, joined in order, and says what the length becomes in each format. The YuhShi panel asks for a YuhShi with any country or one chosen country, a YuhTopic and "Start with camera off". The Live panel shows Live (Plus), YuhGo and G-YuhGo with audiences Public, Keep ups only and Private, Except…, the connection and Schedule for later; calls and Live say honestly that they are not built yet. Choosing a YuhTopic adds its lower-case hashtag to a separate Hashtags field; # typed in the main text shows "Move them".
- **Data:** clips stay on the device (`yuh_camera_clips` on the web, the camera's own files on phones) until posted, and are removed when posted or discarded; a draft keeps them 30 days like every draft. Several clips are joined on YuhShi's server (FFmpeg, copy only, no re-encoding) and pass the same checks as any video. The camera and microphone are asked for only when ＋ opens, and released when it closes. Upload uses the phone's own picker, so YuhShi never reads the whole photo library.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Beauty or face-changing filters harming self-image | Members, young-looking adults | None exist: Enhance changes light only (the editor's own exposure, contrast and colour steps), never faces or bodies (`registers/create.v1.json` camera.never) |
| Recording without knowing | Members, people nearby | A red dot and the time line show while recording; the record button reads "Stop recording"; the countdown is large and announced; the camera stops when ＋ closes |
| Clips lost to a closed app or a full phone | Members on low-end phones | Each clip is kept as soon as it stops; amber "Space for about … more · Free up space" below 2 minutes of room; Close asks Keep or Discard |
| A chosen country or YuhTopic used to target people | Members of a country | Matching still needs both people to ask, blocks and recent pairs still apply, the chosen country is never shown to the other person as a reason, and a YuhShi is always with someone in a different country |
| Rising YuhTopics pushed by one person, a ring of fake accounts or a hateful topic | Everyone | Counted from different people only (one person's many videos count once), only accounts older than the window count, at least 5 people, countries take turns, no numbers or positions; topics and hashtags are checked for contact, payment and identity details; Kind Words and harmful-topic review come with the moderation step (W4) before topics open publicly |
| Hashtag spam in comments and messages | Members | Hashtags exist only where things are published (videos now; posts, listings, events, lessons and courses when built), never in comments or messages; the description refuses hashtags on the server |
| Live audiences misunderstood | Members going live | Public, Keep ups only and Private each say who can watch; Except… is one tap away; anyone brought on screen says yes first and can remove themselves (when Live is built) |
| Calls without consent | Members | YuhGo and G-YuhGo list only people you keep up with; each person says yes or no; Leave, Block and Report stay one tap away in every call (said on the panel now, built with calls) |
| Lessons posted by people who aren't teachers | Learners | Lesson is locked with the reason and a way on (Make a YuhGlint instead) until YuhLearn's teacher check exists |
| Blind members hearing "streetfood" as one word | Blind members | A tag from a YuhTopic is read as "hashtag Street Food"; every rail button, the record button and the mode strip have full spoken names |
| Hashtags crowding the video or covering its controls | Viewers | At most 5 on anything that takes them (owner, 2026-12-11), typed in their own Hashtags field and never mixed into the words; the field counts them, takes no more and says which did not fit, and the server refuses a sixth. Over a video only one minimal line shows (the title, shortened at a whole word with …); the hashtags have their own section in the details; screen readers hear every tag |
| Likes or views turned into a public score | Creators, viewers | The details show YuhLike, YuhViews and YuhDate (owner, 2026-12-11), but the YuhLike and YuhViews numbers are the creator's alone, each from 5 and never who; everyone else sees YuhLike as the way to react, "Creator only" for YuhViews, and the date. YuhViews counts different people once each, never the creator's own plays or people who paused their watch history |

Checked in `checks/l20.py` (create-yuhshi … create-camera-off, 22 states) at every width, light and dark, Arabic, 200% text and the smallest phones; tests in `test/camera.test.ts` and `test/camera-screen.test.tsx`.

## Safety risk assessment (S1): minimal editors and the editing and change rules (owner, 2026-12-09)

- **What changed:** the photo and video editors show the picture first with one tool at a time from a tool bar (Trim, Speed, Light, Filters, Text, Sound, Enhance; Crop and Hide for photos): sliders with a centre mark, filter previews of the person's own picture, a trim strip with handles, Undo and Redo always in reach, and Done showing the length. Short choices (2 to 4) are a segmented pill everywhere through `Choice`. Comments: Undo send for 5 seconds, edit your own comment for 15 minutes (at most 5 edits, a countdown on the button, ↑ in an empty box on a keyboard), "Edited" only when someone had seen the words, Remove with Undo. Your videos: Edit words (title, description, YuhTopic, hashtags) any time with no label, Earlier versions with Restore for 30 days, your own translations per language, and Choose several to change a YuhTopic or hashtags together. Names: the name people see changes once every 7 days after "Confirm it's you", with "Changed name recently" for 7 days; a name in your own script; a pronunciation clip up to 5 seconds. Username: a free change in the first 7 days, Undo within 24 hours, "was @old" for 30 days. Country: once every 90 days after "Confirm it's you".
- **Data:** earlier words (comments and video words) are kept 30 days for safety review and then deleted by the hourly sweep; the pronunciation clip sits on the profile only and is deleted at once when removed; nothing about edits is shown as a count.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Editing a comment into abuse after people replied or approved it | Members, creators | 15 minutes and 5 edits at most; every edit passes the same checks as new words; earlier words kept 30 days for reports; "Edited" shows once anyone had seen it |
| Rename to dodge reports or impersonate | Members | Name changes need "Confirm it's you", wait 7 days, show "Changed name recently"; usernames show "was @old" for 30 days; reports follow the account, not the name |
| Moving country to reach other people or prices | Members, paying members | Once every 90 days with "Confirm it's you"; Help for real moves |
| A pronunciation clip used to send messages or abuse | Members | Profile only, 5 seconds, blocked people can't hear it, reportable like any profile part |
| Restore used to bring back removed words | Members | Restore passes the checks again; words removed by review are never offered |
| Tools hidden behind gestures | Members using screen readers or keyboards | Every drag has buttons (Start here, End here, earlier, later), sliders are adjustable controls with arrow keys mirrored right to left, Undo bars are announced |

Checked in `checks/l20.py` (editor-*, video-editor-*, discover-comment-edit, discover-comment-undo, discover-mine-words … discover-mine-bulk, names-pronunciation, username-undo) at every width, light and dark, Arabic, 200% text; tests in `packages/ui/test/minimal.test.tsx`, `packages/registers/test/edits.test.ts` and `apps/api/test/edits.test.ts`.

## Safety risk assessment (S1): replies in comment threads (owner, 2026-12-08 and 2026-12-09)

- **What changed:** each top comment has one thread, folded at first ("View 4 replies"); Reply on any comment opens "Replying to @name" above the box and starts the words with their @; replies to replies join the same thread. A removed top comment with replies shows "Comment removed" and keeps them. Typing an @ to mention someone new only works if one of you keeps up with the other; the person you reply to is the exception.
- **Data:** each reply keeps which top comment it belongs to and whom it answers; nothing else is new.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Replies from strangers used to harass | Members who comment publicly | Replies stay in public under the video, never a private message; block (then they can never reply, mention you or see your comments), report and Kind Words; the creator can hold comments for approval |
| Mentions used to pull people into pile-ons | Members | A new @ needs a keep-up either way; blocked people are refused with the same words, so a block is never revealed |
| A removed comment taking a whole conversation with it | Members who replied | The thread stays under "Comment removed", with no name or words of the removed one |
| Deep, hard-to-follow nesting | Screen reader and large-text users | One level only; Reply, View replies and Hide replies are real buttons with full spoken names |

Checked in `checks/l20.py` (discover-comments, discover-thread, discover-reply) at every width, light and dark, Arabic and 200% text; tests in `packages/registers/test/replies.test.ts` and `apps/api/test/edits.test.ts`.

## Safety risk assessment (S1): notifications and the YuhShi turn rules (owner, 2026-12-09)

- **What changed:** a bell (a dot when something is new, never a number) at the top of the main screens and on Discover, a Notifications row on Profile and a Profile dot. Notifications lists replies, mentions, YuhShi turns, stamps and comments waiting for you, one row per thing ("Ana Souza and 2 others replied"); a reply opens its comments right there. Settings › Notification Settings has one switch per kind and says plainly what never comes. In a YuhShi: Undo send for 5 seconds (Undo puts everything back), "Not opened by … yet" under your turn with Edit (countdown) until they open it, "Opened by …. It stays as sent." after, Remove for everyone within 24 hours with a confirm, and "Turn removed" for both. Undo send on comments now also puts the words back.
- **Data:** notifications keep who caused them and what they're about, 90 days, then deleted; your switches; when the other person opened your turn.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Notifications that push popularity or compulsive checking | Everyone | No likes, views or keep-up counts; a dot, never a number; no marketing; each kind can be switched off |
| Someone blocked still reaching you through notifications | Members | Blocked either way never notifies, and a block deletes what they caused |
| A turn rewritten after the other person answered | Exchange partners | Editing stops the moment they open it; only words, never the photo, voice or video |
| Removing a turn to hide abuse | Exchange partners | Not once reported or after the YuhShi ends; the words are kept 30 days for safety review |
| Being told a turn was edited in a way that shames | Members | No Edited label: nobody had read it |

Checked in `checks/l20.py` (notifications, notifications-empty, notifications-thread, notification-settings, yuhshi-turn-fix, yuhshi-turn-remove) at every width, light and dark, Arabic and 200% text; tests in `packages/registers/test/notifications.test.ts`, `apps/api/test/exchanges.test.ts` and `apps/api/test/edits.test.ts`.

## Safety risk assessment (S1): reactions, tappable @mentions, Except… and share links (owner, 2026-12-09)

- **What changed:** "How did this land?" shows the five quick picks, then More reactions opens 13 more in four groups (Feeling, Learning, Culture, For the creator), each in an equal row with its own icon. @usernames in comments and descriptions show in YuhShi indigo and open a small person sheet (names, Keep up, their YuhYarns, profile address); anyone gone or blocked either way stays plain words, and old handles open the right person. Except… is a full-width button under the audience choices on posting and on Go live ("Except 2 people" once chosen), picking from people you keep up with and YuhConnect connections. More › Copy link gives the video's yuhshi.com address.
- **Data:** reactions as before (creator-only totals from 5); Except… keeps the chosen people on the video only; links carry a random code, never anything personal.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Reactions used as popularity or pressure | Creators | No public counts, never who, no hearts, likes, crowns or trophies |
| Mentions revealing a block or reaching blocked people | Members | Blocked either way: plain words, no person sheet, the same as a name that doesn't exist |
| Mentions used to pile on | Members | A new @ needs a keep-up either way (server rule); Report and block one tap away |
| Except… leaking who was left out | Members | Nobody is told; the list stays on the creator's video only |
| Share links exposing private videos | Members | A private video's link shows only "opens in the app for people allowed to see it" |

Checked in `checks/l20.py` (discover-react-more, discover-mention, discover-post-except, create-live-audience); tests in `packages/registers/test/links.test.ts` and `apps/api/test/edits.test.ts`.

## Safety risk assessment (S1): YuhHop, instant video with strangers (owner, 2026-12-09)

- **What changed:** World has a YuhHop card above the exchanges; `/now` sets who you'd like to meet (Anyone, or by gender with YuhPass Plus; women-only free for women), how you describe yourself (private), and a language to practise; Start finds someone in another country; the call fills the screen with both pictures softened until both tap Ready, and Report, Block, Phrases, End and Next always on screen. Free sees one short ad between matches, never in a call.
- **Data:** your gender description (optional, private); who you were matched with and when (server); in a call, small still frames of the other picture once a second, in memory only, the last 10 sent only on Report.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Nudity or sexual acts shown to a stranger | Everyone, most of all women | Softened start until both tap Ready; one-tap Report ends the call and sends evidence; on-phone nudity check before launch (launch bar); never public until all four launch conditions are met |
| A child on camera | Children | Age check before the first call; "They seem to be under 18" is a Report reason that goes to the urgent queue |
| Finding someone's location | Members | Calls go only through YuhShi's relay (relay-only connection, non-relay candidates refused by the server); country only, never city |
| Being matched again with an abuser | Members | Never matched again after a block or report either way; same person not twice in 7 days |
| Gender used to target or out people | Women, non-binary people | Gender never shown or returned to anyone else; both sides' choices must match; a preference, not a promise; off until counsel clears it |
| Throwaway accounts used for abuse | Members | New accounts capped each day until 14 days old; age check needed |
| Ads or gifts used to pressure | Members | No ads in a call; no gifts in these calls; no rankings or leaderboards |
| Being matched with someone the person did not choose | Members | Choices (who, language, places) are shown and confirmed before every connection (owner, 2026-12-10; PR #140); Practise a Language lists all 122 languages, places all 248, with honest readiness labels |
| Keep up used to follow someone after a call | Members | Only once both pictures are clear; private, never shown to the other person, no message or call rights from it; a block or report ends it; only what they post to everyone or Keep ups reaches you (owner, 2026-12-10) |
| Losing track of a call started from ＋ | Members | The whole call runs inside ＋ (choices, finding, call, Next asks the choices again); only when it is over does YuhHop in World open, saying how it ended (owner, 2026-12-10) |

Checked in `checks/l20.py` (now, now-free, now-age, now-finding, now-call, now-call-ready, now-report, now-phrases, world); tests in `packages/registers/test/now.test.ts` and `apps/api/test/now.test.ts`.

## Player tap, hold and More (owner, 2026-12-10)

- **Tap:** symbols only (`PlayPulse`): the glyph of what just happened on frosted glass while the YuhShi orbit ring traces once; a calm play disc while paused (`PlayResting`); the orbit turning while waiting for the network (`PlayWaiting`); holding an edge, speed and volume as a symbol and a number (`PlayPill`). Screen readers hear the words (`announcePlayback`). Light haptic on phones.
- **Hold the right or left side:** fast-forward at 2× or rewind until the finger lets go. The video surface keeps the touch through a phone browser's own long press (no long-press menu, text selection or page scroll under it, and it refuses to hand the touch over), which had ended holds on Android a moment after they started (owner, 2026-12-11). Checked in `test/hold-surface.test.tsx` and `test/prompts.test.ts`.
- **Hold the middle:** the controls circle on every phone, regular or compact (`circleSize`, `parts.controlsCircle`), never the old panel. Controls glide out; slide to one and let go, or tap; speed taps to step and holds for every speed; no Close button (tap outside, Esc, Back, or 5 s untouched); a one-time hint. The progress line stays usable while it is open.
- **Lock:** hold the lock disc for 0.7 s to unlock, the orbit ring filling; a tap does nothing.
- **More:** the shared sheet with four round shortcuts (Previous, Next, Controls, Captions) and two groups (Download for later, Copy link, More from @username; Not interested with Undo, Not from this creator with Undo, Report in red). Answers show in their own row, never a pop-up. New endpoint `POST /v1/videos/unhide` for Undo.
- **Safety risk assessment:** none changed. Report stays one tap away in More; the circle and Lock never hide Report for more than a hold; Undo only brings back what the person hid themselves.


## Notices, the circle over any picture, and volume (owner, 2026-12-11)

- **Notices:** one short line on a small glass chip (`PlayPrompt`), low on the video, just above the name and captions (or low on the video when everything is hidden), never over faces in the middle. It lasts the one prompt timing, the reaction seal's (`promptTiming`, `promptMs`, about 1.4 s), and reads the full sentence to screen readers: "Sharing out is off" on screen, "Chioma keeps this video in YuhShi, so it can't be shared out." read out. A notice takes the seal's place and the other way round. "YuhBit 2 of 3" is only read out, since it already shows under the video. Copied (More, the staff console), Saved on your phone (＋ Create) and the volume pill use the same timing. Undo, the Data Saver tip and Tap for sound wait for an answer and stay; the first-time guides stay until Got it. The sample caption ("Exemple de sous-titre") is only in the preview's demo data.
- **Controls circle:** no disc and no veil, so the video shows through. Controls sit evenly round play (`circleAngle`, `CIRCLE_ORDER`: speed at the top, one step of 360° ÷ the number of controls), so a video without captions or a small player has no gaps. Each control is strong glass with a light rim and a dark halo (`cinemaDark.rim`, `halo`), and each word sits on its own small glass chip, so they stay clear on bright, dark and busy pictures.
- **Volume:** a ring just outside Play and Pause in the controls circle (`VolumeRing`, `parts.volume`), filling clockwise from 0 at the bottom round to 100 at the bottom again, with a knob at the level. Touch it anywhere on the band or drag round it, with a finger, mouse or trackpad; the wheel over it and Up and Down while it has focus also turn it; it never jumps from full to silent across the bottom. So it reads as volume at a glance (owner, 2026-12-11: "make the volume level be noticed and recognised"), a small speaker sits under the ring where 0 and 100 meet (a crossed speaker at 0), and while the ring turns Play and Pause shows the speaker and the level as a number, for the one prompt timing after it settles; there is no second percent at the top. Sound, in the circle and under Previous and Next where there is no touch, only turns sound on or off. + and − and M on keyboards and TVs. Screen readers adjust the ring. Phones keep their own volume buttons. iPhone and iPad browsers only let a page turn sound on or off, so there is no ring there. Where the circle is squeezed too tight to keep the ring clear of the controls (very large zoom on a narrow screen), the ring is left out and the device's buttons and + and − change the volume. There is no edge slide and no hold and slide on Sound (owner, 2026-12-11). The level is the person's own on top of Even volume (`setPersonalVolume`), so a loud video stays evened out, and it carries to the next video for the visit.
- **Checked:** `test/prompts.test.ts`, `test/volume-ring.test.tsx`; `checks/l20.py` states discover-prompt, discover-circle-volume (the ring, turned and held).
- **Safety risk assessment:** none changed. Report stays one tap away; no notice hides a safety message (Report, Undo and the safety notices are not timed prompts); the volume ring sits only inside the controls circle, so it can't be turned by accident while swiping between glints.

Tap for sound (web only, before the first tap, owner 2026-12-11: "Small speaker icon"): a small round glass speaker in
the top corner (`viewer-tap-sound`, 44 points), not a pill with words. Screen readers still hear "Tap for sound", and a
tap anywhere on the video turns sound on too.
## Safety risk assessment (S1): text fields above the keyboard (owner, 2026-12-10)

Rule "keyboard" (CLAUDE.md rule 23): the field being typed in stays in view above the on-screen keyboard on every device. The app's root and every pop-up end where the keyboard starts (`KeyboardRoom`), every scrolling area brings the focused field back into view (`KeyboardScroll`), and the web app uses `interactive-widget=resizes-content`.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Typing blind into a hidden field (a report, a safety note, a search) and sending something by mistake | Members | The field is brought back into view, 16 points clear of the keyboard, whenever it is focused and whenever the keyboard or the screen changes size |
| A sheet's main action or a report button pushed under the keyboard | Members | Sheets and pop-ups end where the keyboard starts, so their pinned buttons stay above it |
| Sudden movement for people sensitive to motion | Members | With reduced motion the field is moved into view at once, never animated |
| A screen reader losing its place | Members using a screen reader | Nothing changes focus or what is read; only the scroll position moves |
| Losing the way out while the bottom bar is away (owner, 2026-12-11: bottom bars step aside while typing, so the field sits on the keyboard like the comments bar) | Members | The tab bar and Create's mode strip come back the moment the keyboard goes (Done, Back, or tapping outside); the side rail on wide screens and every bar on computers never go; nothing a bar does is needed to finish typing |

## Safety risk assessment (S1): comments in the Facebook style and the docked writing bar (owner, 2026-12-11)

- **What changed:** comments read newest first; each one shows an avatar, the name, how long ago (on the viewer's own clock and time zone; a tap shows the exact date and time) and a row of small actions (Reply, Edit, Remove, Approve). Replies stay folded under "View N replies", indented, in the order written. People write in one docked bar at the bottom of the comments, on the keyboard (`Composer` in `@yuhshi/ui`, `parts.composer`): "Comment as Ama" inside the empty box, a small line above the words while typing, no placeholder. Reply fills @username, opens the keyboard and shows "Replying to Name · Cancel" above the box; an @username lights up only when it will reach that person. The number of comments anyone can read is the comments title and sits under the Comments icon on everyone's videos (owner's pick: the comment count is public as the comments are; reactions, shares, saves and views stay private, L23). Comments in the player, in Your videos and from a notification are the same component (`src/components/Comments.tsx`).
- **Data:** nothing new is stored. The bar asks the server which typed @usernames would reach someone (`POST /v1/videos/:id/mentions`); the answer is only the names that pass, never why one doesn't.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A comment count used to rank or pressure creators | Creators | No public comment count (owner, 2026-12-11); the public sees the YuhComment word only, and only the creator sees the number; no reaction, share, save or view counts; never in sets' order or in notifications |
| The @ highlight used to find out who blocked you or who keeps up with whom | Members | The answer lists only names that will reach someone, the same rule as sending; a block, a missing keep-up and a wrong name all look the same; at most 20 names a time |
| A reply sent to the wrong person | Members | "Replying to Name" stays above the box with Cancel until it is sent; Undo send for 5 seconds puts the words and the reply back |
| Times misread across countries | Members | Every time is worked out on the viewer's own clock and time zone; the exact date and time is one tap or a screen reader away |
| The bar hidden by the keyboard | Members on phones and tablets | The bar is the sheet's footer outside the scroll, so it sits on the keyboard (rule 23); `Composer` reveals itself like every field |
| Coloured @names hard to read or not read out | Members with low vision or screen readers | The words are the platform's own text box under a mirror, so the caret, selection and screen reader are unchanged; highlighted names also turn bold |

Checked in `checks/l20.py` (discover-comments, discover-thread, discover-reply, discover-mention, discover-comment-edit, discover-comment-undo, discover-comment-typing, discover-comment-time, note-thread) at every width, light and dark, Arabic, 200% text; tests in `packages/ui/test/composer.test.tsx`, `packages/ui/test/keyboard.test.tsx`, `packages/i18n/test/words.test.ts`, `test/comments.test.ts` and `apps/api/test/edits.test.ts`.

### YuhShi turns use the same bar (owner, 2026-12-11, rule 24)

Writing a turn now uses the docked `Composer`: "Your turn as Ama" in the empty box, Attach and Cards as icons at its start, what was added as chips above the box, and Send at its end, dimmed until there are words, a photo, a voice note, a video or a card (so no empty turn can go). Nothing about who sees a turn, Undo send, fixing a turn or removing one changed. Checked in `checks/l20.py` (yuhshi-turn, turn-attach, turn-cards, turn-card-chosen, turn-video).

## Safety risk assessment (S1): private reactions on comments (owner, 2026-12-11, `registers/video.v1.json` comments.reactions)

- **What changed:** a React action under someone else's comment opens a drop-down: the video's five quick picks in a row, More reactions for the rest in their groups, and the line "Only Kofi sees reactions to this comment, never who, and never as a public number." Choosing one shows it on the React button (your own only); choosing it again takes it back. On your own comment you see "6 reactions" with the three kinds given most, once there are 5 or more. No dislike, no public number, no list of who reacted.
- **Data:** one row per person per comment (`comment_reactions`: comment, person, kind, time), sent through the outbox as `comment.reacted`. Removing the comment or deleting the video removes its reactions.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A reaction count used to rank people or pile on | Members | No public number anywhere; only the writer sees a total, from 5, and it never sorts comments |
| Finding out who reacted | Members | The writer gets only a total and kinds, never names, and nothing below 5, so one reaction can't be traced |
| Reactions used to reach someone who blocked you | Members | Refused either way across a block, and on comments you can't see; the refusal looks the same as a missing comment |
| A negative reaction used to shame | Members | Only the reviewed kinds from the video list; there is no dislike |
| Reactions left behind on removed words | Members | Removing a comment or deleting the video removes its reactions |

Checked in `checks/l20.py` (discover-comment-react, discover-comment-react-more, with Ama's own comment showing its total) at every width, light and dark, Arabic, 200% text; tests in `apps/api/test/edits.test.ts`, `apps/api/test/videos.test.ts` (no words in the op) and `test/comments.test.ts`.

## Safety risk assessment (S1): photos, voice notes, videos, stickers and emoji in comments (owner, 2026-12-11, `registers/video.v1.json` comments.attachments)

- **What changed:** the comment bar has Camera, Add and Emoji at its start. Add offers Photo (from the phone), Video, Voice note and Sticker; one of them can go with each comment, shown as a chip above the box with a way to remove it, and a comment can be only that. Stickers are YuhShi's own 24 drawings from `@yuhshi/icons`, with no outside service. Emoji opens a short set from the register and adds one at the end of the words; the phone's own emoji keyboard works too. No documents.
- **Data:** photos go through the same pipeline as turn photos (metadata removed on the phone, rebuilt as fresh WebP on the server, the picture scan); videos are checked like turn videos before anyone else sees them; voice notes are stored as sent. Each file belongs to its comment: removing the comment or deleting the video deletes it, and a file uploaded but never sent is deleted after 24 hours.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A harmful picture or video in a comment | Viewers, young adults | The same scans as YuhShi turns; a video shows "Being checked" to its writer and nothing to anyone else until it passes; a refused file is never shown |
| Location given away by a photo | Members | Metadata removed on the phone and the picture rebuilt from its pixels on the server |
| A file used to reach someone who blocked you | Members | Files are served only inside a comment the viewer can read, never across a block, and only to the writer while being checked |
| Someone else's upload reused | Members | A comment can carry only a file its writer uploaded to that video, once |
| Files kept after the words are gone | Members | Removing the comment or deleting the video deletes its file at once; unsent uploads go after 24 hours |
| Stickers from outside carrying tracking or unreviewed art | Members | Only YuhShi's own sticker drawings, checked into the icons repo |

Checked in `checks/l20.py` (discover-comment-attach, discover-comment-stickers, discover-comment-emoji, discover-comment-sticker-shown, with a video still being checked) at every width, light and dark, Arabic, 200% text; tests in `apps/api/test/edits.test.ts` and `test/comments.test.ts`.

## Safety risk assessment (S1): Report on content asks who (owner, 2026-12-11)

- **What changed:** Report in a video's More opens a sheet over the video that asks at once who: its creator (their @username, filled in) or somebody else taking part in it (typed @username). Then the same reasons, note and Also block as Report someone. A YuhShi's Report (after a safety concern) names the other person and asks nothing, because only the two of you take part. Report someone in Safety stays the way to report anyone, from anywhere. All three use one form (`components/Report.tsx`).
- **Taking part** (`registers/safety.v1.json` `fromContent`): a video's creator, and anyone with a comment or reply showing on it (a comment still waiting for approval counts when the creator reports, since only they see it); a YuhShi's two people. The server checks this whatever the phone sent (`takingPart` in `apps/api/src/modules/safety.ts`), and the form asks `GET /v1/videos/:id/taking-part` first so the person hears at once.
- **Data:** a report now keeps the video or YuhShi it came from (`reports.from_kind`, `from_id`) so the reviewer looks there first. Nothing new is collected from the reporter or shown to the person reported.

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A video used to report someone who has nothing to do with it (pile-ons, false reports) | Members | Only people taking part can be named from a video, checked on the server; anyone else goes through Report someone, which is rate limited the same way |
| Learning whether a username exists, or who commented, by trying names | Members | Unknown names get the same answer as people not taking part; the check only answers for a video the person may already watch |
| Reporting a commenter hides the creator's video too | Creators | Somebody else is reported as a person (only they are hidden); only a report of the creator hides the video |
| Reporting gets harder offline | Members | The report is saved on the phone and sent later; the server's answer (including "not taking part") shows in the outbox |
| The reviewer can't see where it happened | Members | The queue says "About a person taking part in a video" or "About a video and its creator" and keeps the video's id |

Checked in `checks/l20.py` (discover-report-who, discover-report-creator, discover-report-elsewhere, yuhshi-feedback-report, report-*); tests in `apps/app/test/report.test.tsx`, `apps/api/test/safety.test.ts` and `apps/console/test/console.test.ts`.

## Safety risk assessment (S1): public engagement levels (owner, 2026-12-11)

- **What changed:** video details show one minimal row like YouTube's (YuhLike, YuhViews, YuhDate; owner, 2026-12-11: "Make it minimal like YouTube"): a word or the mineral or the day on top, a small caption under it, no tiles or circles, on phones, tablets and the web. Everyone sees words for YuhLike and YuhDate (the year with its word under the day) and a glossy mineral with its name for YuhViews; the creator sees their own numbers instead, from 5. YuhComment is not in the row: its word sits beside the YuhComments panel title, where the creator also sees how many people wrote. The reaction panel shows the YuhLike word, the YuhComments panel shows the YuhComment word beside its title, and My videos shows both systems beside the creator's numbers. The public comment count is gone from the rail and the panel title. Screen readers say each column in one line ("YuhViews: Gold").

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Words or minerals read as a person's worth | Creators | They describe one video's reach; never on the person, the rail, over the video, in search or Keep ups |
| A word hard to read | People with low vision | Every word is written out, never colour alone; the strongest level uses the text-safe shade (white at 4.5:1 in both themes); words wrap at 200% text and never cut |

### Safety risk assessment: YuhComments in the YouTube style, the picker, GIFs (2026-12-17)

**Pinned comments**
- Only the video's creator can pin, and only one shown top comment.
- Every pin and unpin is kept for safety review in `comment_pins`.
- A pin ends when the comment is removed or when the creator and the writer block each other. A blocked person's words are never pinned for anyone.

**"＋ Add yours" stickers**
- These are your own photo, sent through the same photo checks as every comment photo, and seen by others only once shown.
- They can be reported like the comment.

**Partner GIFs (KLIPY, free, no ads)**
- YuhShi's server asks KLIPY with an opaque id per person, never the YuhShi id. No account data, location or device id goes to KLIPY.
- KLIPY's PG filter is always on.
- Kind Words and the off-platform checks run on every search before it leaves YuhShi. A blocked search gets no results.
- A comment can carry only a GIF that YuhShi handed out (`gifs_seen`), and only from KLIPY's own file hosts.
- GIFs can be reported with the comment.
- Without a key the tab shows YuhShi's own GIFs only.

**Kind Words nudge**
- It runs on the phone and only asks "Want to say it another way?". It never blocks and never reports anyone.
- The server's own checks still apply.
- The word lists grow with the safety team's lists (W4).

**"See in English"**
- Shown only to people who may see the comment.
- Never across a block.
- Translations are kept with the comment until its words change, and deleted with it.

**Drafts and Recent**
- These stay on the device only.

**Accessibility**
- Every control has a spoken name. The lines and the Creator chip are decorative, and the chip's meaning is also said in words.
- Swipe to reply also exists as YuhReply.
- Holding a sticker also exists as an accessibility action.
- The picker is reachable by keyboard, with Esc to close it.
- Reduced motion stops the slides and loops.
- Checked at 200% text and right to left in the L20 states.

### Safety risk assessment: RATING and Keep up settings (owner, 2026-12-17, LOCKED; PR #239)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| An offensive mistranslation shown to a reader | Readers, the person whose words were translated | "Offensive" hides the translation for that reader at once and shows the original; the text goes to the urgent fix queue; many reports hide it for everyone until it is fixed |
| A bad translation gets someone labelled, held or reported | Writers | Kind Words runs on the original words only; a translation is never evidence on its own in a safety decision |
| Ratings used to pile on a person | Writers | Ratings are about the translation, seen only by staff, in groups of 5 or more; no public numbers, no rewards for rating |
| Creators learn who keeps up with them and how closely | People keeping up | Keep up settings are private both ways; there is no creator-side route and no count |
| A teen gets notices at night | Teens | Teens get round-ups only and can't let Live through quiet hours |

### Safety risk assessment: menu order (owner, 2026-12-18, LOCKED; PR #240)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A risky choice moves where a safe one used to be | Everyone | Risky and leaving rows always sit last; report reasons keep their most-serious-first order; a menu never reshuffles while open |
| Pins reveal what someone looks at | Everyone | Pins are kept with the person's settings, seen by no one else, and YuhShi never pins or reorders by itself |

### Safety risk assessment: the copyright check (owner, 2026-12-10, "Yes, build our own"; `registers/rights.v1.json`)

| Risk | What could go wrong | How it is handled |
| --- | --- | --- |
| False claims | Someone registers a song they don't own to have other people's videos held | Every registration is checked by a legal reviewer who did not send it before it counts; the person confirms they own or control the rights and a false claim breaks the Terms; the registry keeps who sent it and who decided |
| Wrong matches | A video is held for a song it doesn't use | A match needs 5 seconds in a row lining up within the bit limit; the person sees the song's name and the exact part, can mute, replace or cut just that part, and can report a wrong claim through Copyright, trademark or brand |
| Privacy of sound | Members' sound or fingerprints leave YuhShi | Fingerprints are worked out and compared only on YuhShi's servers with YuhShi's own code; nothing is sent to any outside catalogue; a registered song's sound is deleted once its fingerprint is made |
| Registry exposure | People learn who registered what | The registry is seen only by the person who registered a song and legal reviewers; nothing about it is public |
| Library music blocked | YuhShi's own tracks held | Library tracks are in the registry as cleared and never block |
| Offline | A post can't be checked without a connection | The check runs when the video is sent; until then the post waits and says so; nothing is decided on the phone |
| Limit | Songs nobody registered are not caught | Said in the register (`limit`); copyright notices still work, and an upheld notice adds the song to the registry |
### Safety risk assessment: live captions in calls (Language Bridge W9; `registers/calls.v1.json` liveCaptions)

| Risk | What could go wrong | How it is handled |
| --- | --- | --- |
| Privacy of speech | Sound sent to a company's servers to make captions | Only on-device speech recognition is used (`processLocally`); a phone that can't do it on the device shows no captions of its person and says so |
| Words kept or seen by others | Captions stored, logged or read by YuhShi | In two-person calls words go only between the two phones over the call's own channel; in G-YuhGo, event and YuhSpace rooms they pass through YuhShi's own room server to the people in the room, as the sound does, and are never kept |
| Audience captioned | An event's audience heard through captions | Only people on stage are captioned; the audience is never seen or heard |
| Harmful words in captions | Abuse shown as text | The same as spoken words: Report and Block stay one tap away; captions are never used as evidence on their own |
| Wrong translation | A meaning changed by translation | The line says when it was translated on the phone, and the speaker's own words show where the phone can't translate |
| Microphone off | Words captioned while muted | Nothing is captioned while your microphone is off |
| Crashing or spinning | A browser that keeps failing | Restarts are spaced and capped, then the honest note shows |

### Safety risk assessment: YuhEvents' public pages (`registers/events.v1.json` publicPages)

| Risk | What could go wrong | How it is handled |
| --- | --- | --- |
| Exposing people | Who is going, or how many, shown to the world | Never shown: the page has the event, its time and the host only; numbers stay with the host |
| Private events leaking | Keep ups only or YuhSpace events on the web | Only events the host made public, never inside a YuhSpace; others answer 404 |
| Unwanted guests | Strangers joining from the web | Going needs a YuhShi account that finished the age check; the room keeps Report and Block one tap away and the audience is never seen or heard |
| Stale links | A cancelled event still promoted | Cancelled answers 410 and leaves the list and the sitemap; ended events say so and are not indexed |
| Tracking | Readers followed across the web | No cookies or outside scripts; the calendar file carries nothing about the reader |

### Safety risk assessment: YuhPub, Public Live (`registers/pub.v1.json`, rule 48)

| Risk | What could go wrong | How it is handled |
| --- | --- | --- |
| Children reaching a live stream | A minor goes live or watches strangers live | Only age-checked adults go live or watch; the server checks every view, chat line and pass |
| Harm shown live | Nudity, violence or abuse on the picture | Report is one tap away for everyone and sends the last 10 seconds of the picture to the safety team (kept 90 days); the safety team decides, a report alone ends nothing |
| Unwanted people on screen | Someone pulled on screen without agreeing | The host can only ask; the person says yes first, can go back to watching at any time, and only then can their camera and microphone open; viewers' cameras and microphones are never opened |
| Harassment in chat | Abuse, spam or flooding | One line every 2 seconds, 300 characters; the host removes lines and takes people out for good; Report on every line; Block hides lines both ways; Kind Words as everywhere |
| Stalking or unwanted viewers | An ex or a blocked person watching | Blocks hold both ways; Except… leaves people out; Keep ups only needs keeping up both ways; Private reaches only those invited |
| Popularity pressure | Viewer counts driving risky behaviour | Nobody but the host ever sees a number (rule 31); lists and notices never say how many are watching |
| Running costs or surprise charges | A YuhPub left running | Minutes count by people watching, the host is warned 5 minutes before they end, it ends at no minutes, after 4 hours, or two minutes after the host's phone goes away |
| Copyright and unsafe replays | A replay with someone else's song or harmful frames | Keep a replay is off by default; the recording goes through the image scan and the copyright check (rule 44) before the host can drop or cut from it, and is deleted after 30 days |
| A replay leaking or being faked | Someone else watching a replay, or sending a false recording | Only the host can list or play their replays; the room server's notice is accepted only when signed with its secret over the notice's exact words; the recorder's storage key can only add files, never read or delete |
| Recording someone who didn't agree | Guests or viewers recorded without knowing | Keep a replay is the host's choice before going live; the recording has the room as everyone saw it (no hidden picture or sound), and a replay can't be posted or shared from YuhShi without the drop rules (B8), where anyone in it can remove themselves |
| Being told about it too much | Every Keep up pinging at once | The pub-live notice follows each person's Keep up settings and quiet hours (rule 41); a Private YuhPub tells only those invited |

## Safety risk assessment (S1): camera icon for photos and videos, no voice notes, link previews (owner, 2026-12-18)

- **What changed:** in every writing bar the camera icon picks a photo or a video from the gallery (held, it opens the camera to take either); ＋ holds a sound file, emoji, GIFs and stickers. Voice notes are gone from YuhShi: no recorder, no upload route, no kind; any recorded before were taken out of their turns and comments (migration `064_no_voice_notes`). A pasted web address now gets Facebook's preview card in YuhComments and YuhReplies, YuhShi turns, YuhKin posts, YuhSpace posts, chat and replies, and YuhPub chat (`registers/link-previews.v1.json`).
- **Data:** a preview keeps only the address, its title, description, site name and a rebuilt picture, for a week; nothing about who pasted or looked at it. Pages are read only by YuhShi's server, so no reader's address reaches the linked site.

| Risk | Who | How it is handled |
|---|---|---|
| Moving people off YuhShi through links (messaging, contact, payment) | Members, teens | Contact, messaging and payment links and link shorteners are refused like phone numbers and other apps (`BLOCKED_LINK_HOSTS`, `labelsForText` with `webLinks`); no card is ever made for them |
| Harmful pictures in a card | Everyone, teens | The page's picture is rebuilt clean and scanned by YuhShi's own scan; any label hides it; an escalated one stops the card for good and keeps the evidence under a restricted key as the law requires (urgent queue view in the Console: for the master session) |
| The server used to reach inside its own network (SSRF) | YuhShi | GET only, http or https on 80 or 443, every connection and every redirect refuses private, loopback, link-local, carrier and reserved addresses, size and time limits, no cookies, signed-in people only |
| Misleading cards (a title that lies about the page) | Readers | The address is shown in the words and the card names the real site; the card is reportable with its message like everything else |
| Phishing or malware pages | Readers | Shorteners are refused so the real site is always shown; tapping opens the system browser, never inside YuhShi; a known-bad-sites list waits for a partner (named in the register) |
| Abuse by sound now that voice notes are gone | Members | Sound comes only as a chosen file, checked by the copyright check and kept with the message; nothing recorded on the spot |
| Big cards crowding a live picture | YuhPub viewers | YuhPub chat shows only the compact card; the writing bar shows the compact card while the keyboard is up |

## Safety risk assessment (S1): HOME, YuhHome as the first tab (owner, 2026-12-19, LOCKED)

- **What changed:** YuhHome is the home page and first tab, with YuhYarns, topic chips and the families YuhLive, YuhDrops, YuhGlints, YuhVista, YuhSave and YuhLearn in rows; YuhVids, the viewer, opens from it. The bar is floating tiles (YuhHome, YuhWorld, ＋, Keep ups, Profile) on every screen. Meet someone now sits under YuhYarns for someone new and at the end for everyone else. Each card's "…" says why it is shown, with Not interested, See fewer from this YuhTopic and Report. "Event room" is now YuhEvent everywhere people read it.
- **Data (2026-12-19, cards filled like the agreed design):** while a host is live with the camera on, their app sends a still of the camera every 30 seconds, kept only while it is the newest and removed when the live ends; a YuhEvent's host may add a cover; a creator may mark a video as in sign language. Nothing else new is collected.
- **Data (first build):** nothing new is collected. The app reads when the account was finished (`joinedAt`, already kept) and how many people the person keeps up with, both only to decide whether Meet someone now goes at the top; a hidden YuhTopic is kept like a hidden video or person (`video_hidden`, target `topic:…`), seen by no one else. Finish watching reads the device's own resume record only.

| Risk | Who | How it is handled |
|---|---|---|
| New people pushed into calls with strangers | New members | Meet someone now is a choice, never automatic; the first YuhHop goes through the age check and a short screen on how YuhHop keeps people safe; only age-checked people who chose to be shown in YuhMeet appear; never anyone blocked either way |
| Teens put first in front of strangers | Teens | Teen accounts never see Meet someone now at the top (`isNewPerson` teen false), and YuhHop stays behind the age check |
| Popularity pressure on the home page | Everyone | No public numbers anywhere on YuhHome (rule 31): no views, likes or watcher counts on cards, YuhLive or YuhEvents; New voice and the fair chance give new creators room |
| Endless scrolling | Everyone | The page ends with You're all caught up and New set; new videos come as a pill, never by moving the page; no autoplay on cards |
| A feed people can't steer | Everyone | Every card says why it is shown and offers Not interested, See fewer from this YuhTopic and Report one tap away |
| Live content reaching the wrong people | Everyone | YuhLive shows only YuhPubs and YuhEvents the person may see (`maySeePub`, event audience rules), never across a block; Report stays on every live stage |
| Offline or failed rows looking empty or broken | Everyone | A row with nothing is left out; a failed row says Couldn't load · Try again; offline says so and shows what is on the phone |
| A live picture showing something it shouldn't | Everyone watching, the host | Stills come only from the host's own app while live and the camera is on; each is rebuilt from its pixels and scanned like every picture before anyone sees it (refused ones never show; held and escalated ones stay only for the safety team); only the newest shown still is kept and every one goes when the live ends; people who may not watch never get it (`maySeePub`, event audiences, blocks) |
| A YuhEvent cover used to mislead or to share contact details | Everyone | The cover is a picture checked like every picture (contact and payment details refused); Report stays on the event; only its host can add, change or remove it |
| Sign language or New voice used to game attention | Everyone | Sign language is the creator's own honest mark and can be reported like any wrong label; New voice is worked out by the server from posting dates only (a creator's first 5 videos, for 30 days), never a number and never bought |

## Safety risk assessment (S1): YuhChat, YuhYarn replies and Ask stickers (owner, 2026-12-23)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Unwanted contact and grooming | Everyone, young people most | Only people who keep up with each other can write; the age check comes before writing; Block ends the chat for both; teen accounts keep their rules. |
| Scams and moving people off YuhShi | Everyone | Phone numbers, addresses, other apps and payment details are refused; no gift button in a chat; 30 messages a minute at most; Report on every message, with the evidence kept. |
| Harmful pictures and words | The person who receives them | Photos, videos and sound files are checked before they show; Kind Words asks once before words that may land hard. |
| Pressure through Ask stickers | Viewers of a YuhYarn | The same rules as messages; answers go to the creator alone; nobody is told who watched. |
| Learning that someone left you out | People not chosen to reply | They read "Replies are off", the same words as when replies are off for everyone. |
| Staff reading private messages | Everyone in a chat | Only a reported message, with up to 5 on each side, opens in the Console; it opens by hand and every look is recorded. |
| A wrong translation | The reader | "Translated from … · Rate"; one low rating has it made again, and only a version that passes the checks replaces it; nobody at YuhShi reads the message for it. |

## Safety risk assessment (S1): YuhAssist (2026-12-23)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Wrong advice | Everyone | Written answers from YuhShi's own help and approved YuhBlog posts only; with no answer it says so and never guesses. |
| Someone in danger asking a tool instead of a person | People at risk | Safety questions come before everything else and lead to Get help now. |
| Pressure from suggested words | People new to a chat | Tips put words in the box and never send; one tap turns them off. |
| What someone asks being kept or seen | Everyone | The question is answered on the phone, never sent, never kept; sending it as YuhFeedback is the person's own choice, and they see it first. |

## Safety risk assessment (S1): YuhLetter (2026-12-23)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Signing up someone else | Anyone with an email address | Nothing but one confirming email until they confirm with a button; at most one every 10 minutes for an address and 200 waiting an hour; deleted after 48 hours. |
| Finding out who gets it | People on YuhLetter | The same answer for every address; staff see totals only. |
| Being followed by email | People on YuhLetter | No tracking pixels or tracked links; the pictures have the same address for everybody; the email reads whole with pictures off. |
| A wrong issue sent to many people | Readers | A second staff member approves each issue; posts are read again when it is sent, so corrected ones are corrected and withdrawn ones are left out. |
| Not being able to leave | People on YuhLetter | Unsubscribe in every email, and the mail app's own button; the address is deleted at once, and with the account. |

## Safety risk assessment (S1): message signs, "the bridge" (owner approved, 2026-12-23)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| Pressure to answer | Everyone in a chat | Read and writing can each be switched off and work both ways; no last seen and no time of reading. |
| Being watched | People leaving someone, or avoiding them | Only between people who keep up with each other, never across a block; switching Read on again never tells about earlier messages; what someone is doing is never stored. |
| A group knowing who has not read | Members of a YuhSpace | "Read by" one name and "others", never how many and never who has not; only among people who share Read; only the writer sees it. |
| Signs that can't be told apart | People with low vision or colour blindness, screen reader users | Each state has its own shape and is read aloud in words; everything is still with reduced motion. |
## Safety risk assessment (S1): reports and blocks from calls with no connection (M, 2026-12-23)

| Risk | Who could be hurt | What stops it |
|---|---|---|
| A report made as the connection drops is lost, while the screen says it was sent | Anyone reporting someone in a YuhHop, YuhGo, G-YuhGo, YuhPub, YuhEvent or YuhSpace room | It is kept on the device with the last seconds of the picture and tried again every few seconds, also after YuhShi was closed; if the call is gone it goes as a report about the person. The words say it is still on the device. |
| A block that never arrives | The same people | It joins what waits to be sent, like a block made anywhere else. |
| A refused report looks sent | The same people | The reason shows over the button and the sheet stays open. |

## Safety risk assessment (S1): the fourth, fifth and sixth joins (2026-12-24; rows as each build session wrote them)

### YuhSupport, the Help centre and live help (M1)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Someone in danger waiting for support | Anyone | Danger words show Get help now and come first |
| People pretending to be support | Everyone | The warning in every conversation; YuhShi support never asks for a password, a code or a card number |
| Staff looking where they shouldn't | People who wrote | Every opening is recorded; a YuhCart is seen only inside a conversation the person opened about it |
| Private details in emails | People who wrote | No words in lists or emails; card and ID numbers are refused |

### Search for people, videos and apps, and being found (M1)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Finding someone who doesn't want contact | People found | Blocks work both ways; a result never opens a message; being found by name can be switched off |
| Copying out every name | Everyone | 90 searches a minute |
| Names made to look like someone | Everyone | Only age-checked people are found by name |

### Alerts and emails (M1)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| An alert read by someone else on the device | Everyone | Only where switched on, never on a shared device, ended with the sign-in; never a message's words, a count or a sum; names can be hidden |
| False emails pretending to be YuhShi | Everyone | The safety word in every email; links only to yuhshi.com; no email asks for a password, a code or money |
| An email changed by someone else | Account owners | The old address is told |
| Too many emails | Everyone | Limits and quiet hours; a pause for a kind that goes wrong |

### YuhHop's places (M2)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A person seeking one country to target its people | People in that country | Both people's choices must fit; age checks, reports and blocks apply; the new-account daily cap holds; nothing shows how many people are waiting anywhere |

### YuhShi Day (M4)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A rush of strangers brings abuse | Everyone | Adults only; reports, blocks and Kind Words as always; a call that ended in a report or block never earns the stamp; staff can pause a part |
| People feel ranked or pushed | Everyone | No counts, streaks or winners; two notices at most |
| A phone's clock is changed to stretch the day | Everyone | The time zone stays once the day has begun anywhere |
| The world recap points at someone | People in small countries | A country is named only from 5 people |

### Inviting friends (M4)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| An invitation used to follow or control someone | People who join | The sender is told nothing unless the person says so; blocks work both ways |
| Unwanted messages | People outside YuhShi | YuhShi writes to nobody and reads no contacts; at most 10 open invitations |
| A note with contact or payment details | Readers | Refused; the page has Tell us |
| People chase numbers | Everyone | No counts or rankings; one thank-you |

### Paid YuhEvents and recordings (M5)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A paid event that never happens | Buyers | The partner holds the money; it goes back by itself |
| An event opened for a minute to keep the money | Buyers | 2 days to report a problem before the host's part is ready |
| A host takes everyone out after they paid | Buyers | The same report; a person decides |
| Being recorded without knowing | People on stage | Told on the page, in the room, and before going on stage |
| A harmful recording | Everyone | The image scan and copyright check first; an escalated one is kept only as evidence |
| Reselling tickets | Buyers | One each, tied to the account |

### YuhGifts, the Gift Shop (M5)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Spending more than someone wants | Buyers, families | Limits, a day to think, breaks that can't be shortened, giving back; no offers or pressure |
| A stolen card turned into money through gifts | Card owners, receivers | Age check, new-account limit, the hold, signals to a person, then the payout's own checks |
| Two payments at once passing a limit | Buyers | Checked again when paid; the second goes back |
| The last gift sent twice, or sent and given back | Buyers, YuhShi | One change at a time in the database |
| Pressure on creators or fans | Everyone | Receiving is off until turned on; no public values, totals or rankings |

## Safety risk assessment (S1): the seventh join

### Games (Swap Games, Group YuhShi, Spin the world, World quiz)

| Risk | Who | What is done |
| --- | --- | --- |
| A drawing or video shows something harmful | Both people | Checked like every turn's photo and video before the other person sees it |
| Contact or payment details in a clue or answer | Everyone | Refused in groups, and in a game's answers and guesses |
| Strangers in a group put pressure on someone | Everyone | Only people who asked and passed the age check; blocks and earlier safety concerns keep people apart; Report, Block and Leave in the group; nobody is told who left |
| Games make people chase numbers | Everyone | No scores, streaks, counts, timers, points or gifts |
| A tradition or country is mocked | Everyone | Report and block; the word lists hold only everyday things |

### Shop pages on yuhshi.com

See `apps/api/README.market.md`, "On yuhshi.com": off until the maker turns it on, only after a person approved the thing, never a price, count or star, and no record of who reads a page.

## Safety risk assessment (S1): the eighth join

| Risk | Who | What is done |
| --- | --- | --- |
| Being filmed or heard without knowing | Everyone | The dot while the camera or microphone is on; nothing opened before it is needed; Quick hide turns them and all sound off at once |
| Pressure to show yourself | Everyone | Sound only or text is offered at the same size as the camera |
| Someone seeing the screen in a dangerous moment | Everyone | Quick hide |
| A tip in a call pushes a conversation somewhere unwanted | Both people | Tips are fixed, reviewed lines, never personal, never on a sensitive topic; off in one tap |
| Listening in calls for profit | Everyone | Tips are chosen on the phone from captions already shown; nothing is kept or sent |

## Safety risk assessment (S1): the ninth join

### YuhAds

| Risk | Who | What is done |
| --- | --- | --- |
| Scams and false claims | Everyone | Word lists in 5 languages, a person for the first ad and every new page, reports stop an ad at 3 |
| A page that changes after approval | Everyone | Opened again every day; a password field or another address stops the ad |
| Following people | Everyone | No ids kept with views; each ad's codes can't be compared with another's |
| An ad taken for YuhShi's own words | Everyone | "Ad" on every one; YuhShi's name can't be used |
| Staff deciding for a friend | Businesses | Not on their own business; every decision is kept |
| Questions used to reach people | Members | The business never sees who asked, contact details are refused, answers come through YuhShi |
| Ads crowding the app | Members | One ad in any 5 minutes across places; none on Plus, Lite, Data Saver or in the first week |
| Space members surprised by ads | Members | Off unless the founder or an owner switches them on, and each says Ad |

### Asking the room and watch parties

| Risk | Who | What is done |
| --- | --- | --- |
| Harmful words shown to the whole room | Everyone | Only the host can show one; Report beside it for everyone, with Block; the host can take it off at once |
| Contact or payment details in a question or answer | Everyone | Refused by the server |
| Someone taken out or blocked keeps writing | Hosts, watchers | They cannot answer, and what they wrote no longer shows |
| People feel ranked or pushed | Everyone | No numbers, scores, timers, points or gifts; the host never sees who has not answered |
| A video reaches people it was not meant for | Creators | Only videos posted to Everyone; each app asks for the video itself; blocks still apply |

### Buttons on alerts

| Risk | Who | What is done |
| --- | --- | --- |
| Someone else taps a button on a locked screen | Everyone | No button opens a chat, pays, or changes anything that can't be undone in Settings; alerts stay off on shared devices |

## Safety risk assessment (S1): the tenth join

### YuhCampaign

| Risk | Who | What is done |
| --- | --- | --- |
| Hidden advertising | Everyone | The label goes on with the video and stays; the creator can't post for the campaign without adding the video there |
| Bought opinions, likes or reviews | Everyone | Refused in every brief by a person; the page says the opinion stays the creator's own |
| Work without pay | Creators | The money is held before the creator starts; silence counts as accepted after 7 days |
| Pay without work | Businesses | The review days start only when everyone can watch; taken down early, the money stays held |
| Moving people to other apps to cheat them | Both | Contact details, links and payment details are refused in briefs, applications and messages |
| Children | Young people | Age-checked adults only |

### Keep ups, Important Lives and event reminders

| Risk | Who | What is done |
| --- | --- | --- |
| Creators pressing people with alerts | Everyone | One Important Live a week, never past Nothing, a pause or Live switched off; no counts |
| Learning who has gone quiet | Everyone | Nothing about anyone's choices is ever shown to the other person |
| Giving away where a host is | Hosts | Countries only, chosen each time, "Don't say" at the start |
| Missing a changed time that was paid for | Ticket holders | Changes always reach them |

### Mini apps over a call, YuhAssist's games in lives, YuhShi's own camera

| Risk | Who | What is done |
| --- | --- | --- |
| A mini app listens to or films a call | Everyone in it | It is never told about the call; the seal is tried over a call too, with the camera already allowed for YuhShi |
| A game shames someone for a wrong answer | Everyone | Nobody, the host included, is told who was right or how many |
| A question offends or is disputed | Everyone | Only facts YuhShi already shows; places whose status people disagree on are never asked about |
| The camera stays on after Quick hide | Everyone | Quick hide closes it at once and leaves nothing half taken |

### The YuhSupport desk, with YuhAssist

| Risk | Who | What is done |
| --- | --- | --- |
| Two staff answering one person differently | Members | One person takes a case; taking over is noted |
| Someone joins cases to see another person's | Members | Only cases of the same signed-in person, never signed-out ones |
| A machine answer taken for a person | Members | YuhAssist is labelled, isn't a person and never writes in the conversation; danger never gets an answer from it, only Get help now |
| Notes that hurt the person | Members | Written knowing the person can download them; no card or account numbers |

## Safety risk assessment (S1): the eleventh join

### Keep up with more than people

| Risk | Who | What is done |
| --- | --- | --- |
| Being found through what you follow | Everyone | Nobody sees anyone's choices: not shops, teachers or the people who run a YuhSpace |
| Pressure from many groups | Everyone | One line for each in the round-up, never how many; everything can be paused at once |

### YuhInsights, YuhSurvey, calls, YuhDrop and the virus check

| Risk | Who | What is done |
| --- | --- | --- |
| Someone is recognised from numbers or answers | People who buy or answer | Groups of 5, steps of 5, no country that gives the rest away, words in no order |
| A survey used to collect contact details | People who answer | Refused while typing, a person reads each one, phone numbers and links refused in answers too |
| Paid too little, or not at all | People who answer | US$8 an hour at least, time worked out from the questions, all of it paid before the survey opens |
| Answers without reading, for the money | Businesses | Speed and sameness ask a person to look; one survey at a time, 10 a day |
| A business refusing good answers | People who answer | It can only ask YuhShi to look; an appeal goes to someone else |
| Staff deciding for a friend | Everyone | Not on their own business, never on their own answers; whose answers they are is never shown |
| Someone in danger writes it in everyday words and finds nothing | Members | Everyday ways of saying it, in each language, lead to Get help now first; each language is tested with them before it ships |
| An app learning who is in a call | People in a G-YuhGo | It runs in the sealed frame with only what the person switched on; the call is never passed to it |
| Shown clearly in a YuhDrop without having answered | People in a dropped call | A notice asks, with one reminder; without a yes only the blurred copy shows |
| A harmful file sold, handed over or run | Buyers, clients | ClamAV on YuhShi's own server (owner, 2026-12-24): once it runs nothing is approved unchecked, clean files are checked again each month, and a harmful one is stopped for everyone and whoever has it is told. Until then files say Not checked for viruses |

## YuhDuet, wing reactions and payments a bank asks back (2026-12-24)

| Risk | Who | What is done |
| --- | --- | --- |
| A YuhDuet mocks or bullies the person in the first video | Creators | Off by default; the creator sees each one first and no other member can; Report beside it; taken down at any time |
| Someone keeps sending YuhDuets to wear a creator down | Creators | At most 3 waiting from one person; blocking ends them all; the switch stops new ones |
| People who can't agree are shown in a YuhDuet | People in calls, minors | Never from a call, a YuhYarn, a YuhLesson or another YuhDuet; both people have passed the age check |
| A blocked person sees or uses the video | Both | Refused across a block, both ways, for making and for watching |
| A copy leaves YuhShi before the yes | Creators | No saving or sharing out until then; afterwards only where the first video allows saving |
| The maker feels shamed by a no | Makers | Told once that it isn't shown, never why; never public |
| A wing reaction used to bother someone, or to chase numbers | Both people | Four kind phrases only, one for each turn, no notice, nothing counted; blocking ends it |
| A stolen card | Buyers, sellers | While a bank asks, paying stops, the seller's part waits and gifts don't arrive |
| Money given back twice, or a false notice from a bank | YuhShi, sellers | YuhShi's own refund waits while a bank has the money; the signature is checked and the partner is asked anyway |
| Private things sent to a bank | Buyers | The facts are written by the server from the order; staff see them first and are told what never to add |
| Staff deciding for themselves | Everyone | Refused for their own payment or sale; every step is kept |
| A banned person joining again after deleting the account | Members | Every way of signing up, and adding an email or number, asks the fingerprints kept for two years; a mistake goes to YuhSupport |

### YuhCheck

| Risk | Who | What is done |
| --- | --- | --- |
| A link leads to a harmful or look-alike site | Everyone | The site is shown before it opens; YuhShi's own list, look-alike names, hidden parts and short links are stopped, and known harmful sites once Google Web Risk is connected |
| "Nothing harmful found" read as "safe" | Everyone | It never says safe; the page says it finds a lot, never everything |
| Links used to learn who opened them | Everyone | YuhShi's server looks, the site never sees the person's address before they choose to open it; who asked isn't kept, and the partner never hears it |
| "Don't ask again" used against someone | Everyone | Never offered for a link another person sent, never for a stopped site, and it ends after 30 days |
| A good site or file stopped by mistake | Creators, businesses | YuhSupport and a second person can undo it; the public page yuhshi.com/yuhcheck says how |
| Staff blocking or trusting for a friend | Everyone | Every step is logged; trusting or undoing needs a second person |
| False reports to stop a site | Businesses | A report never blocks by itself; a person decides, and nobody sees who reported |
| A harmful file sent to be checked | YuhShi | It is read once by the virus server and deleted; 10 a day, 25 MB, never given to anyone |
| The check is down or not connected | Everyone | It says so, and the person decides; nothing pretends to have been checked |

### Posting to other platforms, lenses, staff access

| Risk | Who | What is done |
| --- | --- | --- |
| Someone posts another person's video elsewhere | Creators | Only your own videos can be posted |
| Copyright on other platforms | Creators | Videos with music are refused; the copyright check already ran on YuhShi |
| A stolen key to an account elsewhere | Creators | Sealed on the server, never on the phone; disconnecting or deleting the account deletes it |
| A hidden paid partnership elsewhere | Viewers | The label goes with the post and into the platform's own paid label |
| Posting to the wrong people on TikTok | Creators | Who can see it is chosen each time, with no default |
| A sacred design is offered as decoration, or a stereotype | The people it belongs to | Refused when added; two advisors from that culture must say yes, one no stops it; taken down at once when reported |
| Flashing harms someone | People with photosensitive epilepsy | Lights change slowly, well under three flashes a second; still with reduced motion |
| Beauty effects and face data | Everyone | No face is looked for; the middle of the picture stays clear |
| Staff read what they don't need | People who write to YuhSupport | People who answer YuhSupport have their own role |

### YuhLive Support finds a helper by itself, the private test address, open-source credits

| Risk | Who | What is done |
| --- | --- | --- |
| A helper is found and harassed outside YuhShi | Staff | First name or work name only, the emblem in place of a photo |
| Danger waits behind other chats | Members | It goes first, to anyone here when the safety team isn't, and to a senior after an hour |
| A blocked or reported person is given the chat | Members | Never offered to them |
| Strangers find the test address | The owner and staff | One password before anything shows, ten tries a minute, never in search engines; test partners only, never real people |
| Reasons for leaving point to someone | People who left | Totals for a month only, nothing under 5, never with a name |

## Safety risk assessment (S1): the fifteenth join

| Risk | Who | What is done |
| --- | --- | --- |
| A shop pretends to be a brand, or shares contact details | Buyers | A person reads the name and words first, YuhShi's own name is refused, Report, and words taken down everywhere at once |
| Partners make false claims or send unasked messages | Everyone | A person approves each partner; they can be paused or ended with a reason; the page people land on is YuhShi's own and says who earns what |
| Someone earns from their own payments | YuhShi | Own payments never count, and a share waits 30 days |
| Sites that look like YuhShi | Everyone | In the partner rules; YuhCheck stops look-alike names |
| A home or family shows to a stranger | People in calls | Background blur in every call, remembered, and on from the first moment; the picture is covered whenever the outline is lost |
| A finished video shows the real room | Creators | A video whose background could not be changed is not sent on |
| Face data | Everyone | The model knows only "a person or not", on the device; nothing is kept |
| The nudity check is dodged with a lens | People in YuhHop | The check looks at the picture as it arrives, with the lens in it |
| A status note promises too much or blames someone | Everyone | Plain words only: no time promised, no cause or name; lines people have read are never changed |
| A look-alike sign-in page asks for a YuhShi account | Everyone | Only companies two people at YuhShi checked go live; the screen names the real site; YuhShi's own pages refuse to be shown inside another |
| Companies compare who their customers are, or misuse an email address | People who continue with YuhShi | A different sign-in ID for each company; a forwarding address that takes mail only from the company's checked domains and stops in one tap |
| A company keeps access after someone disconnects | People who continue with YuhShi | Every key ends at once and the company is told; keys live briefly, and one used twice ends them all |
| A mini app shown in a G-YuhGo learns who is there, or pushes people to join | People in the call | It gets numbers, never names, and never sees or hears the call; each person chooses Join, and nobody is told who didn't |
| A place's page takes a side about its status | People there | Every place has the same page from the shared list; no word says whether it is a country or a territory |
