// Twice a year on yuhshi.com/transparency (registers/transparency.v1.json): what YuhShi removed and why.
import data from '../../../registers/transparency.v1.json';
import safety from '../../../registers/safety.v1.json';
import type { Check } from './checks';

export const transparency = data;
export type TableId = 'reports' | 'outcomes' | 'rules' | 'speed' | 'appeals' | 'videos' | 'pictures' | 'authorities' | 'copyright';
type Table = { id: TableId; title: string; about: string; of?: 'reasons' | 'outcomes' | 'guidelines'; names?: Record<string, string>; sum?: boolean };
export const TABLES = data.tables as Table[];
/** The totals of one half-year: table, then line, then how many. */
export type Figures = Partial<Record<TableId, Record<string, number>>>;
export type Half = { id: string; from: string; to: string };
/** One line as people read it: a number, or null for "fewer than 5". */
export type Shown = { id: TableId; title: string; about: string; lines: { name: string; n: number | null }[]; total: number | undefined };

/** The half-year a moment falls in: from its first day until the first day of the next (UTC). */
export function halfOf(at: Date): Half {
  const y = at.getUTCFullYear();
  const second = at.getUTCMonth() >= 6;
  return { id: `${y}-${second ? 2 : 1}`, from: `${y}-${second ? '07' : '01'}-01`, to: second ? `${y + 1}-01-01` : `${y}-07-01` };
}
export const halfBefore = (at: Date): Half => halfOf(new Date(Date.parse(`${halfOf(at).from}T00:00:00Z`) - 1));
export const HALF_ID = /^20\d\d-[12]$/;
export const halfFrom = (id: string): Half | null => (HALF_ID.test(id) ? halfOf(new Date(Date.UTC(Number(id.slice(0, 4)), id.endsWith('2') ? 6 : 0, 1))) : null);
/** "January to June 2027". */
export const halfName = (id: string): string => `${id.endsWith('2') ? 'July to December' : 'January to June'} ${id.slice(0, 4)}`;
/** The day by which a half-year's report shows. */
export const showsBy = (h: Half): string => new Date(Date.parse(`${h.to}T00:00:00Z`) + data.half.showWithinDays * 86_400_000).toISOString().slice(0, 10);

/** What a line is called; a line the registers no longer know keeps a plain name rather than leaving the report. */
export function lineName(t: Table, key: string): string {
  if (t.names?.[key]) return t.names[key];
  if (t.id === 'outcomes') return { 'no-breach': 'No rule was broken', reminder: 'A reminder of the rule', warning: 'A warning for 7 days', 'content-removed': 'Something was removed', limit: 'An account was limited for 7 days', suspension: 'An account was paused for 30 days', removal: 'An account was closed' }[key] ?? 'Something else';
  const of = t.of === 'reasons' ? safety.reasons : safety.guidelines;
  return of.find((x) => x.id === key)?.words.en ?? 'Something else';
}

/**
 * Which numbers may be read. From 1 to 4 is never said; when only one line is that small, the next smallest is held back
 * with it, and a table with a line held back shows no total, so taking away doesn't give it.
 */
export function hideSmall(counts: Record<string, number>, sum = true): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  const small = (n: number) => n > 0 && n < data.hideUnder;
  for (const [k, n] of Object.entries(counts)) out[k] = small(n) ? null : n;
  const hidden = Object.keys(out).filter((k) => out[k] === null);
  if (sum && hidden.length === 1) {
    const next = Object.entries(counts).filter(([k, n]) => out[k] !== null && n > 0).sort((a, b) => a[1] - b[1])[0];
    if (next) out[next[0]] = null;
  }
  return out;
}

/** The report as tables. A table with nothing in it says so with no lines. */
export function shownTables(f: Figures): Shown[] {
  return TABLES.map((t) => {
    const counts = f[t.id] ?? {};
    const seen = hideSmall(counts, t.sum !== false);
    const order = t.names ? Object.keys(t.names) : Object.keys(counts).sort((a, b) => counts[b]! - counts[a]! || a.localeCompare(b));
    const lines = order.filter((k) => (counts[k] ?? 0) > 0 || t.names).map((k) => ({ name: lineName(t, k), n: k in seen ? seen[k]! : 0 }));
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return { id: t.id, title: t.title, about: t.about, lines: total ? lines : [], total: t.sum === false || lines.some((l) => l.n === null) ? undefined : total };
  });
}

/** The same as a file for a spreadsheet. */
export function csvOf(half: string, tables: Shown[]): string {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = tables.flatMap((t) => [...t.lines.map((l) => [half, t.title, l.name, l.n === null ? `fewer than ${data.hideUnder}` : String(l.n)]), ...(t.total === undefined || !t.lines.length ? [] : [[half, t.title, 'Total', String(t.total)]])]);
  return [['Half-year', 'Table', 'Line', 'Number'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** What has to be true before the words are sent or approved (rule "before-sending"). */
export function reportChecks(words: string, why: string, again: boolean, figures: Figures): Check[] {
  const out: Check[] = [];
  const n = [...words.trim()].length;
  if (n < data.words.min) out.push({ id: 'words', level: 'error', words: 'The words round the figures are too short.', fix: `Say in at least ${data.words.min} letters what stood out and what YuhShi changed.`, field: 'words' });
  if (again && [...why.trim()].length < data.words.why.min) out.push({ id: 'why', level: 'error', words: 'People won’t know why the report changed.', fix: 'Say what was corrected.', field: 'why' });
  if (/@[a-z0-9._]{3,}/i.test(words)) out.push({ id: 'person', level: 'error', words: 'A username is in the words.', fix: 'Take it out. A report never names anyone.', field: 'words' });
  if (!Object.values(figures).some((t) => Object.values(t ?? {}).some((x) => x > 0))) out.push({ id: 'empty', level: 'attention', words: 'Every figure is zero.', fix: 'Make sure YuhShi was open in these months.' });
  return out;
}
