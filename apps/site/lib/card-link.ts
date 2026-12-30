import { company, ORIGIN } from '@yuhshi/registers';

export const CARD = { width: 1200, height: 630 };

/** Pages behind a secret or personal address: their picture says what they are, and its own address never holds theirs. */
export const SAID = {
  'ad-report': { title: 'YuhAds report', about: 'How an ad did, shared by the business it belongs to.' },
  certificate: { title: 'YuhShi certificate', about: 'What someone finished in YuhLearn.' },
  invite: { title: 'You are invited to YuhShi', about: 'Someone sent you a blank passport to YuhShi.' },
  licence: { title: 'YuhMarket licence', about: 'Check whether a licence is real.' },
  partner: { title: 'Come and see YuhShi', about: 'The place where people from different countries share their everyday lives.' },
  receipt: { title: 'YuhShi receipt', about: 'A receipt from YuhShi.' },
} as const;
export type Said = keyof typeof SAID;

/**
 * The picture of a page's shared link (owner, 2026-12-30): drawn by `/api/card` from what the page itself says, so it can
 * never show other words than the page. `url` is the page's own address, whole or from the first slash.
 */
export function cardOf(url: string): Array<{ url: string; width: number; height: number; alt: string }> {
  const path = new URL(url, ORIGIN).pathname.replace(/\/+$/, '');
  return [{ url: `${ORIGIN}/api/card${path || '/index'}.png`, ...CARD, alt: company.name }];
}
export const saidCard = (what: Said) => [{ url: `${ORIGIN}/api/card/said/${what}.png`, ...CARD, alt: SAID[what].title }];
