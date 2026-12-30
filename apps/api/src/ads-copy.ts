/** A copy of an ad (registers/ads.v1.json copy): a new draft with its words, photos, cards, form and choices, and none of its results. */
import { newId } from '@yuhshi/contracts';
import { ads as R, lowestCents, paysFor, type AdGoal } from '@yuhshi/registers/ads';
import { cardsOf, dayOf, newKey, type Ad } from './ads';
import { sizeKey, widths } from './modules/photos';
import type { AppContext } from './server';

/** SQL, for a conversation `k`: whether the person wrote last, so the business has to answer. */
export const askWaits = 'coalesce((SELECT NOT l.by_business FROM ad_ask_lines l WHERE l.ask_id = k.id ORDER BY l.at DESC, l.id DESC LIMIT 1), k.answer IS NULL)';

const SAME = 'org_id, format, thing_kind, thing_id, link, headline, words, lang, subject, search_words, countries, languages, topics, headlines, texts, versions, cut_from, cut_seconds, ai_picture, extra, offer, rights, rights_until, practice, bid_way, target_cents, cost_cents, worth_cents, pay_by, bid_cents, daily_cents, video_id, reward, places, days, hours, cap, avoid, countries_out, towns, devices, choice_id, button, fields, questions, privacy_url, worth, ready, form_intro, form_thanks';

/** The next name: "Cloth" becomes "Cloth 2", "Cloth 2" becomes "Cloth 3". */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const base = name.replace(/ \d+$/, '');
  for (let n = 2; ; n++) {
    const next = `${[...base].slice(0, R.limits.nameMax - ` ${n}`.length).join('')} ${n}`;
    if (!taken.has(next)) return next;
  }
}

export async function copyAd(ctx: AppContext, a: Ad, maker: string, to: { id: string; campaign_id: string; goal: AdGoal } | null): Promise<string> {
  const { db } = ctx;
  const now = ctx.now();
  const id = newId('ad', now.getTime());
  const taken = new Set((await db.query<{ name: string }>("SELECT name FROM ads WHERE org_id = $1 AND state <> 'gone'", [a.org_id])).map((r) => r.name));
  // One format of an ad over several gets a campaign of its own again when the list is read.
  const place = to ?? (a.bring_id ? null : { id: a.set_id, campaign_id: a.campaign_id });
  await db.query(`INSERT INTO ads (id, maker_id, name, key, created_at, updated_at, starts_on, ends_on, campaign_id, set_id, ${SAME}) SELECT $2, $3, $4, $5, $6, $6, $7::date, CASE WHEN ends_on >= $7::date THEN ends_on END, $8, $9, ${SAME} FROM ads WHERE id = $1`,
    [a.id, id, maker, copyName(a.name, taken), newKey(), now.toISOString(), dayOf(now), place?.campaign_id ?? null, place?.id ?? null]);
  // Another campaign has another goal, with its own ways to pay.
  if (to && !paysFor(a.format, to.goal).includes(a.pay_by)) {
    const pay = paysFor(a.format, to.goal)[0]!;
    await db.query("UPDATE ads SET pay_by = $2, bid_cents = $3, bid_way = 'cap', target_cents = NULL WHERE id = $1", [id, pay, lowestCents(pay)]);
  }
  const cards = new Map<string, string>();
  for (const c of await cardsOf(db, a.id)) {
    const card = newId('adCard', now.getTime());
    cards.set(c.id, card);
    await db.query('INSERT INTO ad_cards (id, ad_id, n, headline, thing_kind, thing_id, link, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [card, id, c.n, c.headline, c.thing_kind, c.thing_id, c.link, now.toISOString()]);
  }
  // Only photos that passed every check, each as a file of its own: deleting one ad never takes another's.
  const photos = await db.query<{ id: string; user_id: string; live_id: string; file_key: string; sizes: string; bytes: number; shape: string | null; n: number | null }>(
    "SELECT p.id, p.user_id, p.live_id, p.file_key, p.sizes, p.bytes, x.shape, x.n FROM profile_photos p LEFT JOIN ad_pictures x ON x.photo_id = p.id WHERE p.kind = 'ad' AND p.status = 'shown' AND p.file_key IS NOT NULL AND p.sizes IS NOT NULL AND p.live_id = ANY($1) ORDER BY p.created_at, p.id", [[a.id, ...cards.keys()]]);
  for (const p of photos) {
    const photo = newId('photo', now.getTime());
    const prefix = `photos/${p.user_id}/${photo}/`;
    let whole = true;
    for (const w of widths(p)) {
      const f = await ctx.files.get(sizeKey(p.file_key, w));
      if (f) await ctx.files.put(sizeKey(prefix, w), f.bytes, f.contentType);
      else whole = false;
    }
    if (!whole) {
      for (const w of widths(p)) await ctx.files.remove(sizeKey(prefix, w));
      continue;
    }
    await db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, sizes, bytes, created_at, checked_at, live_id) VALUES ($1, $2, 'ad', 'shown', $3, $4, $5, $6, $6, $7)", [photo, p.user_id, prefix, p.sizes, p.bytes, now.toISOString(), cards.get(p.live_id) ?? id]);
    await db.query('INSERT INTO ad_pictures (photo_id, ad_id, card_id, shape, n) VALUES ($1, $2, $3, $4, $5)', [photo, id, cards.get(p.live_id) ?? null, p.shape, p.n ?? 0]);
  }
  return id;
}
