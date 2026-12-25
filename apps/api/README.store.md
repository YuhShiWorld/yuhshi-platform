# YuhStore: written safety risk assessment (S1, as built)

Session M3, 2026-12-23. The plan for S1 is in `README.md`; this file says what was built and how each risk is met. The
rules are in `registers/store.v1.json` and `yuhstoreRules` (`@yuhshi/contracts`), the server in
`src/modules/store.ts`, `src/store/frame.ts` and `src/store/connect.ts`.

| Risk | What stops it | Tested in |
|---|---|---|
| An app reads more than it was allowed | One door (`useFor`): it answers only for a use the app was approved for and the member switched on, while the app is in YuhStore and theirs to use. What is never reachable has no name to ask by | `test/store.test.ts` |
| A mini app sends details out | Two sealed layers with no address, cookies, storage or network. The outer page decides where the inner one may go: nowhere. Frames with their own page (srcdoc) are refused by the server and by Trusted Types in the page, because they would get WebRTC back | `apps/app/checks/m3_frame.py`, in a real browser: 20 ways out, and a listener for direct connections |
| A mini app pretends to be YuhShi | YuhShi's own bar with the app's name and "What it can use" always stands above it; no camera, microphone, location or pop-ups | screen checks |
| A changed app slips through | People run only the version a person approved. A new file, new words or a new use waits for all four checks; a new use is asked of everyone again and one that was dropped is taken away at once | `test/store.test.ts` |
| A connected app is imitated or its keys are copied | Return addresses are checked whole against the approved list; PKCE and the app's secret, always both; codes work once for 5 minutes; a renewal used twice ends every key; keys are kept only as fingerprints; a wrong address is never sent to | `test/store.test.ts` |
| Forgotten access | A warning at 83 days unused and the end at 90; only the person opening it counts as use | `test/store.test.ts` |
| Family sharing shows what someone bought or uses | Off until the buyer turns it on for one app; the others read only that their family shares it, never who, and add it themselves; nobody sees who uses it; it stops across a block | `test/store.test.ts` |
| A business watches or controls its people through apps | It sees how many places are taken, never by whom; an app marked as not for work only says so on its page; nobody's own account, apps or progress are touched or told of; each person takes a place themselves and has their own switches | `test/store-team.test.ts` |
| Someone in a team spends the business's money | Only the owner can pay for places, through the one checkout, which shows the whole price; an admin sees no prices or payments; money back for 14 days | `test/store-team.test.ts` |
| Scams and hidden costs | Payments only through YuhShi's one checkout; free trials never charge by themselves and are told of 3 days before the end; money back for 14 days without a reason; the price is the one where the buyer lives | `test/store.test.ts` |
| Bought or fake reviews and rank | Only people who opened the app at least a day earlier; one review each; the developer can't review their own; stars from 10; no way to pay for a place; picks are chosen by people, at most 3, always labelled | `test/store.test.ts` |
| Harm found later | Safety staff switch an app off for everyone at once: it can't run, keys end, held payments go back and everyone who has it reads why | `test/store.test.ts` |
| Staff deciding for themselves | Nobody checks, picks or switches off their own app | `test/store.test.ts` |
| A virus in a mini app's file | The sealed frame, a person's check, and the virus check every shop file gets; a harmful one is switched off for everyone at once | `src/market/file-check.ts`; waits for its server |
| Harmful pictures | YuhShi's own scan on every icon and picture; anything about a child stops the account and is kept only as the law requires | same path as YuhMarket |
| Minors | Getting, making and connecting apps need the age check | `test/store.test.ts` |
| An app opened during a G-YuhGo sees, hears or learns about the call | It has no camera, microphone or network, and nothing tells it that a call is on or who is in it. `m3_frame.py` tries every way out over a call too, where YuhShi itself already has the camera | `m3_frame.py`, `apps/app/test/call-apps.test.tsx` |
| Someone is pulled into an app shown to everyone, or an app shown to everyone learns who is in the call | The others read one line and choose Join or Not now; nobody is told who said Not now. The app gets seats without a name and what people do in it, never an id, a name, a country or how many are in the call. Someone without the app gives it nothing of theirs and nothing is kept for them | `apps/api/test/store.test.ts`, `apps/app/test/app-together.test.tsx`, `m3_frame.py` |
| Someone uses the shared messages to flood, to write as another person or to go on after the app is stopped | Only messages from people the server gave a seat are heard, each counted as its own seat, with limits on size, number and pace on both ends (`registers/store.v1.json` together). The server works out at every look whether the app may still be shown, so it ends with the call, the person, or an app switched off | `packages/registers/test/together.test.ts`, `apps/api/test/store.test.ts` |
| People write to each other through a shown app, outside YuhShi's reports | Only people already talking in the call can join; Report this app is in the sheet. What travels is not kept, so a report reaches YuhShi without it. **Open, low:** staff try every such app as two people before it is approved | Console check "Tried with two people" |

**What remains.** A browser without Trusted Types (older than about 2025 to 2026, by engine) relies on the server's
refusal and the staff check alone against a hidden WebRTC frame; the most such an app could send is what the member
switched on for it. A connected app's own site is outside YuhShi: once a member lets it know their name, YuhShi can end its
access but can't take the name back, which the privacy label and the four checks are there for.

**Accessibility.** Every switch has its own name and hint, the warning before access ends is in words, the running app's
frame has a title, and "works with a screen reader, a keyboard and large text" is one of the four checks on every app.
