/**
 * Kind Words in public (registers/violations.v1.json covered; approved by the owner, 2026-12-08, built on 2026-12-29):
 * what may hurt is covered for readers under the name of its rule, and the most serious is held until a person has
 * looked. Checked here, on YuhShi's server, because everyone can read it; YuhChat never is.
 */
import type { Db } from '@yuhshi/db';
import { hurts, kindCheck, kindRule, worstOf, type KindFlag, type KindRule } from '@yuhshi/registers/kind-words';
import { violations as V } from '@yuhshi/registers/violations';

export type WordsState = 'may' | 'held' | 'clear' | 'breaks';
export type Cover = { rule: KindRule; level: number; state: WordsState };
const flagOf = (words: string): KindFlag | null => {
  const f = worstOf(kindCheck(words));
  return f && hurts(f) ? f : null;
};

/** While a Warning from a person at YuhShi runs, hurtful words can't be posted anyway (registers/kind-words.v1.json). */
export async function wordsRefused(db: Db, userId: string, words: string, now: Date): Promise<string | null> {
  const f = flagOf(words);
  if (!f) return null;
  const r = (await db.query<{ until: string | Date }>("SELECT until FROM decisions WHERE target_id = $1 AND outcome = 'warning' AND reversed_at IS NULL AND learned_at IS NULL AND until > $2 ORDER BY until DESC LIMIT 1", [userId, now.toISOString()]))[0];
  return r ? `These words may break a rule: ${kindRule(f.rule).words.en}. While you have a warning, until ${new Date(r.until).toISOString().slice(0, 10)}, they can’t be posted. Change them and post again.` : null;
}

/** The Community Guideline words the public would read may break, or null: a video's title or words wait for a person first. */
export const guidelineFor = (words: string): string | null => {
  const f = flagOf(words);
  return f ? (V.covered.rules as Record<string, string>)[f.rule]! : null;
};
/** Words that stand everywhere at once (a name, the words of a video people already watch): changed rather than covered. */
export const nameProblem = (words: string): string | null => {
  const f = flagOf(words);
  return f ? `These words may break a rule: ${kindRule(f.rule).words.en}. Change them and save again.` : null;
};

/** Called once something public is written or changed. Returns what readers will see it as. */
export async function markWords(db: Db, o: { kind: string; id: string; userId: string; words: string; now: Date }): Promise<Cover | null> {
  const f = flagOf(o.words);
  if (!f) {
    await db.query('DELETE FROM public_words WHERE kind = $1 AND id = $2', [o.kind, o.id]);
    return null;
  }
  const state: WordsState = f.level === 3 ? 'held' : 'may';
  // The same words a person already looked at keep their answer; changed ones are looked at again.
  const r = (await db.query<{ state: WordsState }>(
    `INSERT INTO public_words (kind, id, user_id, rule, level, state, words, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (kind, id) DO UPDATE SET rule = $4, level = $5, words = $7, state = CASE WHEN public_words.words = $7 THEN public_words.state ELSE $6 END, decided_at = CASE WHEN public_words.words = $7 THEN public_words.decided_at END, decided_by = CASE WHEN public_words.words = $7 THEN public_words.decided_by END
     RETURNING state`,
    [o.kind, o.id, o.userId, f.rule, f.level, state, o.words, o.now.toISOString()],
  ))[0]!;
  return { rule: f.rule, level: f.level, state: r.state };
}

/** What these things are covered as. The words of a held one never leave the server for anyone but its writer. */
export async function coversOf(db: Db, kind: string, ids: readonly string[]): Promise<Map<string, Cover>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; rule: KindRule; level: number; state: WordsState }>('SELECT id, rule, level, state FROM public_words WHERE kind = $1 AND id = ANY($2)', [kind, ids]);
  return new Map(rows.map((r) => [r.id, { rule: r.rule, level: r.level, state: r.state }]));
}
/** The part of an answer that says it; `words` empties what is held for everyone else. */
export const coverOf = (c: Cover | undefined, mine: boolean): { kindWords?: Cover; hide: boolean } => (c ? { kindWords: c, hide: c.state === 'held' && !mine } : { hide: false });

export const waitingSql = `SELECT w.kind, w.id, w.user_id, w.rule, w.level, w.state, w.words, w.at FROM public_words w WHERE w.decided_at IS NULL AND w.user_id <> $1 ORDER BY w.level DESC, w.at LIMIT 100`;
export const dueHours = (level: number): number => (V.covered.hours as Record<string, number>)[String(level)] ?? 24;
