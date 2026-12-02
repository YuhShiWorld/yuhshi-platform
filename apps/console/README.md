# @yuhshi/console — staff console (private side)

Staff-only screens. Each person sees only the parts their role allows (whoami returns their roles).

- **Reports** and **Appeals** (role `safety`, W4.3): reports urgent first then oldest, never showing who reported or any real name; outcome on the Community Guidelines levels and the rule chosen from `registers/safety.v1.json`; appeals only for a reviewer who did not decide. Screen checks: `checks/l20.py`.

Partner connections (role `connections`, Master Blueprint L21):

- **Partners**: every connector from `registers/connectors.v1.json`, with the ready request message, keys pasted once into the vault (never shown again), tests, countries switched on (test before live), the signed contract, two-staff approval for live, and unplugging.
- **By country**: one country at a glance from `registers/coverage.v1.json`, with each partner's next step.

Served at `https://app.yuhshi.com/staff`. Sign-in is by passkey only; the API refuses the private side to anyone else. Pages are never indexed and keep nothing on the device beyond the existing sign-in cookie.

Local preview: run the API, then `YUHSHI_API_ORIGIN=http://localhost:3000 pnpm --filter @yuhshi/console dev` and open http://localhost:3100/staff.

## Safety risk assessment (S1): video review (L28, W6)

| Risk | Who could be hurt | What stops it |
| --- | --- | --- |
| Reviewers deciding without looking | Creators, members | Post and Remove stay off until the reviewer opens the video |
| Bias against a creator | Creators | Reviewers see the video, its words and the country, never who made it; never their own videos |
| Removal with no reason the creator understands | Creators | Removing needs a Community Guidelines rule from the translated list; the creator reads it in their language and can ask once for a person to look again |
| Held videos waiting behind routine ones | Members | Videos held by a check come first, then the oldest |
| Reviewers exposed to harmful video by surprise | Staff | Videos start muted and load only when opened; child-safety matches never reach this queue (kept as evidence for the urgent process) |
