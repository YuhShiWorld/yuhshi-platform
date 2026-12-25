# @yuhshi/site — pre-launch website

Homepage, facts page, "Bring YuhShi to my country" pledge and waitlist. Every title, description, address, breadcrumb, footer link and structured-data block is built from `@yuhshi/registers`; the tagline and copyright line come from `@yuhshi/contracts`.

Addresses (Address Framework): English at the root, every other language in a folder (`/fr/pricing`), never an automatic jump. Inside the site the pages live under `app/[lang]`; `proxy.ts` shows them without `/en`. Build every link with `href()`, `siteFolder()` or `siteHome()` from `@yuhshi/registers`, never `/${lang}`. `pnpm --filter @yuhshi/site dev`.

## Status
- Pledges are stored only when `PLEDGE_STORE_URL` is set. Until then the form says plainly "Sign-ups open soon. Nothing was saved."
- Hosting and the yuhshi.com domain are owner actions.

## Accessibility check
- Text uses rem and tokens; layout reflows at 200% text (no fixed heights on text).
- Skip link, labelled fields, `aria-invalid`, `aria-live` status, visible focus ring, 48 px targets.
- Respects `prefers-reduced-motion` and dark mode. `lang`/`dir` set on `<html>`; layout uses no left/right-only spacing that breaks RTL. RTL locales arrive with i18n.

## Safety risk assessment
| Risk | Mitigation |
| --- | --- |
| Email harvesting / spam sign-ups | Server-side validation; store adds rate limiting and double opt-in before launch |
| Emailing without consent | Consent box required server-side; only the opening-day email |
| Personal data exposure | Only email + country collected; no tracking scripts; `/api/` not indexed |
| Clickjacking, sniffing | `X-Frame-Options: DENY`, `nosniff`, strict referrer, camera/mic/location blocked |
| Search engines indexing people | Only the home and facts pages exist; no member page is public (YuhReach never-indexed rule) |
| Wrong facts in search and AI answers | Facts page and Organization data generated from the registers and contracts, tested |
| Ranking countries | Country list is alphabetical in the reader's language (`@yuhshi/geo`) |
