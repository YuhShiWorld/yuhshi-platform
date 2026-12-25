import { siteFolder } from '@yuhshi/registers';
import type { FastifyInstance } from 'fastify';
import { switches } from '@yuhshi/registers/switches';
import { offFor } from '../switches';
import { letterSent, letterSponsor, type Sponsor } from '../ads';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { languageInfo, words, type WordKey } from '@yuhshi/i18n';
import { darkTheme, lightTheme } from '@yuhshi/tokens';
import { blog, isPublic } from '@yuhshi/registers/blog';
import { cleanEmail, isDue, knownTimeZone, letter as L, postsFor } from '@yuhshi/registers/letter';
import { emailPrefs } from '@yuhshi/registers/emails';
import { dayDate, dayTimes, worldTimes, yuhshiDay } from '@yuhshi/registers/yuhshi-day';
import { hashToken, randomToken, requireUser } from '../auth';
import { stopAddress } from '../post/send';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

/**
 * YuhLetter (registers/letter.v1.json; YuhBlog integration brief, section 14, LOCKED; build session M1): YuhShi's news
 * by email, only to people who confirmed. Each issue is made from approved YuhBlog posts, approved by a second staff
 * member, then goes out by itself: each person's topics, in their language, at their day and local hour, never in quiet
 * hours, and nothing when there is nothing for them. No tracking; staff see totals only; leaving deletes the address.
 */
interface Subscriber {
  id: string; email: string; user_id: string | null; topics: string[]; lang: string; time_zone: string; day: string; hour: number;
  confirmed_at: string | Date | null; confirm_until: string | Date | null; asked_at: string | Date; manage_key: string;
}
interface Issue {
  id: string; status: 'draft' | 'review' | 'approved'; note: string; notes: Record<string, string>; post_ids: string[]; made_by: string; submitted_by: string | null;
  approved_by: string | null; approved_at: string | Date | null; returned: string | null; created_at: string | Date; sent: number; opened: number; unsubscribed: number;
  /** The edition about YuhShi Day of that year (dayEdition). */
  day_year: number | null;
}
type Post = { cover: { id: string; alt: string } | null; id: string; slug: string; title: string; summary: string; inShort: string[]; topics: string[]; translated: boolean; feature: string | null };

const HOUR = 3_600_000;
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const WHY = 'This link has ended or was already used.';

/** YuhBlog's topics; until staff have made any, the ones it starts with (registers/blog.v1.json). */
const topicsOf = async (db: Db) => {
  const made = await db.query<{ id: string; name: string; about: string }>('SELECT id, name, about FROM blog_topics ORDER BY name');
  return made.length ? made : (blog.topics.starter as string[]).map((id) => ({ id, name: words('en').t(`letter.topic.${id}` as WordKey), about: '' })).sort((a, b) => a.name.localeCompare(b.name));
};
const topicIds = async (db: Db) => new Set([...(blog.topics.starter as string[]), ...(await topicsOf(db)).map((t) => t.id)]);
const langOf = (v: unknown) => (typeof v === 'string' && /^[a-z]{2,3}$/.test(v) ? v : 'en');
/** Links in an email or a page: the site's own pages, in the person's language, with nothing that follows them. */
const page = (ctx: AppContext, lang: string, path: string) => `${ctx.siteOrigin}${siteFolder(lang)}/letter${path}`;

/** The issue's posts as they are now, in one language: a correction shows corrected, an unpublished post is gone. */
async function postsOf(ctx: AppContext, issue: Pick<Issue, 'post_ids'>, lang: string): Promise<Post[]> {
  const rows = await ctx.db.query<{ id: string; slug: string; status: string; live_title: string | null; live_summary: string | null; live_in_short: string[] | null; live_topics: string[] | null; live_feature: string | null; live_cover_id: string | null; live_cover_alt: string | null; publish_at: string | Date | null; embargo_until: string | Date | null; t_title: string | null; t_summary: string | null; t_in_short: string[] | null }>(
    `SELECT p.*, t.title AS t_title, t.summary AS t_summary, t.in_short AS t_in_short
       FROM blog_posts p LEFT JOIN blog_translations t ON t.post_id = p.id AND t.lang = $2 AND t.passed
      WHERE p.id = ANY($1)`,
    [issue.post_ids, lang],
  );
  const by = new Map(rows.map((r) => [r.id, r]));
  return issue.post_ids.flatMap((id) => {
    const r = by.get(id);
    if (!r || r.live_title === null || r.status === 'unpublished' || !isPublic({ status: 'published', publishAt: iso(r.publish_at), embargoUntil: iso(r.embargo_until) }, ctx.now())) return [];
    return [{ cover: r.live_cover_id ? { id: r.live_cover_id, alt: r.live_cover_alt ?? '' } : null, id: r.id, slug: r.slug, title: r.t_title ?? r.live_title, summary: r.t_summary ?? r.live_summary ?? '', inShort: r.t_title ? (r.t_in_short ?? []) : (r.live_in_short ?? []), topics: r.live_topics ?? [], translated: lang === 'en' || r.t_title !== null, feature: r.live_feature }];
  });
}

/** YuhShi Day in an edition about it, in the reader's language: the same words as the email about the Day. */
export function dayPart(ctx: AppContext, lang: string, year: number | null): { title: string; words: string; label: string; url: string } | null {
  if (!year) return null;
  const w = words(lang);
  return { title: w.t('post.day-soon.subject', { date: w.date(`${dayDate(year)}T12:00:00.000Z`, { dateStyle: 'long', timeZone: 'UTC' }) }), words: w.t('post.day-soon.body'), label: w.t('post.day-soon.button'), url: `${ctx.siteOrigin}${siteFolder(lang)}/yuhshi-day` };
}

/** One person's issue as plain text, which every mail app and screen reader can read. */
export function letterText(ctx: AppContext, issue: Issue, s: Pick<Subscriber, 'lang' | 'manage_key'>, posts: Post[], word: string | null = null, sponsor: Sponsor | null = null): { subject: string; text: string } {
  const w = words(s.lang);
  const note = issue.notes[s.lang] ?? issue.note;
  const day = dayPart(ctx, s.lang, issue.day_year);
  const blocks = posts.map((p) => [p.title, ...(p.translated ? [] : [w.t('letter.english')]), ...(p.inShort.length ? p.inShort.map((x) => `• ${x}`) : [p.summary]), w.t('letter.read', { url: `${ctx.siteOrigin}${siteFolder(s.lang)}/blog/${p.slug}` })].join('\n'));
  return {
    subject: day ? day.title : w.t('letter.subject', { title: posts[0]!.title }),
    text: [
      ...(word ? [`${w.t('post.word')} ${word}`] : []),
      ...(note ? [`${w.t('letter.from')}\n${note}`] : []),
      ...(day ? [`${day.title}\n${day.words}\n${day.label}: ${day.url}`] : []),
      ...blocks,
      // One marked sponsor block, with no tracking (YuhAds, places.letter).
      ...(sponsor ? [[w.t('letter.ad', { business: sponsor.org }), sponsor.headline, sponsor.words, sponsorUrl(ctx, s.lang, sponsor)].filter(Boolean).join('\n')] : []),
      `${w.t('letter.web', { url: page(ctx, s.lang, `/issues/${issue.id.toLowerCase()}`) })}`,
      [w.t('letter.why'), w.t('letter.change', { url: page(ctx, s.lang, `/settings?key=${s.manage_key}`) }), w.t('letter.stop', { url: page(ctx, s.lang, `/settings?key=${s.manage_key}&stop=1`) })].join('\n'),
    ].join('\n\n'),
  };
}

const safe = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/**
 * The same issue laid out: the posts' pictures, large words and one clear link each. Everything reads with pictures off
 * (each has its words), nothing is loaded that could tell anyone the email was opened (the pictures have the same
 * address for everybody), and no part needs a script. Colours are the tokens' own, light and dark.
 */
export function letterHtml(ctx: AppContext, issue: Issue, s: Pick<Subscriber, 'lang' | 'manage_key'>, posts: Post[], word: string | null = null, sponsor: Sponsor | null = null): string {
  const w = words(s.lang);
  const c = lightTheme;
  const d = darkTheme;
  const note = issue.notes[s.lang] ?? issue.note;
  const day = dayPart(ctx, s.lang, issue.day_year);
  const dir = languageInfo(s.lang).dir;
  const link = (url: string, label: string) => `<a class="a" href="${safe(url)}" style="color:${c.brand.text}">${safe(label)}</a>`;
  /** A line of the plain version whose address becomes the link itself. */
  const line = (text: string, url: string) => link(url, text.replace(url, '').replace(/[\s:：]+$/u, '').trim());
  const post = (p: Post) => {
    const url = `${ctx.siteOrigin}${siteFolder(s.lang)}/blog/${p.slug}`;
    return `<tr><td class="card"${p.translated ? '' : ' lang="en"'} style="background:${c.background.card};border-radius:20px;padding:20px">${p.cover ? `<img src="${safe(`${ctx.siteOrigin}/api/blog/pictures/${p.cover.id}?w=800`)}" alt="${safe(p.cover.alt)}" width="520" class="t" style="color:${c.text.primary};font-size:16px;display:block;width:100%;height:auto;border-radius:14px;margin:0 0 16px">` : ''}<h2 dir="auto" class="t" style="margin:0 0 8px;font-size:20px;line-height:1.3;color:${c.text.primary}">${safe(p.title)}</h2>${p.translated ? '' : `<p class="s" style="margin:0 0 8px;font-size:14px;color:${c.text.secondary}">${safe(w.t('letter.english'))}</p>`}${p.inShort.length ? `<ul class="t" style="margin:0 0 12px;padding-inline-start:20px;font-size:16px;line-height:1.5;color:${c.text.primary}">${p.inShort.map((x) => `<li dir="auto">${safe(x)}</li>`).join('')}</ul>` : `<p dir="auto" class="t" style="margin:0 0 12px;font-size:16px;line-height:1.5;color:${c.text.primary}">${safe(p.summary)}</p>`}<p style="margin:0;font-size:16px;font-weight:700">${line(w.t('letter.read', { url }), url)}</p></td></tr><tr><td style="height:12px"></td></tr>`;
  };
  // The sponsor block: says "Ad" and who pays; its link is the business's own address, never a tracked one.
  const ad = sponsor ? `<tr><td class="card" style="background:${c.background.card};border-radius:20px;padding:20px"><p class="s" style="margin:0 0 8px;font-size:14px;font-weight:700;color:${c.text.secondary}">${safe(w.t('letter.ad', { business: sponsor.org }))}</p><h2 dir="auto" lang="${safe(sponsor.lang)}" class="t" style="margin:0 0 8px;font-size:18px;line-height:1.3;color:${c.text.primary}">${safe(sponsor.headline)}</h2><p dir="auto" lang="${safe(sponsor.lang)}" class="t" style="margin:0 0 12px;font-size:16px;line-height:1.5;color:${c.text.primary}">${safe(sponsor.words)}</p>${sponsorUrl(ctx, s.lang, sponsor) ? `<p style="margin:0;font-size:16px;font-weight:700">${link(sponsorUrl(ctx, s.lang, sponsor)!, sponsor.headline)}</p>` : ''}</td></tr><tr><td style="height:12px"></td></tr>` : '';
  const dayCard = day ? `<tr><td class="card" style="background:${c.background.card};border-radius:20px;padding:20px"><h2 class="t" style="margin:0 0 8px;font-size:22px;line-height:1.3;color:${c.text.primary}">${safe(day.title)}</h2><p class="t" style="margin:0 0 12px;font-size:16px;line-height:1.5;color:${c.text.primary}">${safe(day.words)}</p><p style="margin:0;font-size:16px;font-weight:700">${link(day.url, day.label)}</p></td></tr><tr><td style="height:12px"></td></tr>` : '';
  const web = page(ctx, s.lang, `/issues/${issue.id.toLowerCase()}`);
  const change = page(ctx, s.lang, `/settings?key=${s.manage_key}`);
  const stop = page(ctx, s.lang, `/settings?key=${s.manage_key}&stop=1`);
  return `<!doctype html><html lang="${safe(s.lang)}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${safe(day ? day.title : posts[0]!.title)}</title><style>@media (prefers-color-scheme:dark){.page{background:${d.background.canvas}!important}.card{background:${d.background.card}!important}.t{color:${d.text.primary}!important}.s{color:${d.text.secondary}!important}.a{color:${d.brand.text}!important}}</style></head><body class="page" style="margin:0;background:${c.background.canvas};font-family:Figtree,system-ui,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="page" style="background:${c.background.canvas}"><tr><td align="center" style="padding:20px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px"><tr><td style="padding:0 8px 16px"><h1 class="t" style="margin:0;font-size:24px;color:${c.text.primary}">YuhLetter</h1>${word ? `<p class="s" style="margin:4px 0 0;font-size:14px;color:${c.text.secondary}">${safe(w.t('post.word'))} <strong class="t" dir="auto" style="color:${c.text.primary}">${safe(word)}</strong></p>` : ''}</td></tr>${note ? `<tr><td class="t" style="padding:0 8px 16px;font-size:16px;line-height:1.5;color:${c.text.primary}"><strong>${safe(w.t('letter.from'))}</strong><br><span dir="auto">${safe(note).replace(/\n/g, '<br>')}</span></td></tr>` : ''}${dayCard}${posts.map(post).join('')}${ad}<tr><td class="s" style="padding:8px;font-size:14px;line-height:1.7;color:${c.text.secondary}">${safe(w.t('letter.why'))}<br>${line(w.t('letter.web', { url: web }), web)}<br>${line(w.t('letter.change', { url: change }), change)}<br>${line(w.t('letter.stop', { url: stop }), stop)}</td></tr></table></td></tr></table></body></html>`;
}

/** Where the sponsor block goes: the business's web page, or the event's public page on yuhshi.com. */
function sponsorUrl(ctx: AppContext, lang: string, s: Sponsor): string | null {
  return s.link ?? (s.eventId ? `${ctx.siteOrigin}${siteFolder(lang)}/events/${s.eventId}` : null);
}

/** Leaves at once: the address and what it chose are deleted; only the issue's total remains. */
async function leave(db: Db, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const last = (await tx.query<{ issue_id: string }>('SELECT issue_id FROM letter_sends WHERE subscriber_id = $1 ORDER BY at DESC LIMIT 1', [id]))[0];
    const gone = await tx.query('DELETE FROM letter_subscribers WHERE id = $1 RETURNING id', [id]);
    if (last && gone.length) await tx.query('UPDATE letter_issues SET unsubscribed = unsubscribed + 1 WHERE id = $1', [last.issue_id]);
  });
}
/** A bounce or a complaint from the email partner removes the address. */
export async function letterBounced(db: Db, email: string): Promise<void> {
  const s = (await db.query<{ id: string }>('SELECT id FROM letter_subscribers WHERE email = $1', [email.toLowerCase()]))[0];
  if (s) await leave(db, s.id);
}

/** An account that is deleted takes its YuhLetter address with it (call it before the user row goes). */
export async function letterForget(db: Db, userId: string): Promise<void> {
  for (const s of await db.query<{ id: string }>('SELECT id FROM letter_subscribers WHERE user_id = $1', [userId])) await leave(db, s.id);
}

/**
 * Every hour, from 30 days before YuhShi Day (registers/letter.v1.json dayEdition): the issue about it makes itself, once
 * a year, with the posts waiting then, or alone. Two staff members still send and approve it.
 */
export async function makeDayEdition(ctx: AppContext): Promise<{ made: number }> {
  const now = ctx.now();
  const year = now.getUTCFullYear();
  if (year < yuhshiDay.when.firstYear) return { made: 0 };
  const from = worldTimes(year).from.getTime();
  if (now.getTime() < from - L.dayEdition.daysBefore * 24 * HOUR || now.getTime() >= from) return { made: 0 };
  return ctx.db.transaction(async (tx) => {
    const posts = await waitingPosts(tx, now);
    const id = newId('letterIssue', now.getTime());
    const made = await tx.query("INSERT INTO letter_issues (id, status, note, post_ids, made_by, created_at, day_year) VALUES ($1, 'draft', '', $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id", [id, posts.map((p) => p.id), L.dayEdition.madeBy, now.toISOString(), year]);
    if (made.length && posts.length) await tx.query('UPDATE blog_letter_queue SET issue_id = $1 WHERE post_id = ANY($2)', [id, posts.map((p) => p.id)]);
    return { made: made.length };
  });
}

/** Approved posts that wait for the next issue. */
const waitingPosts = (db: Pick<Db, 'query'>, now: Date) => db.query<{ id: string; title: string; topics: string[] | null }>(
  `SELECT p.id, p.live_title AS title, p.live_topics AS topics FROM blog_letter_queue q JOIN blog_posts p ON p.id = q.post_id
    WHERE q.issue_id IS NULL AND p.live_title IS NOT NULL AND p.status <> 'unpublished' AND COALESCE(p.publish_at, p.published_at) <= $1 AND (p.embargo_until IS NULL OR p.embargo_until <= $1)
    ORDER BY q.queued_at LIMIT $2`,
  [now.toISOString(), L.issue.postsMax],
);

/**
 * Every hour: approved issues go to everyone whose day and hour it is. Each person gets an issue once; the send is
 * written down first, so a restart never sends it twice.
 */
export async function sendLetters(ctx: AppContext): Promise<{ sent: number; failed: number }> {
  const now = ctx.now();
  // Addresses never confirmed are deleted when their link ends.
  await ctx.db.query('DELETE FROM letter_subscribers WHERE confirmed_at IS NULL AND confirm_until < $1', [now.toISOString()]);
  const issues = await ctx.db.query<Issue>("SELECT * FROM letter_issues WHERE status = 'approved' AND approved_at > $1 ORDER BY approved_at", [new Date(now.getTime() - L.issue.openForDays * 24 * HOUR).toISOString()]);
  let sent = 0;
  let failed = 0;
  for (const issue of issues) {
    const people = await ctx.db.query<Subscriber>(
      `SELECT * FROM letter_subscribers s WHERE s.confirmed_at IS NOT NULL AND s.confirmed_at <= $2
          AND NOT EXISTS (SELECT 1 FROM letter_sends d WHERE d.issue_id = $1 AND d.subscriber_id = s.id)`,
      [issue.id, iso(issue.approved_at)],
    );
    const inLang = new Map<string, Post[]>();
    const closedIn = new Map<string | null, Set<string>>();
    // One sponsor for each country and language of this issue (YuhAds, places.letter), never for anything about a reader.
    const sponsors = new Map<string, Sponsor | null>();
    for (const s of people.filter((x) => isDue({ day: x.day, hour: x.hour, timeZone: x.time_zone }, now))) {
      if (!inLang.has(s.lang)) inLang.set(s.lang, await postsOf(ctx, issue, s.lang));
      // Nothing about a service that isn't open where they are, except Safety, which goes to everyone: the country on their account; without one, only what is off everywhere.
      const country = s.user_id ? ((await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [s.user_id]))[0]?.country ?? null) : null;
      if (!closedIn.has(country)) closedIn.set(country, new Set((await offFor(ctx, switches.features, country)).map((f) => f.id)));
      const closed = closedIn.get(country)!;
      const posts = postsFor(s.topics, inLang.get(s.lang)!).filter((p) => !p.feature || !closed.has(p.feature) || p.topics.includes('safety'));
      // The edition about YuhShi Day is for everyone, until the Day begins where they are.
      if (issue.day_year && now >= dayTimes(issue.day_year, s.time_zone).startsAt) continue;
      // Alone, it would say the same as the email about the Day someone had already.
      const told = issue.day_year && !posts.length && s.user_id ? (await ctx.db.query("SELECT 1 FROM post_log WHERE user_id = $1 AND kind = 'day-soon' AND state = 'sent' AND key LIKE $2 LIMIT 1", [s.user_id, `${issue.day_year}:%`])).length > 0 : false;
      const first = await ctx.db.query('INSERT INTO letter_sends (issue_id, subscriber_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING issue_id', [issue.id, s.id, now.toISOString()]);
      if (!first.length || told || (!posts.length && !issue.day_year)) continue;
      try {
        // A member's safety word is in every email they get; it goes only to their own confirmed address.
        const word = emailPrefs((await ctx.db.query<{ email_prefs: unknown }>('SELECT email_prefs FROM users WHERE email = $1 AND email_confirmed_at IS NOT NULL', [s.email]))[0]?.email_prefs).word;
        // No ads for people on YuhPass Plus and above, as everywhere.
        const plan = s.user_id ? ((await ctx.db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [s.user_id]))[0]?.plan ?? 'free') : 'free';
        const key = `${country ?? ''}|${s.lang}`;
        if (plan === 'free' && !issue.day_year && !sponsors.has(key)) sponsors.set(key, await letterSponsor(ctx, { country, lang: s.lang }).catch(() => null));
        // Never beside YuhShi Day: no advertiser uses its name or look (registers/yuhshi-day.v1.json never).
        const sponsor = plan === 'free' && !issue.day_year ? (sponsors.get(key) ?? null) : null;
        await ctx.providers.email.send({ from: L.sender as 'updates', to: s.email, ...letterText(ctx, issue, s, posts, word, sponsor), html: letterHtml(ctx, issue, s, posts, word, sponsor), unsubscribeUrl: `${ctx.siteOrigin}/api/letter/stop?key=${s.manage_key}` });
        if (sponsor) await letterSent(ctx, sponsor.id, country).catch(() => undefined);
        await ctx.db.query('UPDATE letter_issues SET sent = sent + 1 WHERE id = $1', [issue.id]);
        sent++;
      } catch {
        // Not sent: it is tried again at the next hour of the same day.
        await ctx.db.query('DELETE FROM letter_sends WHERE issue_id = $1 AND subscriber_id = $2', [issue.id, s.id]);
        failed++;
      }
    }
  }
  return { sent, failed };
}

export function letterModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const db = ctx.db;
    // The email partner's signed notices: an address that no longer works, or a person who called an email junk. The
    // signature is over the exact words, so this one route keeps its body as it came.
    await app.register(async (own) => {
      own.removeAllContentTypeParsers();
      own.addContentTypeParser('*', { parseAs: 'string', bodyLimit: 256 * 1024 }, (_req, body, done) => done(null, body));
      own.post<{ Body: string }>('/internal/v1/email/notices', async (req, reply) => {
        const partner = ctx.providers.email;
        const notices = partner.readNotices?.({ headers: req.headers as Record<string, string | undefined>, body: String(req.body ?? '') }) ?? null;
        if (!notices) return fail(reply, 'forbidden', 'Not allowed.');
        for (const n of notices) {
          await letterBounced(db, n.email);
          await stopAddress(ctx, n.email, n.kind);
        }
        return reply.send({ ok: true });
      });
    });
    /** What a person chose, checked. Missing choices keep what they had. */
    const choicesOf = async (b: Record<string, unknown>, was: { topics: string[]; lang: string; time_zone: string; day: string; hour: number }) => {
      const known = await topicIds(db);
      const topics = Array.isArray(b.topics) ? [...new Set(b.topics.filter((t): t is string => typeof t === 'string' && known.has(t)))] : was.topics;
      const day = (L.choices.days as string[]).includes(b.day as string) ? (b.day as string) : was.day;
      const hour = L.choices.hours.includes(Number(b.hour)) ? Number(b.hour) : was.hour;
      return { topics, lang: b.lang === undefined ? was.lang : langOf(b.lang), time_zone: knownTimeZone(b.timeZone) ? b.timeZone : was.time_zone, day, hour };
    };
    const fresh = { topics: blog.topics.starter as string[], lang: 'en', time_zone: 'UTC', day: L.choices.day, hour: L.choices.hour };
    /** Topics were given, and none of them is a real one. */
    const noTopic = async (b: Record<string, unknown>) => {
      if (b.topics === undefined) return false;
      const known = await topicIds(db);
      return !Array.isArray(b.topics) || !b.topics.some((t) => known.has(t as string));
    };
    const view = (s: Subscriber) => ({ topics: s.topics, lang: s.lang, timeZone: s.time_zone, day: s.day, hour: s.hour, confirmed: s.confirmed_at !== null });

    /** Adds or changes an address and sends the confirming email. Says nothing about whether it was known. */
    const ask = async (email: string, b: Record<string, unknown>, userId: string | null): Promise<void> => {
      const now = ctx.now();
      const was = (await db.query<Subscriber>('SELECT * FROM letter_subscribers WHERE email = $1', [email]))[0];
      // Already on: nobody else can change its choices from the sign-up form, and no email is sent.
      if (was?.confirmed_at) return;
      if (was && now.getTime() - new Date(was.asked_at).getTime() < L.signUp.againAfterMinutes * 60_000) return;
      const c = await choicesOf(b, was ?? fresh);
      const token = randomToken();
      await db.query(
        `INSERT INTO letter_subscribers (id, email, user_id, topics, lang, time_zone, day, hour, confirm_hash, confirm_until, asked_at, manage_key) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (email) DO UPDATE SET user_id = COALESCE($3, letter_subscribers.user_id), topics = $4, lang = $5, time_zone = $6, day = $7, hour = $8, confirm_hash = $9, confirm_until = $10, asked_at = $11`,
        [newId('letterSubscriber', now.getTime()), email, userId, c.topics, c.lang, c.time_zone, c.day, c.hour, hashToken(token), new Date(now.getTime() + L.signUp.confirmHours * HOUR).toISOString(), now.toISOString(), randomToken()],
      );
      const w = words(c.lang);
      await ctx.providers.email.send({ from: L.sender as 'updates', to: email, subject: w.t('letter.confirm.subject'), text: `${w.t('letter.confirm.body', { hours: L.signUp.confirmHours })}\n${page(ctx, c.lang, `/confirm?token=${token}`)}\n\n${w.t('letter.confirm.ignore')}` });
    };
    const busy = async () => ((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM letter_subscribers WHERE confirmed_at IS NULL AND asked_at > $1', [new Date(ctx.now().getTime() - HOUR).toISOString()]))[0]?.n ?? 0) >= L.signUp.askedPerHour;

    // ---------- Public (yuhshi.com/letter): no sign-in, no cookies ----------
    app.get('/v1/public/letter', async (_req, reply) => reply.send({ ok: true, topics: await topicsOf(db), days: L.choices.days, hours: L.choices.hours }));

    app.post<{ Body: Record<string, unknown> }>('/v1/public/letter', async (req, reply) => {
      const b = req.body ?? {};
      const email = cleanEmail(b.email);
      if (!email) return fail(reply, 'invalid', 'Check your email address.', { field: 'email' });
      if (await noTopic(b)) return fail(reply, 'invalid', 'Choose at least one topic.', { field: 'topics' });
      if (await busy()) return fail(reply, 'rateLimited', 'Many people are signing up right now. Try again in an hour.', { retryAfter: 3600 });
      try {
        await ask(email, b, null);
      } catch (err) {
        app.log.error(err);
        return fail(reply, 'unavailable', 'We couldn’t send the email right now. Try again later.');
      }
      return reply.status(202).send({ ok: true });
    });

    app.post<{ Body: { token?: unknown } }>('/v1/public/letter/confirm', async (req, reply) => {
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      const s = token ? (await db.query<Subscriber>('UPDATE letter_subscribers SET confirmed_at = $2, confirm_hash = NULL, confirm_until = NULL WHERE confirm_hash = $1 AND confirm_until > $2 RETURNING *', [hashToken(token), ctx.now().toISOString()]))[0] : undefined;
      if (!s) return fail(reply, 'notFound', `${WHY} Sign up again to get a new one.`);
      return reply.send({ ok: true, ...view(s), key: s.manage_key });
    });

    const byKey = async (key: unknown) => (typeof key === 'string' && key ? (await db.query<Subscriber>('SELECT * FROM letter_subscribers WHERE manage_key = $1 AND confirmed_at IS NOT NULL', [key]))[0] : undefined);
    app.get<{ Querystring: { key?: string } }>('/v1/public/letter/mine', async (req, reply) => {
      const s = await byKey(req.query.key);
      return s ? reply.header('cache-control', 'private, no-store').send({ ok: true, ...view(s) }) : fail(reply, 'notFound', 'This address isn’t on YuhLetter.');
    });
    app.post<{ Body: Record<string, unknown> }>('/v1/public/letter/mine', async (req, reply) => {
      const b = req.body ?? {};
      const s = await byKey(b.key);
      // Leaving twice is still leaving.
      if (b.stop === true) {
        if (s) await leave(db, s.id);
        return reply.send({ ok: true, stopped: true });
      }
      if (!s) return fail(reply, 'notFound', 'This address isn’t on YuhLetter.');
      const c = await choicesOf(b, s);
      if (!c.topics.length) return fail(reply, 'invalid', 'Choose at least one topic, or unsubscribe.', { field: 'topics' });
      await db.query('UPDATE letter_subscribers SET topics = $2, lang = $3, time_zone = $4, day = $5, hour = $6 WHERE id = $1', [s.id, c.topics, c.lang, c.time_zone, c.day, c.hour]);
      return reply.send({ ok: true, ...view({ ...s, ...c }) });
    });

    // An issue on the web: every post of it, corrected where a post was corrected. Opened is a total, never who.
    app.get<{ Params: { id: string }; Querystring: { lang?: string } }>('/v1/public/letter/issues/:id', async (req, reply) => {
      const [prefix, body] = req.params.id.split('_');
      const id = `${prefix}_${(body ?? '').toUpperCase()}`;
      const issue = isId(id, 'letterIssue') ? (await db.query<Issue>("UPDATE letter_issues SET opened = opened + 1 WHERE id = $1 AND status = 'approved' RETURNING *", [id]))[0] : undefined;
      if (!issue) return fail(reply, 'notFound', 'There is no such issue.');
      const lang = langOf(req.query.lang);
      return reply.send({ ok: true, at: iso(issue.approved_at), note: issue.notes[lang] ?? issue.note, day: dayPart(ctx, lang, issue.day_year), posts: (await postsOf(ctx, issue, lang)).map(({ slug, title, summary, inShort, translated }) => ({ slug, title, summary, inShort, translated })) });
    });

    // ---------- In the app: your own ----------
    const own = async (userId: string) => {
      const u = (await db.query<{ email: string | null }>('SELECT email FROM users WHERE id = $1', [userId]))[0];
      // Only an address of your own: the account's, or the one you signed up with here.
      const s = (await db.query<Subscriber>('SELECT * FROM letter_subscribers WHERE user_id = $1 OR email = $2 ORDER BY (user_id = $1) DESC NULLS LAST LIMIT 1', [userId, u?.email ?? '']))[0] ?? null;
      return { email: s?.email ?? u?.email ?? null, s };
    };
    app.get('/v1/me/letter', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const { email, s } = await own(me);
      return reply.send({ ok: true, email, state: s ? (s.confirmed_at ? 'on' : 'waiting') : 'off', ...view(s ?? { ...fresh, id: '', email: '', user_id: null, confirmed_at: null, confirm_until: null, asked_at: '', manage_key: '' }), known: (await topicsOf(db)).map(({ id, name }) => ({ id, name })) });
    });
    app.put<{ Body: Record<string, unknown> }>('/v1/me/letter', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const b = req.body ?? {};
      const { email, s } = await own(me);
      if (b.on === false) {
        if (s) await leave(db, s.id);
        return reply.send({ ok: true, state: 'off' });
      }
      if (!email) return fail(reply, 'invalid', 'Add an email address in Security first.', { field: 'email' });
      if (await noTopic(b)) return fail(reply, 'invalid', 'Choose at least one topic.', { field: 'topics' });
      if (s?.confirmed_at) {
        const c = await choicesOf(b, s);
        await db.query('UPDATE letter_subscribers SET user_id = $2, topics = $3, lang = $4, time_zone = $5, day = $6, hour = $7 WHERE id = $1', [s.id, me, c.topics, c.lang, c.time_zone, c.day, c.hour]);
        return reply.send({ ok: true, state: 'on' });
      }
      try {
        await ask(email, b, me);
      } catch (err) {
        app.log.error(err);
        return fail(reply, 'unavailable', 'We couldn’t send the email right now. Try again later.');
      }
      return reply.send({ ok: true, state: 'waiting' });
    });

    // ---------- YuhShi Console (the Blog role, signed in with a passkey) ----------
    const waiting = () => waitingPosts(db, ctx.now());
    const issueOf = async (id: string) => (isId(id, 'letterIssue') ? (await db.query<Issue>('SELECT * FROM letter_issues WHERE id = $1', [id]))[0] : undefined);

    app.get('/internal/v1/letter', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const issues = await db.query<Issue>('SELECT * FROM letter_issues ORDER BY created_at DESC LIMIT 50');
      const people = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM letter_subscribers WHERE confirmed_at IS NOT NULL'))[0]!.n;
      return reply.send({
        ok: true, me: staff, subscribers: people, waiting: await waiting(),
        issues: await Promise.all(issues.map(async (i) => ({
          id: i.id, status: i.status, day: i.day_year ? dayDate(i.day_year) : null, note: i.note, returned: i.returned, madeBy: i.made_by, submittedBy: i.submitted_by, approvedAt: iso(i.approved_at), createdAt: iso(i.created_at),
          sent: i.sent, opened: i.opened, unsubscribed: i.unsubscribed, posts: (await postsOf(ctx, i, 'en')).map((p) => ({ id: p.id, title: p.title, topics: p.topics })),
          mayApprove: i.status === 'review' && i.made_by !== staff && i.submitted_by !== staff,
        }))),
      });
    });
    // The issue makes itself from the posts waiting for it.
    app.post<{ Body: { note?: unknown } }>('/internal/v1/letter/issues', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
      if ([...note].length > L.issue.noteMax) return fail(reply, 'invalid', `Keep the note under ${L.issue.noteMax} characters.`, { field: 'note' });
      const posts = await waiting();
      if (!posts.length) return fail(reply, 'conflict', 'No posts are waiting for an issue. Nothing is sent when there is nothing new.');
      const id = newId('letterIssue', ctx.now().getTime());
      await db.transaction(async (tx) => {
        await tx.query("INSERT INTO letter_issues (id, status, note, post_ids, made_by, created_at) VALUES ($1, 'draft', $2, $3, $4, $5)", [id, note, posts.map((p) => p.id), staff, ctx.now().toISOString()]);
        await tx.query('UPDATE blog_letter_queue SET issue_id = $1 WHERE post_id = ANY($2)', [id, posts.map((p) => p.id)]);
      });
      return reply.status(201).send({ ok: true, id });
    });
    app.post<{ Params: { id: string }; Body: { step?: unknown; note?: unknown } }>('/internal/v1/letter/issues/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.approve);
      if (!staff) return reply;
      const i = await issueOf(req.params.id);
      if (!i) return fail(reply, 'notFound', 'There is no such issue.');
      const note = typeof req.body?.note === 'string' ? req.body.note.trim() : null;
      const step = req.body?.step;
      if (i.status === 'approved') return fail(reply, 'conflict', 'This issue is approved. It goes out by itself and can’t be changed.');
      if (note !== null && [...note].length > L.issue.noteMax) return fail(reply, 'invalid', `Keep the note under ${L.issue.noteMax} characters.`, { field: 'note' });
      if (step === 'save' || step === 'submit') {
        if (i.status !== 'draft') return fail(reply, 'conflict', 'This issue is waiting for approval. Send it back first to change it.');
        await db.query('UPDATE letter_issues SET note = $2, status = $3, submitted_by = $4, returned = NULL WHERE id = $1', [i.id, note ?? i.note, step === 'submit' ? 'review' : 'draft', step === 'submit' ? staff : i.submitted_by]);
      } else if (step === 'delete') {
        if (i.day_year) return fail(reply, 'conflict', 'The YuhShi Day edition makes itself and can’t be deleted. Leave it here if it shouldn’t go out.');
        // Its posts wait for the next one.
        await db.transaction(async (tx) => {
          await tx.query('UPDATE blog_letter_queue SET issue_id = NULL WHERE issue_id = $1', [i.id]);
          await tx.query('DELETE FROM letter_issues WHERE id = $1', [i.id]);
        });
      } else if (step === 'return' || step === 'approve') {
        if (i.status !== 'review') return fail(reply, 'conflict', 'This issue is not waiting for approval.');
        if (step === 'return') {
          if (!note) return fail(reply, 'invalid', 'Say what needs changing.', { field: 'note' });
          await db.query("UPDATE letter_issues SET status = 'draft', returned = $2 WHERE id = $1", [i.id, note]);
          return reply.send({ ok: true });
        }
        if (i.made_by === staff || i.submitted_by === staff) return fail(reply, 'forbidden', 'A second staff member approves each issue. You made this one or sent it for approval.');
        if (!i.day_year && !(await postsOf(ctx, i, 'en')).length) return fail(reply, 'conflict', 'None of its posts are public any more.');
        // The note in the languages people chose; English where it can't be translated.
        const notes: Record<string, string> = {};
        if (i.note && ctx.providers.translate) {
          for (const { lang } of await db.query<{ lang: string }>("SELECT DISTINCT lang FROM letter_subscribers WHERE lang <> 'en'")) {
            const t = await ctx.providers.translate.translate(i.note, 'en', lang, ['YuhShi']).catch(() => null);
            if (t) notes[lang] = t;
          }
        }
        // Only if nobody changed it meanwhile.
        const done = await db.query("UPDATE letter_issues SET status = 'approved', approved_by = $2, approved_at = $3, notes = $4 WHERE id = $1 AND status = 'review' RETURNING id", [i.id, staff, ctx.now().toISOString(), JSON.stringify(notes)]);
        if (!done.length) return fail(reply, 'conflict', 'This issue has changed. Open it again.');
      } else return fail(reply, 'invalid', 'Choose what to do with this issue.');
      return reply.send({ ok: true });
    });
  };
}
