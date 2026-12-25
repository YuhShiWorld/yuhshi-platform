// YuhAssist (registers/assist.v1.json; build session M1): everything here runs on the phone. It finds the answer that
// fits a question by the words in it, and a tip that fits what a call is about. It has no opinion and makes nothing up:
// no match, no answer.
import assistRegister from '../../../registers/assist.v1.json';
import { sameArabicWord, standsIn as stands } from './arabic';
import { foldForSearch } from './find';

export const assist = assistRegister;
export type AssistFact = (typeof assistRegister.facts)[number];
/** The words of one language: `t(key)` as every pack gives them. */
export type AssistWords = (key: string) => string;

const wordsOf = (text: string) => foldForSearch(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const listOf = (text: string) => text.split(',').map((x) => wordsOf(x).join(' ')).filter(Boolean);

/** How well a list of phrases (with commas between them) fits a text: longer phrases count for more; 0 when none is in it. */
export function phraseScore(text: string, phrases: string): number {
  const t = wordsOf(text).join(' ');
  return t ? listOf(phrases).reduce((n, p) => n + (stands(t, p) ? p.split(' ').length ** 2 + 1 : 0), 0) : 0;
}

/**
 * The answers that fit a question, best first. A longer phrase counts for more than a single word, so "edit message"
 * wins over "message". A safety question always comes first, whatever else is in it.
 */
export function assistFind(question: string, w: AssistWords): AssistFact[] {
  const text = wordsOf(question).join(' ');
  if (!text) return [];
  const score = (f: AssistFact) => {
    if (text === wordsOf(w(`assist.q.${f.id}`)).join(' ')) return 100;
    return listOf(w(`assist.words.${f.id}`)).reduce((n, p) => n + (stands(text, p) ? p.split(' ').length ** 2 + 1 : 0), 0);
  };
  const first = new Set(assist.safetyFirst);
  return assist.facts
    .map((f, i) => ({ f, i, s: score(f) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => Number(first.has(b.f.id)) - Number(first.has(a.f.id)) || b.s - a.s || a.i - b.i)
    .map((x) => x.f);
}

/** YuhBlog posts whose title or summary holds the question's own words (3 letters or more, not the asking words). */
export function assistPosts<T extends { title: string; summary: string }>(question: string, asking: string, posts: readonly T[]): T[] {
  let text = wordsOf(question).join(' ');
  for (const p of listOf(asking).sort((a, b) => b.length - a.length)) text = ` ${text} `.split(` ${p} `).join(' ').trim();
  const want = [...new Set(text.split(' ').filter((x) => [...x].length >= 3))];
  if (!want.length) return [];
  return posts
    .map((p) => ({ p, words: wordsOf(`${p.title} ${p.summary}`) }))
    .filter(({ words }) => want.every((x) => words.some((y) => y.startsWith(x) || sameArabicWord(x, y, false))))
    .map(({ p }) => p)
    .slice(0, assist.posts.answers);
}

/**
 * A tip for a call (decided 2026-12-08): from the last captions already on this phone, the topic they are about and one
 * of its lines, never one already shown. Null when nothing fits, and always on a sensitive topic: then the fixed cards
 * stay. The captions are only read here; nothing is quoted, kept or sent.
 */
export function callTip(captions: readonly string[], shown: ReadonlySet<string>, w: AssistWords): { topic: string; key: string } | null {
  const text = wordsOf(captions.slice(-assist.tips.calls.captionsRead).join(' ')).join(' ');
  if (!text || listOf(w('assist.tipSensitive')).some((p) => stands(text, p))) return null;
  const best = assist.tips.calls.topics
    .map((t, i) => ({ t, i, n: listOf(w(`assist.tipWords.${t}`)).filter((p) => stands(text, p)).length }))
    .filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n || a.i - b.i);
  for (const { t } of best) {
    for (let k = 1; k <= assist.tips.calls.lines; k++) {
      const key = `assist.tip.${t}.${k}`;
      if (!shown.has(key)) return { topic: t, key };
    }
  }
  return null;
}

/** The ideas for a new chat: the same three for one person, different between people. */
export function chatStarters(personId: string): string[] {
  const all = assist.tips.chatStarters.of;
  let h = 0;
  for (const ch of personId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: assist.tips.chatStarters.show }, (_, i) => all[(h + i * 2) % all.length]!);
}
