# YuhMarket: how it works and its safety risk assessment (S1)

Built by session M3, 2026-12-23. Code: `src/modules/market.ts`, `src/market/`. Rules: `registers/market.v1.json`, `registers/orders.v1.json`.

## How it works

- Digital things only: files, licences and monthly packs, in the 43 registered categories. Services, lessons, live sessions and tickets are pointed to where they live. No physical goods and no addresses anywhere.
- Nobody sees an item until a person on the staff has approved it. An edit waits the same way while the approved version stays on sale; a change of price alone goes live at once.
- The preview is clean at normal size. Zoomed in or downloaded it carries the YuhShi mark and the seller's @username (a spoken tag in sound), drawn on the server. The original goes only to people who have the item.
- An order moves by recorded steps. The licensed partner holds the money; YuhShi never does. A problem stops the payment until the seller answers or a reviewer decides, and an appeal goes to a different reviewer.

## Risks and what stops them

| Risk | What stops it | What is left |
| --- | --- | --- |
| Malware in a file | No programs in any category; every type is read from the bytes; zips are opened and refused if locked or if they hold a program; every file goes to the virus check (`src/market/file-check.ts`), and once it runs nothing is approved before its files are checked; a harmful file comes off sale at once and nobody can open it, staff included; a person opens each file before approval | The check is ClamAV on YuhShi's own server (owner, 2026-12-24), so no file leaves YuhShi. It is one engine and will miss some new viruses; clean files are checked again each month. Until the server runs, every file says it isn't checked. Files it can't look inside say so. A clean file wrongly found harmful has to be sent again as a new file |
| Illegal or sexual pictures | Every preview picture and clip frame goes through the image scan; the worst are kept as the law requires and pause the account | Pictures inside a PDF or zip are seen only by the reviewer |
| Selling someone else's work | Seller rules, a person's check, reports, take-down that a seller can't undo, the copyright notice route | Sound inside sold files isn't matched against the rights registry yet |
| Taking an unpaid preview by screenshot | The mark on zoom and download, drawn on the server; on Android the preview's window refuses screenshots and recordings until it is paid for (`apps/app/modules/yuh-no-screenshots`), with no permission and without learning that anyone tried | iPhones and browsers can't block them; not yet tried on a real phone |
| Scams and items that aren't as described | Partner identity and payout checks, two staff approvals before a first priced sale, held payments, 3 to 7 days to report, 10 open orders for new sellers | None of this has met real payments yet |
| Taking people off YuhShi | Contact details and payment links are refused in titles, words and answers | A seller could write them inside a file; the reviewer looks |
| Harm to a culture | Culture items need the maker to say it is theirs, or an advisor's check | Depends on having advisors |
| Children | The age check comes before getting or selling anything; the checkout (session M5) must ask for it before a payment | |
| Harassment | Blocks hide both ways; no public comments or ratings; saving never tells the seller | |

## On yuhshi.com (2026-12-24)

Public pages for YuhMarket, YuhStore and YuhWork (`src/modules/shop-public.ts`, `publicPages` in `registers/market.v1.json`).

| Risk | What stops it | What is left |
| --- | --- | --- |
| Someone is found by a search engine without wanting it | Off until the maker turns on Show it on yuhshi.com for that one thing. Before that the link works for people who have it, and search engines are told to stay away | A copy a search engine already took can stay with it for a while |
| Something not checked, or taken down, shows | Only what a person approved shows, in its approved words. Paused shows nothing of it; removed, taken down or switched off answers 410, and its pictures stop in the same moment | |
| Copying the work | Clean pictures only up to 640 wide; no files, no sound, no zoom | A small picture can still be copied |
| Misleading prices | Free or Paid only, because the price depends on where the buyer lives and is shown in YuhShi | |
| Pressure and popularity | No counts, stars, bestsellers or countdowns | |
| Watching readers | No cookies, no outside scripts, no record of who read what | |

## Words in the reader's language (2026-12-24)

`src/market/words.ts`, for items, apps, services and the words in a piece of work (rule 40).

| Risk | What stops it | What is left |
| --- | --- | --- |
| Someone agrees to work on a wrong translation | A translated quote says that what was written first is what counts; See original is one tap; names of items and apps are never translated | A person may still not read the original |
| Private words of a piece of work reach someone else | Only its two people can ask, and each gets only what the other wrote; the translation is deleted with its writer's account | The translator (Google Cloud, once connected) reads the words to translate them |
| A bad or offensive translation stays | One low rating (work) or five (public things) has it made again, and only a version that passes the checks is used; five people calling it offensive hides it for everyone | |
| A writer doesn't want it | Their choice in Settings, Translating your words, and their kept words, count here too | |
| The YuhMarket row on YuhHome pushes people to buy, favours a seller, or learns from what someone looks at | One row, late on the page, newest first, one item from each seller; never paid for, no counts or sales. The server is asked only for the topic chip chosen. Not interested and Don’t show stay on the device. Never for someone new, where YuhMarket is off, or across a block | `apps/api/test/market.test.ts`, `apps/app/test/home.test.tsx` |

No counts, ratings or bestseller lists are shown to anyone (rule 31).

## Licences (2026-12-29)

Every licence bought gets a number (`src/market/licences.ts`, `src/modules/licences.ts`; rules in `registers/market.v1.json` `licensing`). A maker can let people ask for a licence of its own: the maker names a price, and it exists only once it is paid in the one checkout.

| Risk | What stops it | What is left |
| --- | --- | --- |
| Someone is found, or their dealings are shown, through a licence | The proof page is off until its holder turns it on, never in search, and shows the holder's public name only if they choose. Off, ended, taken down and not real read the same. Numbers have 8 random letters | Whoever is given the number can pass it on until the holder turns the page off |
| A false proof | The page comes only from YuhShi's own record, and ends when the money goes back, the time ends or YuhShi takes the item down | A printed page can be old or altered; the number says what is true now |
| People are taken off YuhShi, or pressed, in a request | Contact details, links and payment details are refused; one open request for an item, 10 in all, 7 days to answer; blocks close it both ways; no messages back and forth, no counts, no countdown | |
| A maker loses the item without meaning to | Being the only one is asked for in plain words, said again to the maker before they name a price, and happens only once it is paid; it ends with the licence | "For good" can't be undone by the maker; Help can look at it |
| Two people pay to be the only one at once | The item's row is locked while it is paid; the second payment goes back by itself | |
| A song is cleared for someone who may not use it | Only a commercial, extended or fitting licence of its own from the very person who registered the song clears it, only for its holder, never for a song from a copyright notice, and not after the item is taken down | A video already posted stays when the licence ends later |
| Someone sells rights they don't have | The person's check, seller rules, reports, copyright notices; a take-down ends the proof | Nobody can check every right. The wording waits for counsel |
