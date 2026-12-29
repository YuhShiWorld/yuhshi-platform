/**
 * Money contract. US dollars are the base currency (owner decision 2026-11-27); every price
 * is set in USD and converted per country. Amounts are integers in minor units (cents),
 * never floating point. Money decisions run on the server; devices only display.
 */
export const BASE_CURRENCY = 'USD';

export interface Money {
  /** Integer amount in the currency's minor unit (cents for USD). */
  minor: number;
  /** ISO 4217 code. */
  currency: string;
}

export function money(minor: number, currency: string = BASE_CURRENCY): Money {
  if (!Number.isSafeInteger(minor)) throw new RangeError('money must be a whole number of minor units');
  if (!/^[A-Z]{3}$/.test(currency)) throw new RangeError('currency must be an ISO 4217 code');
  return { minor, currency };
}

/** Purchasing-power price bands (Revenue & Pricing Plan, locked). */
export const priceBands = { A: 1, B: 0.6, C: 0.35, D: 0.2 } as const;
export type PriceBand = keyof typeof priceBands;

/** Band price in USD cents, rounded to the nearest .x9 ending people expect (e.g. 359 → 359, 210 → 209). */
export function bandPriceUsd(baseMinor: number, band: PriceBand): Money {
  const raw = Math.round(baseMinor * priceBands[band]);
  if (raw < 100) return money(Math.max(raw, 1));
  const charm = Math.floor(raw / 10) * 10 + 9;
  return money(charm - (charm - raw > 5 ? 10 : 0));
}

/** One side of a double-entry posting. Positive = debit, negative = credit. */
export interface LedgerLine {
  account: string;
  amount: Money;
}

/** A posting must have at least two lines and sum to zero in every currency. */
export function isBalanced(lines: readonly LedgerLine[]): boolean {
  if (lines.length < 2) return false;
  const totals = new Map<string, number>();
  for (const l of lines) {
    if (!Number.isSafeInteger(l.amount.minor) || l.amount.minor === 0) return false;
    totals.set(l.amount.currency, (totals.get(l.amount.currency) ?? 0) + l.amount.minor);
  }
  return [...totals.values()].every((t) => t === 0);
}

/**
 * Account names: `<owner>:<purpose>`, e.g. `user:usr_…:wallet`, `yuhshi:fees`,
 * `provider:escrow`. User funds come only from customers' payments (never from YuhShi).
 */
export function accountName(owner: 'user' | 'yuhshi' | 'provider', purpose: string, ownerId?: string): string {
  return ownerId ? `${owner}:${ownerId}:${purpose}` : `${owner}:${purpose}`;
}

/**
 * Plan prices in Band A, US dollar cents (Master Blueprint L2, Revenue and Pricing Plan, locked).
 * Other bands come from bandPriceUsd. Web prices; in-app store prices add the store fee (G2).
 * YuhShi 2.0 (owner, 2026-12-08): YuhPass replaces YuhShi Solo and Home (Fam replaces Home), adds Life;
 * yearly is about 4 months free on every tier (8 months' price, rounded to .99).
 * Prices raised for the features added since the 27 November lock, and the names set as family + tier
 * (owner, 2026-12-08: "I agree to all proposed prices"; YuhOrg Team · Business · Enterprise; YuhAddon Gift Pass).
 */
export const planPrices = {
  pass: {
    free: { monthly: 0, yearly: 0 },
    /** Raised for gender-based matching in YuhHop (owner, 2026-12-09: "about $1 more", "Ok"). */
    plus: { monthly: 999, yearly: 7999 },
    pro: { monthly: 2499, yearly: 19999 },
    max: { monthly: 3499, yearly: 27999 },
    /** 5 seats, each with Max; storage shared across the family. */
    fam: { monthly: 4999, yearly: 39999, seats: 5 },
    /** Paid once. Founders offer for the first 10,000 members. */
    life: { once: 99900, founders: 49900, foundersLimit: 10000 },
  },
  org: {
    /** Team includes Max features for each member; at least 2 seats, so it is never a cheaper way to one person's Max. */
    team: { perSeatMonthly: 2500, perSeatYearly: 24000, minSeats: 2, maxSeats: 20 },
    business: { perSeatMonthly: 3900, perSeatYearly: 37400 },
    enterprise: 'custom',
  },
  addon: {
    /** YuhAddon AI Top-up. */
    assistantTopUp: 199,
    /** YuhAddon Certificate: language milestone and course completion. */
    languageCertificate: 499,
    courseCertificate: 999,
    /** YuhAddon Event Extras, per event: room for 1,000 instead of 100 (registers/events.v1.json), and a recording. Captions, also translated, are free for everyone and never part of it (owner, 2026-12-24). */
    eventExtras: 999,
    /** YuhAddon YuhPub Hours: 10 more hours of YuhPub (owner, 2026-12-09: "Live" is now "YuhPub"). */
    liveHours: { price: 899, hours: 10 },
    /** YuhAddon Storage: 100 GB more, per month. */
    storage: { monthly: 199, gb: 100 },
    /** YuhAddon Gift Pass: a YuhPass tier for someone else, at the receiver's country price; never renews. */
    giftPass: 'receiver-country-price',
  },
} as const;

/** The display names: family + tier (owner, 2026-12-08). */
export const planNames = {
  pass: { free: 'YuhPass Free', plus: 'YuhPass Plus', pro: 'YuhPass Pro', max: 'YuhPass Max', fam: 'YuhPass Fam', life: 'YuhPass Life' },
  org: { team: 'YuhOrg Team', business: 'YuhOrg Business', enterprise: 'YuhOrg Enterprise' },
  addon: {
    assistantTopUp: 'YuhAddon AI Top-up',
    languageCertificate: 'YuhAddon Certificate',
    courseCertificate: 'YuhAddon Certificate',
    eventExtras: 'YuhAddon Event Extras',
    liveHours: 'YuhAddon YuhPub Hours',
    storage: 'YuhAddon Storage',
    giftPass: 'YuhAddon Gift Pass',
  },
} as const;

/**
 * What each YuhPass tier includes that costs YuhShi money every month (owner, 2026-12-08).
 * - Monthly bonus YuhPoints are for spending only. A gift paid with bonus points reaches the recipient as
 *   spending-only points too, so it can never be cashed out: user earnings only ever come from a real customer's
 *   payment, never from YuhShi (Master Blueprint 25).
 * - YuhPass Life has no monthly bonus points: a lifetime plan would carry a monthly cost for ever. It gets MVP2's
 *   one-time welcome of 5,000 instead (owner, 2026-12-16; registers/points.v1.json lifeWelcome).
 * - Fam's storage is one shared allowance for the family.
 * - Live hours a month, at Band A. More hours come with YuhAddon YuhPub Hours. See liveRules for how an hour counts.
 */
export const planAllowances = {
  free: { bonusPoints: 0, storageGb: 5, liveHours: 0 },
  plus: { bonusPoints: 500, storageGb: 50, liveHours: 10 },
  pro: { bonusPoints: 1500, storageGb: 200, liveHours: 30 },
  max: { bonusPoints: 3000, storageGb: 1000, liveHours: 40 },
  fam: { bonusPoints: 5000, storageGb: 2000, storageShared: true, liveHours: 40, liveHoursShared: true },
  life: { bonusPoints: 0, storageGb: 1000, liveHours: 10 },
} as const;

/**
 * How Live is delivered and counted, so every plan covers its cost and still makes money (owner, 2026-12-08:
 * "Adjust accordingly to be best value while making money for YuhShi"; Unit Economics Model, "YuhShi 2.0 Lines").
 * - Sent from the creator's phone in two qualities (720p and 360p); each viewer gets the one their connection carries,
 *   and Data Saver viewers get 360p. No server encoding.
 * - One Live hour covers up to 20 viewers watching at the same time; a bigger audience uses hours faster.
 * - Included hours follow the country's price band, because delivery costs the same everywhere.
 * - YuhOrg: 10 Live hours a seat a month, shared across the organisation.
 */
export const liveRules = {
  encoding: 'phone',
  qualities: ['720p', '360p'],
  viewersPerHour: 20,
  hoursShareByBand: { A: 1, B: 0.6, C: 0.3, D: 0.15 },
  orgHoursPerSeat: 10,
} as const;

/** Included Live hours for a plan in a price band, rounded down to half hours. */
export function liveHoursFor(tier: keyof typeof planAllowances, band: keyof typeof liveRules.hoursShareByBand): number {
  const hours = planAllowances[tier].liveHours;
  return Math.floor(hours * liveRules.hoursShareByBand[band] * 2) / 2;
}

/**
 * What people keep from what they sell or host on YuhShi (owner, 2026-12-17: "90% for all", then "no body keeps more
 * than 90% ... can be less based on service offered", then "Prices accepted"). 90% is the ceiling everywhere; where
 * YuhShi does more for the sale, the person keeps less. Payment fees are shown separately and never come out of these.
 * - YuhMarket: digital files 90%; YuhLearn lessons and courses through the teacher's own link 90%; monthly packs 88%;
 *   YuhLessons and YuhShi Courses found through YuhShi 85%; YuhStudio licences 85%.
 * - YuhWork: by the seller's YuhPass tier, Free 87%, Plus 88%, Pro 89%, Max 90% (Fam, Life and a YuhOrg seat as Max).
 * - YuhExplore 85%; YuhEvents paid tickets 90%; YuhStore app developers 90% from the first sale.
 * Gifts follow their own shares (registers/points.v1.json gifts.receiverShare), all within the same ceiling.
 */
export const creatorShares = {
  ceiling: 0.9,
  market: {
    digitalFiles: 0.9,
    learnOwnLink: 0.9,
    monthlyPacks: 0.88,
    learnThroughYuhshi: 0.85,
    studioLicence: 0.85,
  },
  work: { free: 0.87, plus: 0.88, pro: 0.89, max: 0.9, fam: 0.9, life: 0.9, team: 0.9, business: 0.9 },
  explore: 0.85,
  eventTickets: 0.9,
  storeApps: 0.9,
} as const;

/** Where YuhPoints came from decides whether they can ever be cashed out. */
export type PointsSource = 'gift-paid' | 'gift-from-bonus' | 'bonus' | 'passport-milestone' | 'mission';

/** Only points that come from someone else's real payment may be cashed out; everything else is spending only. */
export function pointsCashable(source: PointsSource): boolean {
  return source === 'gift-paid';
}


/**
 * Developers, partners, ads, campaigns and research (owner, 2026-12-08: "Approve"), set a little below the global
 * market so YuhShi is the best value. Band A, US dollar cents unless named; other bands follow bandPriceUsd.
 */
export const ecosystemPrices = {
  /** YuhDev and YuhAPI. Sign in with YuhShi is always free. */
  dev: {
    free: { monthly: 0, apiCalls: 100_000, translationChars: 500_000 },
    /** Pay as you go beyond the free allowance: 50 cents per 1,000 calls. */
    perThousandCalls: 50,
    /** Translation through YuhAPI: US$22 per million characters (covers Google's US$20 list cost; below DeepL's US$25). */
    perMillionTranslationChars: 2200,
    pro: { monthly: 14900, apiCalls: 2_000_000 },
    enterprise: 'custom',
    /** Apps sold to YuhShi members: YuhShi keeps 10% from the first sale, so the developer keeps 90% (owner, 2026-12-17). */
    appSales: { freeUpToCents: 0, sharePercent: 10 },
  },
  /** YuhPartners: paid only from real payments (Master Blueprint 25). */
  partners: {
    affiliate: { firstYearPercent: 25, linkWindowDays: 90 },
    reseller: { recurringPercent: 20 },
    integration: 'negotiated',
  },
  /** YuhAds: contextual only, for Free members; floors for the auction. */
  // Per lead and per conversation started (owner, 2026-12-25: "Approved", paying per result like Facebook's Leads and Messages goals).
  ads: { cpmFloor: 600, cpcFloor: 30, minDaily: 500, cplFloor: 100, cpmsgFloor: 50, creatorShareInStream: 0.55 },
  /** YuhCampaign: brand fee; the creator pays their YuhWork rate by plan. */
  campaign: {
    brandFeePercent: 8,
    sponsoredMission: { perCompletion: 15, minimum: 50_000 },
    daySponsorshipFrom: 500_000,
  },
  /** YuhInsights: participants always receive their full pay. */
  insights: {
    feePercent: { company: 35, nonProfit: 25 },
    participantPerHour: { minimum: 800, recommended: 1200 },
    trendsMonthly: 9900,
  },
} as const;

/** Display names for these, family + tier (owner, 2026-12-08). */
export const ecosystemNames = {
  dev: { free: 'YuhDev Free', pro: 'YuhDev Pro', enterprise: 'YuhDev Enterprise' },
  partners: { affiliate: 'YuhPartners Affiliate', reseller: 'YuhPartners Reseller', integration: 'YuhPartners Integration' },
  insights: { trends: 'YuhInsights Trends' },
} as const;

/**
 * YuhStore (Apps), where members find, buy and manage apps from outside developers (owner, 2026-12-08: design
 * "Approve", reviews option A; renamed from YuhPlug the same day: "YuhStore"). The developer's share is ecosystemPrices.dev.appSales.
 */
export const yuhstoreRules = {
  kinds: ['mini-app', 'connected-app', 'business-tool'],
  /** Star average shown only from this many reviews ("New" before), by members who used the app at least a day. */
  starsFromReviews: 10,
  reviewMinUseDays: 1,
  /** Refunds on purchases; automatic when an app is switched off for breaking the rules. */
  refundDays: 14,
  /** An app not opened for 90 days loses its access, with a warning 7 days before. */
  unusedAccessDays: 90,
  unusedWarningDays: 7,
  /** Trial reminder before the first charge. */
  trialReminderDays: 3,
  /** Paid with money only: bonus YuhPoints never pay for apps, so YuhShi never pays developers itself. */
  bonusPointsAccepted: false,
  /** Bands B to D follow the developer's Band A price unless the developer sets their own. */
  bandPricesFollow: true,
  /** Never reachable by any app. */
  neverReachable: ['exchanges', 'messages', 'yuhchat', 'calls', 'contacts', 'location', 'payment-details', 'ranking-and-matching'],
  /** Ranking is never sold; editors' picks are always labelled. */
  paidRanking: false,
} as const;