'use client';

import { useId } from 'react';
import { safety } from '@yuhshi/registers';
import type { Feature, Track, ViolationOutcome } from '@yuhshi/registers/violations';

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
