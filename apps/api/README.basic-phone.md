# YuhShi on basic phones: safety risk assessment

Register `registers/basic-phone.v1.json`; the menu is `packages/registers/src/basic-phone.ts`; the server is `src/modules/basic-phone.ts` and `src/basic`. Owner approved, 2026-12-25.

| Risk | What is done | What remains |
| --- | --- | --- |
| Someone else reads the phone | Only the kind of thing that waits, never words or a count; names only if switched on; the account opens only after the phone code; help and reports never come back after a dropped line | A phone may keep what was typed or texted; the pages say others may read it |
| A guessed phone code | 6 digits, easy ones refused, 3 tries and then a day locked; kept only as a slow hash; never the YuhMPay PIN or a password | |
| The number moves to someone else, or its SIM is taken | The phone code is still needed; a number proved by someone else leaves the old account; an unused link ends after 6 months | YuhShi isn’t told of a new SIM; ask the partner for that signal |
| Someone pretends to be the phone company | The partners’ addresses carry a key from the vault, compared in constant time and never written to a log | The partners don’t sign what they send; a leaked key must be replaced in the vault and at the partner |
| “I lost my phone” used against someone | It needs their linked phone and phone code; it only signs out and holds payouts for 24 hours, and deletes nothing | |
| A child or a person in danger | The emergency number stands above the question; the report is a safety case before anything else is asked, urgent ones first; opening help is never written down | A call can only say what the report is about, not the words |
| Texts used to annoy, or costly calls | At most 3 texts and 3 calls a day to a number, 20 answers, 100 sessions; nobody can send a text to another person; STOP ends everything at once | |
| Someone under 18 | The daily phrase asks first; a no keeps nothing; no contact with people is possible here | The answer is not checked |
| The phone company reads it | Said in the Privacy Policy: codes, texts and calls pass through the phone company and YuhShi’s partner | They are not encrypted end to end |
