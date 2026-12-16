import worldRegister from '../../../registers/world.v1.json';

/** World's sections (MVP2, owner 2026-12-16; registers/world.v1.json): YuhRoots and YuhDaily areas, YuhDiscoveries. */
export const world = worldRegister;
export type WorldArea = (typeof worldRegister.roots.areas)[number];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * YuhDiscoveries: a fresh handful each day of the places someone has not discovered yet, every place with the same
 * chance (a hash of the day, the person and the place; never size, members or popularity). All discovered: none.
 */
export function discoveriesFor(all: readonly string[], discovered: readonly string[], day: string, who: string, n: number = worldRegister.discoveries.perDay): string[] {
  const seen = new Set(discovered);
  return all
    .filter((c) => !seen.has(c))
    .map((c) => ({ c, k: hash(`${day}:${who}:${c}`) }))
    .sort((a, b) => a.k - b.k || a.c.localeCompare(b.c))
    .slice(0, n)
    .map((x) => x.c);
}
