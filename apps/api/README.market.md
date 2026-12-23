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
| Malware in a file | No programs in any category; every type is read from the bytes; zips are opened and refused if locked or if they hold a program; a person opens each file before approval | There is no malware scanner yet (the usual one is GPL, which G10 doesn't allow). Decide on a scanner with an allowed licence before the first priced sale |
| Illegal or sexual pictures | Every preview picture and clip frame goes through the image scan; the worst are kept as the law requires and pause the account | Pictures inside a PDF or zip are seen only by the reviewer |
| Selling someone else's work | Seller rules, a person's check, reports, take-down that a seller can't undo, the copyright notice route | Sound inside sold files isn't matched against the rights registry yet |
| Scams and items that aren't as described | Partner identity and payout checks, two staff approvals before a first priced sale, held payments, 3 to 7 days to report, 10 open orders for new sellers | None of this has met real payments yet |
| Taking people off YuhShi | Contact details and payment links are refused in titles, words and answers | A seller could write them inside a file; the reviewer looks |
| Harm to a culture | Culture items need the maker to say it is theirs, or an advisor's check | Depends on having advisors |
| Children | The age check comes before getting or selling anything; the checkout (session M5) must ask for it before a payment | |
| Harassment | Blocks hide both ways; no public comments or ratings; saving never tells the seller | |

No counts, ratings or bestseller lists are shown to anyone (rule 31).
