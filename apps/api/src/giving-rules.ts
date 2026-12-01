/**
 * Giving safety rules (Master Blueprint L25, Giving framework sections 3 and 4; W4).
 *
 * Where a gift may be given, who may give and receive, the member's own limits and pause, and the fraud
 * signals that hold a gift for a person to review. Every number comes from registers/gifts.v1.json
 * (`rules` and `safety`). These are pure decisions over facts the server gathers; money moves only after
 * them (W7). A suspicious gift is never refused by a machine: it is held and reviewed by a person.
 */
import { giftNeverIn, isGiftPlace } from '@yuhshi/contracts';
import { giving as gifts } from '@yuhshi/registers/gifts';

const S = gifts.safety;
const R = gifts.rules;
const DAY = 86_400_000;

export type GiveRefusal =
  | 'place-not-allowed'
  | 'own-gift'
  | 'age-check-giver'
  | 'age-check-recipient'
  | 'blocked'
  | 'receiving-off'
  | 'country-closed'
  | 'giver-paused'
  | 'giver-restricted'
  | 'recipient-restricted'
  | 'new-account-limit';

export type ReviewSignal = (typeof S.review.signals)[number];

export interface GiveFacts {
  place: string;
  giverId: string;
  recipientId: string;
  valueUsd: number;
  now: Date;
  giverAgeChecked: boolean;
  recipientAgeChecked: boolean;
  blockedEitherWay: boolean;
  recipientReceiving: boolean;
  /** The recipient's country has receiving switched on (registers/countries.v1.json giving.receive). */
  recipientCountryReceive: boolean;
  giverRestricted: boolean;
  recipientRestricted: boolean;
  giverPausedUntil: Date | null;
  giverAccountCreatedAt: Date;
  /** Gift value the giver already gave this recipient in the last 24 hours. */
  givenToRecipientLastDayUsd: number;
  /** Gifts the recipient has received before (the first ones are held longer). */
  recipientGiftsBefore: number;
  signals: ReviewSignal[];
}

export type GiveDecision =
  | { ok: false; reason: GiveRefusal }
  | { ok: true; confirm: boolean; holdDays: number; holdReason: 'safety-hold' | 'review'; review: ReviewSignal[] };

export function isNewAccount(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() < S.newAccount.days * DAY;
}

/** Can this gift be given here, by this person, to this person? Refusals first, then the hold. */
export function decideGive(f: GiveFacts): GiveDecision {
  if (!isGiftPlace(f.place) || (giftNeverIn as readonly string[]).includes(f.place)) return { ok: false, reason: 'place-not-allowed' };
  if (f.giverId === f.recipientId) return { ok: false, reason: 'own-gift' };
  if (!f.giverAgeChecked) return { ok: false, reason: 'age-check-giver' };
  if (!f.recipientAgeChecked) return { ok: false, reason: 'age-check-recipient' };
  // Gifts never reach someone who blocked the giver, and never go to someone the giver blocked.
  if (f.blockedEitherWay) return { ok: false, reason: 'blocked' };
  if (!f.recipientReceiving) return { ok: false, reason: 'receiving-off' };
  if (!f.recipientCountryReceive) return { ok: false, reason: 'country-closed' };
  if (f.giverPausedUntil && f.giverPausedUntil > f.now) return { ok: false, reason: 'giver-paused' };
  if (f.giverRestricted) return { ok: false, reason: 'giver-restricted' };
  if (f.recipientRestricted) return { ok: false, reason: 'recipient-restricted' };
  if (isNewAccount(f.giverAccountCreatedAt, f.now) && f.givenToRecipientLastDayUsd + f.valueUsd > S.newAccount.maxGiveToOnePersonPerDayUsd) {
    return { ok: false, reason: 'new-account-limit' };
  }
  const review = [...new Set(f.signals)];
  const first = f.recipientGiftsBefore < S.holds.firstGiftsCount;
  const holdDays = review.length ? S.holds.reviewDays : first ? S.holds.firstGiftsDays : S.holds.webDays;
  return { ok: true, confirm: f.valueUsd >= S.confirmAtUsd, holdDays, holdReason: review.length ? 'review' : 'safety-hold', review };
}

export type BuyRefusal = 'age-check' | 'country-closed' | 'paused' | 'restricted' | 'daily-limit' | 'unused-limit' | 'monthly-limit' | 'new-account-limit';

export interface BuyFacts {
  amountUsd: number;
  now: Date;
  ageChecked: boolean;
  countryBuy: boolean;
  restricted: boolean;
  pausedUntil: Date | null;
  accountCreatedAt: Date;
  boughtLastDayUsd: number;
  unusedUsd: number;
  spentThisMonthUsd: number;
  /** The member's own monthly limit; null = none set (new accounts get the gentle default). */
  monthlyLimitUsd: number | null;
  coolingOff: boolean;
}

export type BuyDecision = { ok: false; reason: BuyRefusal; limitUsd?: number } | { ok: true; payAfter: Date };

/** Can this person buy gifts now? With cooling-off on, payment waits and can be cancelled. */
export function decideBuy(f: BuyFacts): BuyDecision {
  if (!f.ageChecked) return { ok: false, reason: 'age-check' };
  if (!f.countryBuy) return { ok: false, reason: 'country-closed' };
  if (f.pausedUntil && f.pausedUntil > f.now) return { ok: false, reason: 'paused' };
  if (f.restricted) return { ok: false, reason: 'restricted' };
  const fresh = isNewAccount(f.accountCreatedAt, f.now);
  const daily = fresh ? S.newAccount.maxBuyPerDayUsd : R.maxBuyPerDayUsd;
  if (f.boughtLastDayUsd + f.amountUsd > daily) return { ok: false, reason: fresh ? 'new-account-limit' : 'daily-limit', limitUsd: daily };
  if (f.unusedUsd + f.amountUsd > R.maxUnusedGiftsUsd) return { ok: false, reason: 'unused-limit', limitUsd: R.maxUnusedGiftsUsd };
  const monthly = f.monthlyLimitUsd ?? (fresh ? S.monthlyLimit.defaultNewAccountUsd : null);
  if (monthly !== null && f.spentThisMonthUsd + f.amountUsd > monthly) return { ok: false, reason: 'monthly-limit', limitUsd: monthly };
  return { ok: true, payAfter: new Date(f.now.getTime() + (f.coolingOff ? S.coolingOff.hours * 3_600_000 : 0)) };
}

export interface SignalFacts {
  sameDevice: boolean;
  sameCard: boolean;
  /** Accounts linked by the same verified identity, email or phone at the partner. */
  linkedAccounts: boolean;
  /** The recipient gave to the giver within circleDays. */
  recipientGaveToGiverRecently: boolean;
  givenLastDayUsd: number;
  averageDailyLast30Usd: number;
  /** The payment partner flagged the payment as risky (possible stolen card). */
  paymentRisk: boolean;
}

/** Fraud signals that hold a gift for review. Never a refusal on their own. */
export function fraudSignals(f: SignalFacts): ReviewSignal[] {
  const out: ReviewSignal[] = [];
  if (f.linkedAccounts) out.push('linked-accounts');
  if (f.sameDevice) out.push('shared-device');
  if (f.sameCard) out.push('shared-card');
  if (f.recipientGaveToGiverRecently) out.push('circle');
  if (f.givenLastDayUsd >= S.review.spikeMinUsd && f.givenLastDayUsd > S.review.spikeMultiplier * f.averageDailyLast30Usd) out.push('spike');
  if (f.paymentRisk) out.push('payment-risk');
  return out;
}

const normalise = (t: string) => t.toLowerCase().normalize('NFKC').replace(/[’']/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const phrases = Object.values(S.askingForGifts.phrases).flat().map(normalise);

/**
 * Words asking for gifts or offering something for them (rule no-scams). A match flags the text for a
 * person to review; it never hides, blocks or punishes on its own.
 */
export function asksForGifts(text: string): boolean {
  const t = ` ${normalise(text)} `;
  return phrases.some((p) => t.includes(` ${p} `));
}

/** When a self-pause ends: whole months from now, within the register's range; never shortened. */
export function pauseEnd(now: Date, months: number, current: Date | null): Date {
  if (!Number.isInteger(months) || months < S.selfPause.minMonths || months > S.selfPause.maxMonths) throw new RangeError('pause months out of range');
  const end = new Date(now);
  end.setUTCMonth(end.getUTCMonth() + months);
  return current && current > end ? current : end;
}
