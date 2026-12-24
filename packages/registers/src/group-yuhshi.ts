// Group YuhShi (registers/group-yuhshi.v1.json; Master Blueprint L23): 3 to 6 people from different countries, one round.
import register from '../../../registers/group-yuhshi.v1.json';

export const groupYuhshi = register;
export type Waiting = { id: string; country: string; since: number };

/**
 * The people of the next group, or null while there are not enough. The one who has waited longest comes first; everyone
 * is from a different country and `may` says who can be together. A group of six starts at once, a smaller one only after
 * the first has waited `fillMinutes`.
 */
export function nextGroup(waiting: readonly Waiting[], now: number, may: (a: string, b: string) => boolean): Waiting[] | null {
  const queue = [...waiting].sort((a, b) => a.since - b.since || a.id.localeCompare(b.id));
  for (const first of queue) {
    const group = [first];
    for (const p of queue) {
      if (group.length === register.people.most) break;
      if (group.every((g) => g.id !== p.id && g.country !== p.country && may(g.id, p.id))) group.push(p);
    }
    if (group.length === register.people.most || (group.length >= register.people.least && now - first.since >= register.waiting.fillMinutes * 60_000)) return group;
  }
  return null;
}
