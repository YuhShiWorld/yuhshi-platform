/**
 * Resume where you left (owner, 2026-12-17): videos over a minute long carry on from where you stopped, with a short
 * "Resumed at 3:12". Kept on this device only (storage item yuh_resume): the last 50 videos, for 30 days.
 */
export const RESUME = { minSeconds: 60, fromSeconds: 5, endGap: 10, keep: 50, days: 30 } as const;

export type Positions = Record<string, { s: number; at: number }>;

export function readPositions(raw: string | null, now: number): Positions {
  if (!raw) return {};
  try {
    const all = JSON.parse(raw) as Positions;
    const out: Positions = {};
    for (const [id, p] of Object.entries(all)) if (p && typeof p.s === 'number' && now - p.at < RESUME.days * 86_400_000) out[id] = p;
    return out;
  } catch {
    return {};
  }
}

/** The place to start from, or null to start at the beginning. */
export function resumeAt(positions: Positions, id: string, length: number): number | null {
  const p = positions[id];
  if (!p || length < RESUME.minSeconds) return null;
  return p.s >= RESUME.fromSeconds && p.s < length - RESUME.endGap ? p.s : null;
}

/** Keep (or drop, near the end) a video's place; the newest 50 stay. */
export function keepPosition(positions: Positions, id: string, seconds: number, length: number, now: number): Positions {
  const next = { ...positions };
  delete next[id];
  if (length >= RESUME.minSeconds && seconds >= RESUME.fromSeconds && seconds < length - RESUME.endGap) next[id] = { s: Math.floor(seconds), at: now };
  const ids = Object.keys(next).sort((a, b) => next[b]!.at - next[a]!.at);
  for (const old of ids.slice(RESUME.keep)) delete next[old];
  return next;
}
