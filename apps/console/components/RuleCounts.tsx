'use client';

import { useId } from 'react';
import { safety } from '@yuhshi/registers';
import type { Feature, SpaceLimit, SpaceWhy, Track, ViolationOutcome } from '@yuhshi/registers/violations';

/** What a violation would bring, worked out by the server for this person (registers/violations.v1.json). */
export type Brings = { outcome: ViolationOutcome; days: number | null; limits: Feature[] | null; more: { limits: Feature[]; days: number } | null; closing: boolean; number: number; track: Track };
const PART: Record<Feature, string> = { ads: 'advertising', comments: 'YuhComments', gifts: 'sending gifts', groups: 'YuhKin and YuhSpaces', live: 'going live', meet: 'meeting people', messages: 'YuhChat', posts: 'posting', selling: 'selling' };
const TRACK: Record<Track, string> = { community: 'community', ads: 'ads', copyright: 'copyright', selling: 'selling' };
const list = (f: Feature[]) => new Intl.ListFormat('en').format(f.map((x) => PART[x]));
const time = (d: number | null) => (d === null ? 'until an appeal' : d === 1 ? 'for 1 day' : `for ${d} days`);
export const bringsWords = (b: Brings): string =>
  b.closing ? 'The account is paused now, and a second person decides about closing it.'
    : b.outcome === 'warning' ? 'A warning. Nothing is switched off.'
      : `Off ${time(b.days)}: ${list(b.limits ?? [])}.${b.more ? ` Off ${time(b.more.days)}: ${list(b.more.limits)}.` : ''}`;
export const countWords = (b: Brings): string => `Violation ${b.number} in 12 months (${TRACK[b.track]})`;
/** The YuhSpace's own part (spaces in the register): why it counts there too, and what follows for all of it. */
export type SpaceBrings = { name: string; why: SpaceWhy; number: number; outcome: ViolationOutcome; days: number | null; limits: SpaceLimit[]; closing: boolean };
const LIMIT: Record<SpaceLimit, string> = { approve: 'a moderator reads posts first', find: 'not in lists and search', join: 'nobody new can join', live: 'no new rooms or events', write: 'nobody can write' };
export const spaceWhy: Record<SpaceWhy, string> = { itself: 'its name, description or rules', runner: 'someone who runs it did it', left: 'it was reported and still there a day later', many: 'members broke rules 5 times in 30 days' };
export const spaceBringsWords = (b: SpaceBrings): string =>
  b.closing ? 'It is paused now, and a second person decides about closing it.' : b.outcome === 'warning' ? 'A warning. Nothing is switched off.' : `${time(b.days).replace('for', 'For')}: ${new Intl.ListFormat('en').format(b.limits.map((l) => LIMIT[l]))}.`;
export function SpaceBringsLine({ b, id }: { b: SpaceBrings; id: string }) {
  return (
    <p className="message progress" role="status" data-testid={`space-brings-${id}`}>
      <strong>For the YuhSpace <bdi className="break">{b.name}</bdi>:</strong> {spaceBringsWords(b)} <span className="muted small">Its violation {b.number} in 12 months: {spaceWhy[b.why]}.</span>
    </p>
  );
}
export const ruleName = (id: string): string => safety.guidelines.find((g) => g.id === id)?.words.en ?? id;

/** The Community Guidelines rule something breaks; empty: it isn't counted. */
export function RuleSelect({ value, onChange, optional = false, id }: { value: string; onChange: (id: string) => void; optional?: boolean; id?: string }) {
  const own = useId();
  return (
    <div className="field">
      <label htmlFor={id ?? own}>{optional ? 'Rule it breaks, if it counts as a violation' : 'Community Guidelines rule'}</label>
      <select id={id ?? own} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{optional ? 'None: take it down without counting' : 'Choose a rule'}</option>
        {safety.guidelines.map((g) => <option key={g.id} value={g.id}>{g.words.en}</option>)}
      </select>
    </div>
  );
}
