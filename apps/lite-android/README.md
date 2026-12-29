# YuhShi Lite for Android

The separate store listing of Master Blueprint P-F: "built from the same code, starting with only the core". It holds no
copy of YuhShi. It opens app.yuhshi.com full screen in the phone's own browser engine (a Trusted Web Activity), with
YuhShi Lite switched on, so it never falls behind and is always the same account, rules, prices and safety.

- **Android 8 and newer, phones with 1 GB of memory, under 25 MB** (owner, 2026-11-27). `phones.yml` builds it, refuses it
  above the size, and reads what it asks a phone for.
- **Parts** download when they are first opened, stay, and can be removed: `apps/app/src/kept-parts.ts`. "Manage space" in
  Android's own settings opens YuhShi's Storage page.
- **Alerts** come through YuhShi's worker and show as this app's own.
- **Without a browser that can do this** it opens in the phone's built-in web view.
- **The address bar goes away** only when app.yuhshi.com says that this app is YuhShi's: `liteCerts` in
  `registers/addresses.v1.json`, the SHA-256 of the signing key in Google Play (Setup, App signing).
- The icon is YuhShi's own. Whether Lite's icon carries the Lite tag is the owner's to decide (Master Blueprint, "Still to
  decide").

`gradle :app:assembleRelease -PyuhshiHost=app.staging.yuhshi.com` points it at the private address.
