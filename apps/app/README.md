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
