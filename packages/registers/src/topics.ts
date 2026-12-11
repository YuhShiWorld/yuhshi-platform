// YuhTopics and hashtags (owner, 2026-12-09, ＋ Create brief decisions 7 and 8). Its own entry point so the app's first
// download stays small: the create screens load it when they open.
import topicsRegister from '../../../registers/topics.v1.json';

export const topics = topicsRegister;
export type HashtagPlace = (typeof topicsRegister.hashtags.allowedIn)[number] | (typeof topicsRegister.hashtags.neverIn)[number];

/** A YuhTopic as members see it: spaces tidied and every word starting with a capital ("street  food" → "Street Food"). */
export function topicName(words: string): string {
  return words
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, topicsRegister.topic.maxLength)
    .trim()
    .toLocaleLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_m, before: string, letter: string) => before + letter.toLocaleUpperCase());
}

/** The key that makes "Street Food", "street food" and "STREET  FOOD" one YuhTopic. */
export function topicKey(words: string): string {
  return topicName(words).toLocaleLowerCase();
}

/** A hashtag: lower case, letters and numbers only ("Street Food" → "streetfood"), without the #. Empty when nothing is left. */
export function hashtagOf(words: string): string {
  return words
    .replace(/^#+/, '')
    .normalize('NFC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_]/gu, '')
    .slice(0, topicsRegister.hashtags.maxLength);
}

/** At most 5 hashtags on anything that takes them, a YuhTopic's tag included (owner, 2026-12-11). */
export const HASHTAG_LIMIT: number = topicsRegister.hashtags.limit;

/** The first hashtags up to the limit, in their order. */
export function withinLimit<T>(list: readonly T[]): T[] {
  return list.slice(0, HASHTAG_LIMIT);
}

/** Whether a place may carry hashtags: only where things are published, never comments or messages. */
export function hashtagsAllowedIn(place: string): boolean {
  return (topicsRegister.hashtags.allowedIn as readonly string[]).includes(place);
}

/** Hashtags typed in the main text, to move into the Hashtags field ("Move them"). */
export function hashtagsIn(text: string): { tags: string[]; rest: string } {
  const tags: string[] = [];
  const rest = text
    .replace(/(^|\s)#([\p{L}\p{M}\p{N}_]+)/gu, (_m, _s: string, word: string) => {
      const t = hashtagOf(word);
      if (t && !tags.includes(t)) tags.push(t);
      return '';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return { tags, rest };
}

/**
 * Rising YuhTopics: counted from different people in the window (one person's many videos count once), only topics
 * with at least the minimum of people, countries in turn, no numbers. Returns topic keys in the order to show.
 */
export function risingTopics(choices: ReadonlyArray<{ topic: string; person: string; country: string }>, max = 5): string[] {
  const people = new Map<string, Map<string, Set<string>>>();
  for (const c of choices) {
    const k = topicKey(c.topic);
    if (!people.has(k)) people.set(k, new Map());
    const byCountry = people.get(k)!;
    if (!byCountry.has(c.country)) byCountry.set(c.country, new Set());
    byCountry.get(c.country)!.add(c.person);
  }
  const rising = [...people.entries()]
    .map(([k, byCountry]) => {
      const all = new Set<string>();
      let lead = '';
      let leadCount = -1;
      for (const [country, ps] of byCountry) {
        ps.forEach((p) => all.add(p));
        if (ps.size > leadCount || (ps.size === leadCount && country < lead)) [lead, leadCount] = [country, ps.size];
      }
      return { k, n: all.size, lead };
    })
    .filter((t) => t.n >= topicsRegister.rising.minPeople)
    .sort((a, b) => b.n - a.n || a.k.localeCompare(b.k));
  // Countries take turns: one topic led by each country before a second from the same one.
  const out: string[] = [];
  const used = new Set<string>();
  while (out.length < max && out.length < rising.length) {
    let added = false;
    for (const t of rising) {
      if (out.includes(t.k) || used.has(t.lead)) continue;
      out.push(t.k);
      used.add(t.lead);
      added = true;
      if (out.length >= max) break;
    }
    if (!added) used.clear();
  }
  return out;
}
