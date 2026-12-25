/**
 * What people write in YuhMarket, YuhStore and YuhWork, in the reader's language (rule 40, RATING;
 * registers/translation.v1.json). Names of things for sale and of apps stay as written. The original is always kept and
 * always what counts; a translation is made when someone asks, kept until the words change, and made again when readers
 * rate it low. Who may read the words is decided by the route that asks, before anything comes here.
 */
import { retranslationChecks, translation as T } from '@yuhshi/registers/translation';
import type { AppContext } from '../server';
import { mineChoices, translationHidden } from '../modules/rating';

/** One person's words that belong together (an item's description, one message), by field. */
export type Words = { id: string; kind: 'market-listings' | 'messages' | 'kin-posts'; owner: string; texts: Record<string, string | null | undefined>; keep?: readonly string[] };
export type Said = { id: string; kind: Words['kind']; from: string; texts: Record<string, string>; improved: boolean };
type Kept = { field: string; from_lang: string; words: string; source: string; kept: string; improved_at: string | Date | null };

export const readLang = (v: unknown): string | null => (typeof v === 'string' && /^[a-z]{2,3}$/.test(v) ? v : null);
const AT_ONCE = 40;

/** Each group whose writer's language the reader doesn't read, in theirs. What can't be translated now is left out: the original shows. */
export async function sayIn(ctx: AppContext, readerId: string, to: string, groups: readonly Words[]): Promise<Said[]> {
  const engine = ctx.providers.translate;
  if (!engine) return [];
  const theirs = groups.filter((g) => g.owner !== readerId && Object.values(g.texts).some((x) => x?.trim())).slice(0, AT_ONCE);
  if (!theirs.length) return [];
  const prefs = (await ctx.db.query<{ translation_prefs: { understood?: string[]; choices?: Record<string, string> } | null }>('SELECT translation_prefs FROM users WHERE id = $1', [readerId]))[0]?.translation_prefs;
  const reads = (lang: string) => lang === to || lang === 'und' || (prefs?.understood ?? []).includes(lang) || prefs?.choices?.[lang] === 'never';
  const mine = await mineChoices(ctx.db, theirs.map((g) => g.owner));
  const one = async (g: Words): Promise<Said | null> => {
    const writer = mine.get(g.owner) ?? { translate: true, keep: [] };
    if (!writer.translate || (await translationHidden(ctx.db, g.kind, g.id, to))) return null;
    const keep = [...writer.keep, ...(g.keep ?? [])];
    const kept = keep.join('\n');
    const texts = Object.entries(g.texts).filter((x): x is [string, string] => Boolean(x[1]?.trim()));
    const had = new Map((await ctx.db.query<Kept>('SELECT * FROM shop_translations WHERE text_id = $1 AND lang = $2', [g.id, to])).map((r) => [r.field, r]));
    const good = (field: string, source: string) => {
      const r = had.get(field);
      return r && r.source === source && r.kept === kept ? r : null;
    };
    // The language is the same for all of it; asked of the longest words, and not again while they stay.
    const known = texts.map(([f, x]) => good(f, x)?.from_lang).find(Boolean);
    const from = known ?? (await engine.detect(texts.map(([, x]) => x).sort((a, b) => b.length - a.length)[0]!)) ?? 'und';
    const same = from === to || from === 'und';
    const out: Record<string, string> = {};
    for (const [field, source] of texts) {
      let words = good(field, source)?.words;
      if (words === undefined) {
        if (!same && reads(from)) continue;
        words = same ? source : await engine.translate(source, from, to, keep);
        await ctx.db.query(
          `INSERT INTO shop_translations (text_id, field, lang, owner_id, kind, from_lang, words, source, kept, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (text_id, field, lang) DO UPDATE SET owner_id = $4, kind = $5, from_lang = $6, words = $7, source = $8, kept = $9, at = $10, improved_at = NULL, looked_at = NULL`,
          [g.id, field, to, g.owner, g.kind, from, words, source, kept, ctx.now().toISOString()],
        );
      }
      if (words !== source) out[field] = words;
    }
    if (reads(from) || !Object.keys(out).length) return null;
    const better = texts.some(([f, x]) => good(f, x)?.improved_at);
    const improved = better && (await ctx.db.query('SELECT 1 FROM translation_ratings r JOIN shop_translations s ON s.text_id = r.text_id AND s.lang = r.to_lang WHERE r.user_id = $1 AND r.text_kind = $2 AND r.text_id = $3 AND r.to_lang = $4 AND r.stars <= $5 AND r.at < s.improved_at LIMIT 1', [readerId, g.kind, g.id, to, T.rating.lowUpTo])).length > 0;
    return { id: g.id, kind: g.kind, from, texts: out, improved };
  };
  // One that fails (the engine is away) leaves its own words as written and stops nothing else.
  const said = await Promise.all(theirs.map((g) => one(g).catch(() => null)));
  return said.filter((x): x is Said => x !== null);
}

/**
 * Every hour: what enough readers rated low since it was made is made again, and only a version that passes the checks
 * replaces it (retranslationChecks). Work between two people has one reader, so one low rating is enough there.
 */
export async function sweepWords(ctx: AppContext): Promise<{ checked: number; improved: number }> {
  const now = ctx.now();
  await ctx.db.query('DELETE FROM shop_translations WHERE at < $1', [new Date(now.getTime() - 180 * 86_400_000).toISOString()]);
  const engine = ctx.providers.translate;
  if (!engine) return { checked: 0, improved: 0 };
  const due = await ctx.db.query<Kept & { text_id: string; lang: string; owner_id: string }>(
    `SELECT t.* FROM shop_translations t WHERE t.words <> t.source AND (SELECT count(*) FROM translation_ratings r WHERE r.text_kind = t.kind AND r.text_id = t.text_id AND r.to_lang = t.lang AND r.stars <= $1 AND r.at >= coalesce(t.looked_at, t.at)) >= CASE WHEN t.kind = 'messages' THEN 1 ELSE $2::int END LIMIT 50`,
    [T.rating.lowUpTo, T.retranslate.lowRatingsFrom],
  );
  let improved = 0;
  for (const d of due) {
    const keep = d.kept ? d.kept.split('\n') : [];
    let after: string;
    try {
      after = await engine.translate(d.source, d.from_lang, d.lang, keep);
    } catch {
      continue; // Away for now: tried again in the next hour.
    }
    const better = !retranslationChecks({ original: d.source, before: d.words, after, keep }).length;
    await ctx.db.query('UPDATE shop_translations SET looked_at = $4, words = $5, improved_at = coalesce($6, improved_at) WHERE text_id = $1 AND field = $2 AND lang = $3', [d.text_id, d.field, d.lang, now.toISOString(), better ? after : d.words, better ? now.toISOString() : null]);
    if (better) improved += 1;
  }
  return { checked: due.length, improved };
}
