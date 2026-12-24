# YuhWork: safety risk assessment

Session M3, 2026-12-23. Rules: `registers/work.v1.json`; orders: `registers/orders.v1.json` (Orders and Delivery Framework, L18). Server: `src/modules/work.ts`, `src/work/files.ts`. App: `apps/app/src/screens/Work*.tsx`. Console: YuhWork and YuhWork safety.

## What it is

People offer digital services; others ask for a quote. A quote has up to 5 stages. Each paid stage is its own order, so held money, the 7-day look, problems, appeals and refunds are the ones YuhMarket already uses.

## Risks and what is done about them

| Risk | What stops or limits it |
| --- | --- |
| A seller takes the money and disappears | The licensed partner holds each stage's payment. Nothing is paid out until the buyer has the work or 7 days pass after a delivery. Late work can be stopped by the buyer with all the money back. |
| A buyer takes the work and says it never came | Every delivery, file, message and date stays with the order. The money goes to the seller by itself after 7 days without a problem; a reviewer decides problems, and either side may appeal once. |
| People are led off YuhShi, where nothing protects them | Contact details, outside links and payment details are refused in services, briefs, quotes, messages, deliveries and reasons. |
| Harmful, stolen or fake services | A person checks every service and every change before anyone sees it. Nobody checks their own. Safety can take one down at once; the seller's own switch can't bring it back. |
| Homework and exams, made-up reviews, adult content, fakes of real people | Not allowed: said in the rules people read, looked for in the check, and reportable. |
| Harmful files | A file's type is read from its bytes. Programs and locked zips are refused, also inside a zip. Pictures pass the image scan; a match with known abuse material goes to the urgent queue and keeps its evidence as the law requires. Once YuhShi's own virus check (ClamAV) runs, a file waits for its check before anyone opens it; a harmful one is stopped and both people are told. Until then, files say they are not checked. Nobody at YuhShi looks at these files first, so this check is their main protection, and one engine misses some new viruses. |
| Harassment in messages | Either person can report the other or block them. A block closes the conversation at once; agreed work can still be delivered, received or stopped. |
| Teenagers | Asking, offering and paying need the age check. |
| Staff looking at private work | A reviewer can open work only while it has an open problem or report, without either person's name, and each look is written in `work_looks`. |
| Pressure to accept or to rate | Saying no needs no reason and has no cost. There are no public ratings, counts, badges or paid places. |
| Money mistakes | The server works out every price and share. A payment makes its order once. Only the next stage can be paid, and only by its buyer. |

## Accessibility and access

Checked at 360, 390, 768 and 1280 px, light and dark, Arabic, and 200% text. Every button has words; the state of the work is said in words, never by colour alone. Messages ring once until the work is opened, however many there are.

## What waits

- Payments: the one checkout needs a kind for YuhWork stages (session M5). `stagePrice` and `fulfilStage` in `modules/work.ts` are ready for it. Until then the quote says that paying isn't open.
- Identity and payout checks: the licensed partners.
- Prices in the buyer's own currency: exchange rates.
