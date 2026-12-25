/**
 * YuhPartners in the app (registers/yuhpartners.v1.json): what the server sends, and the link someone chose to come
 * through, kept on this device until they have signed in (storage item yuh_partner). They read on the page behind the
 * link that it is counted, and chose it there; it can be ended in Plans or YuhBusiness at any time.
 */
import type { WordKey, Words } from '@yuhshi/i18n';
import { isCode } from '@yuhshi/registers/links';
import { linkDays, type PartnerReason, type PartnerState, type Programme } from '@yuhshi/registers/yuhpartners';
import type { AppSession } from './session';
import type { Platform, PrefName } from './platform';

export type PartnerPlace = { id: string; programme: Programme; state: PartnerState; reason: PartnerReason | null; note: string | null; words: string; business: string | null; percent: number; link: string | null; /** From five on; before, null. */ paying: number | null };
export type Partners = { ageChecked: boolean; places: PartnerPlace[]; months: { month: string; usdMinor: number }[]; businesses: { id: string; name: string }[] };
export type Through = { name: string; programme: Programme; percent: number; until: string | null; paid: boolean };

export const programmeName = (p: Programme) => ({ affiliate: 'YuhPartners Affiliate', reseller: 'YuhPartners Reseller', integration: 'YuhPartners Integration' })[p];
export const partnersProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('partners.offline') : (r.message ?? w.t('common.somethingWrong' as WordKey)));

const KEY = 'yuh_partner' as PrefName;
const DAY = 86_400_000;
type Prefs = Platform['prefs'];
/** From app.yuhshi.com/?partner=code, before anyone is signed in. */
export function keepPartner(prefs: Prefs, search: string, now: number): void {
  const code = new URLSearchParams(search).get('partner')?.toLowerCase();
  if (code && isCode(code) && !readPartner(prefs, now)?.startsWith(code)) prefs.set(KEY, `${code} ${now}`);
}
export function readPartner(prefs: Prefs, now: number): string | null {
  const [code, at] = (prefs.get(KEY) ?? '').split(' ');
  if (!code) return null;
  if (isCode(code) && now - Number(at) < linkDays * DAY) return code;
  prefs.remove(KEY);
  return null;
}
/** Once someone is signed in: told to the server, and forgotten here. With no connection it is tried again later. */
export async function sendPartner(session: Pick<AppSession, 'api'>, prefs: Prefs, now: number): Promise<void> {
  const code = readPartner(prefs, now);
  if (!code) return;
  const r = await session.api.post('/v1/partners/through', { code });
  if (r.ok || r.status === 404) prefs.remove(KEY);
}
