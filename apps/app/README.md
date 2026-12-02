# @yuhshi/app

The Yuhshi app (W3): one codebase (Expo SDK 58, React Native 0.88, react-native-web) for Android, iOS, Lite and the web app at app.yuhshi.com.

## What is in it

- **Five tabs** from `registers/navigation.v1.json` (World, Discover, Yuhshi, Phrasebook, Profile), each with its own history. Every screen has an address on the web and a parent chain, so Back, reload and shared links always work. Unknown addresses show "We can't find that page" with Back and Go to Home.
- **Sign-in** in the ways-in register's order: email link, username, passkey (web), then Google, Microsoft and Apple where they are connected for the person's country. "Last used" beside the last way. Results of outside sign-in in plain words. Signed-in addresses opened while signed out come back after sign-in.
- **Settings**: language and country (currency follows the country only), display (theme, Lite mode, media on slow connections), security (devices, sign out everywhere, ways in, passkeys), storage (what is kept on the device against the register's budgets, every waiting change with its status) and sign out.
- **Offline first** with `@yuhshi/sync`: IndexedDB on the web, SQLite on phones and Lite. The app opens signed in with no connection. Work kept locked on a shared phone is sealed with its owner's key from Yuhshi (`GET /v1/me/lock-key`), held only in memory.
- **Words** from `@yuhshi/i18n`. Arabic is a draft for right-to-left checks and shows only in preview builds until language advisors review it.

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

## Safety risk assessment (S1): Get help now and Age check (W4.4)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A wrong or dead crisis number in a crisis | Anyone reaching out, or worried about someone | Numbers only from `registers/crisis.v1.json`, each checked against the government, the service or its network with the page and date; the register test fails if a source or date is missing; a country cannot open while its entry is missing or older than 180 days |
| Help is out of reach when it matters | People without a connection, or not signed in | The register ships in the app (works offline); Get help now is one tap from Settings > Safety, from the sign-in page and from Report someone when self-harm or threats are chosen |
| Emergency services are delayed by a helpline | People in immediate danger | The emergency number is always shown first, with a Call button, before any helpline |
| Call costs stop someone calling | People with little credit | Each number says Free or Normal call rates, as its source states; free numbers listed first |
| Opening help is seen or used against someone | People in crisis, and people on shared or watched phones | Opening the screen is never logged, counted or sent; calls and messages go straight from the phone; Quick hide works on this screen |
| Numbers shown for a country Yuhshi hasn't checked | People in countries without an entry | No guessed numbers: the screen says so, tells them to call their local emergency number and links an independent helpline directory |
| An age check keeps sensitive data | Every member | Only adult yes, method and date are kept; no birth date, ID or face picture reaches Yuhshi; nothing at all is kept about a check that does not pass |
| A device fakes a passed age check | Members, especially anyone under 18 | Only the server writes `age.check_passed` after the partner's answer; devices that send it are refused (`forbidden`) |
| Returning from the partner lands on a missing page | Members finishing the check | The partner returns people to the app's Age check screen (app.yuhshi.com/settings/age-check), which finishes the check |

## Safety risk assessment (S1): Picture and Yuhshi avatar (L26, W3)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A photo gives away where someone lives | Members | The phone crops, shrinks and re-encodes the photo (`expo-image-manipulator`), which drops location and device data; the server removes any left and checks it before anyone else sees it |
| A photo reaches people the member didn't choose | Members | "Who can see your photo" on the same screen (connected by default, everyone, only me); others see the avatar or initials; blocked people see nothing |
| Pressure to pay or show status through avatars | Everyone | Every part is free and from `registers/avatars.v1.json`; no ranks, badges, frames, counts, gift-earned or paid parts (test) |
| Avatars that copy the Yuhshi logo or real people | Members, Yuhshi's brand | Only Yuhshi's own shapes: leaf-wings (never the logo's three wings or emblem), no faces, skin tones or bodies (register `never`) |
| Losing work offline | Members on weak connections | The choice and avatar are saved on the phone and sent through the outbox; a photo needs a connection and says so honestly |
| Heavy downloads on Lite | Members with little data | Avatars are under 2 KB vectors drawn on the phone (tested for all 5,184 combinations), flat on Lite; photos 256 px on Lite |

## Safety risk assessment (S1): Cover photo and Yuhshi cover (L26, W3)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A cover photo shows a home, street sign, school or plate | Members, especially young members | Cropped to 3:1, shrunk and re-encoded on the phone (no location or device data); Yuhshi's own scan checks it before anyone else sees it, and refused photos say why (for example contact details) |
| A cover photo reaches people the member didn't choose | Members | "Who can see your cover photo" on the Cover screen (connected by default, everyone, only me); everyone else sees the Yuhshi cover or the plain cover; blocked people see nothing |
| Covers used for contact details, ads or links off Yuhshi | Members, Yuhshi | The same picture rules as profile photos (`registers/photos.v1.json`, kind `cover`): contact details and off-platform links are refused |
| Pressure to pay or show status through covers | Everyone | Every cover part is free and from `registers/avatars.v1.json` `cover`; no paid, ranked or gift-earned covers (test) |
| Losing work offline | Members on weak connections | The cover choice and Yuhshi cover save on the phone and go through the outbox (`profile.cover_set`); a cover photo needs a connection and says so honestly |
| Heavy downloads on Lite | Members with little data | Yuhshi covers are under 2 KB vectors drawn on the phone (all 288 combinations tested), flat on Lite; cover photos 600 px wide on Lite and load only when a profile is opened |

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
| Saved files reveal location or identity | Members | The saved file is drawn fresh from Yuhshi's rebuilt copy (no location, device or account data); only a visible @username, which is the creator's own |
| Reposting as someone else's | Creators | The still Orbit Mark and @username are on by default; only a person's own photo can go without them |
| Gallery access abused | Members | Add-only permission on phones (Yuhshi never reads the gallery to save); the capture lives in the cache only until it is in the gallery |

## Safety risk assessment (S1): the photo editor (L27, W6.3)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Filters that lighten skin or treat skin tones differently | Everyone, especially people with darker skin | Every Yuhshi filter is tested in CI on the ten Monk skin tones: never lightens skin by more than 0.08 in perceived lightness, and the change across tones stays within 0.08; no face or body reshaping exists |
| Edits used to get around safety checks (text with contact details, hidden content) | Members | The finished picture is a fresh JPEG that goes through the same intake and Yuhshi's own scan, including the text check, before anyone else sees it |
| Fakes of real people | Members | No face swap, morphing or AI changes to people; effects are visual styles only |
| Exposing faces, plates or screens | Members and bystanders | Blur areas (pixelated so they can't be read back); the original on the phone is never changed or sent |
| Hard to use for some people | People using screen readers, keyboards, large text or right-to-left languages | Every control is a labelled button (no drag-only gestures), with Undo and Redo, "See original" as a button as well as hold, checked at 200% text and in Arabic |

## Safety risk assessment (S1): video and sign-language turns in the app (L27, W6.4)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| A video seen before it is checked | Members | The other person sees "A video is on its way" until Yuhshi's frame scan shows it; the player is only made once it is shown; the sender sees their own while it is checked, with words saying the other person can't yet |
| Heavy uploads on slow or paid data | Members on Lite and mobile data | Videos are made smaller on the phone (720p on Lite, at most 1080p); the size is said before sending; anything over 3 minutes or 32 MB is stopped on the phone with the reason; uploads need a connection and say so offline |
| Videos playing by surprise | Members, people nearby | Nothing plays by itself or loops; the person presses play; full-screen and sound controls are the device's own |
| Sign language missed | Deaf and hard-of-hearing members | The sender can mark a video as sign language; the other person sees "In sign language" in words, also read by screen readers, before and after it is checked |
| Layout breaking at large text or right to left | Members using 200% text or Arabic | The player takes the video's own shape and never grows taller than 480 points; every new state is in `checks/l20.py` (sending, added, checking, shown, signed) |
