// yuhshi.com/status (registers/status.v1.json): does YuhShi work now, and what happened lately.
import data from '../../../registers/status.v1.json';
import type { Maintenance } from './maintenance';

export type StatusPart = 'app' | 'media' | 'calls' | 'paying' | 'emails';
export type StatusState = 'works' | 'slow' | 'trouble' | 'planned' | 'not-open';
export type StatusNote = { id: string; parts: StatusPart[]; state: StatusState; opened: string; ended: string | null; words: { at: string; words: string }[] };
export type StatusNow = { at: string; parts: { id: StatusPart; state: StatusState; since: string | null }[]; notes: StatusNote[]; past: { part: StatusPart; from: string; to: string }[]; maintenance?: Maintenance | null };

export const status = data;
export const STATUS_PARTS = data.parts as { id: StatusPart; name: string; looks: 'database' | 'files' | 'rooms' | 'partners' | null }[];
export const isStatusPart = (v: unknown): v is StatusPart => STATUS_PARTS.some((p) => p.id === v);
/** The worse of two: what a person wrote and what the clock saw. */
export const worse = (a: StatusState, b: StatusState): StatusState => (data.order.indexOf(a) <= data.order.indexOf(b) ? a : b);
/** One line for the whole of YuhShi. */
export function statusLine(parts: { state: StatusState }[]): string {
  const bad = parts.filter((p) => p.state === 'trouble').length;
  if (bad) return bad === parts.filter((p) => p.state !== 'not-open').length ? 'YuhShi isn’t working right now' : 'Part of YuhShi isn’t working right now';
  if (parts.some((p) => p.state === 'slow')) return 'Part of YuhShi is slow right now';
  if (parts.some((p) => p.state === 'planned')) return 'We’re working on part of YuhShi';
  return 'YuhShi works';
}
