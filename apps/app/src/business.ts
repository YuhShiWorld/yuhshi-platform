/**
 * YuhBusiness in the app (registers/business.v1.json): what the server sends, which business is open, and its words. Who
 * may do what, and what a plan costs, are always the server's answers (apps/api/src/modules/orgs.ts).
 */
import { idPrefixes } from '@yuhshi/contracts';
import { keepsThing, oneThing } from './thing-address';
import type { Words } from '@yuhshi/i18n';
import type { OrgKind, OrgPeriod, OrgRole, OrgTier } from '@yuhshi/registers/business';
import { breakable, isolate } from './text-breaks';
import type { Navigate } from './screens/Shell';

export type OrgPerson = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type OrgMember = OrgPerson & { role: OrgRole; state: 'invited' | 'in' };
export type OrgLine = { id: string; name: string; role: OrgRole; /** What a member does with the business's ads, if anything. */ ads?: 'make' | 'look' | null; asked: boolean; owner: OrgPerson | null };
export type OrgNeed = { kind: 'problem' | 'send' | 'ask'; id: string; work: boolean; title: string; buyer: OrgPerson | null; at: string };
export type Org = {
  id: string; name: string; /** Its picture, once checked. */ logo?: string | null; kind: OrgKind; country: string | null; about: string | null; role: OrgRole; ads?: 'make' | 'look' | null;
  people: OrgMember[];
  plan: { tier: OrgTier; period: OrgPeriod; seats: number; endsAt?: string; laterSeats?: number | null; laterFrom?: string | null } | null;
  used: number;
  seatsNext: number;
  selling?: { listings: number; toSend: number; needs: OrgNeed[]; more: number };
};
export type OrgPlanItem = { id: string; tier: OrgTier; period: OrgPeriod; seatMinor: number; min: number; max: number; amountMinor?: number; fullMinor?: number; note?: string };

let chosen: string | null = null;
keepsThing('business.team', oneThing(idPrefixes.org, () => chosen, (id) => (chosen = id)));
export const chosenOrg = () => chosen;
export const chooseOrg = (id: string | null): void => void (chosen = id);
/** The business to show: the one chosen, else their own first, else the first they are in. */
export const orgToShow = (orgs: readonly OrgLine[]): string | null => {
  const inIt = orgs.filter((o) => !o.asked);
  return (inIt.find((o) => o.id === chosen) ?? inIt.find((o) => o.role === 'owner') ?? inIt[0])?.id ?? null;
};
export function openTeam(nav: Navigate, id: string): void {
  chosen = id;
  nav.open('business.team');
}

export const orgPersonName = (w: Words, p: OrgPerson | null | undefined) => isolate(p?.displayName ?? (p?.username ? `@${breakable(p.username)}` : w.t('video.someone')));
/** Up to two first letters of a business's name, for its mark until it has a logo. */
export const orgInitials = (name: string): string =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => [...x][0]!.toLocaleUpperCase()).join('');
export const orgProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('biz.offline') : (r.message ?? w.t('common.somethingWrong')));
