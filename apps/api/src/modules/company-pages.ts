import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { slugFor } from '@yuhshi/registers/blog';
import { companyChecks, companyPages as R, EMPTY_DRAFT, isClosed, type CompanyDraft, type CompanyKind } from '@yuhshi/registers/company-pages';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

/**
 * Open roles and newsroom stories on yuhshi.com (registers/company-pages.v1.json). Staff with the Blog role write; a
 * second person approves; readers only ever get the last approved words. What was taken down answers 410, and what waits
 * for its time answers as if it didn't exist.
 */
type Row = { id: string; kind: CompanyKind; slug: string | null; draft: CompanyDraft; live: CompanyDraft | null; state: 'draft' | 'review' | 'approved'; writers: string[]; sent_by: string | null; shown_at: string | Date | null; changed_at: string | Date | null; down_at: string | Date | null; updated_at: string | Date };
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const L = R.limits;
const MOVED = 'This changed since you opened it. Load it again and read it once more.';
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').slice(0, max) : undefined);
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.startsWith(v) ? v : null);

/** Only what the kind can hold, each in its own form; a field left out keeps what was there. */
function read(kind: CompanyKind, was: CompanyDraft, b: Record<string, unknown>): CompanyDraft {
  const d: CompanyDraft = { ...was, title: line(b.title, 200) ?? was.title, summary: line(b.summary, 400) ?? was.summary, words: typeof b.words === 'string' ? b.words.slice(0, L.wordsMax) : was.words };
  if (kind === 'story') {
    if ('showAt' in b) d.showAt = typeof b.showAt === 'string' && Number.isFinite(Date.parse(b.showAt)) ? new Date(b.showAt).toISOString() : null;
    if ('post' in b) d.post = typeof b.post === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(b.post) ? b.post : null;
    return d;
  }
  d.team = line(b.team, L.teamMax) ?? was.team;
  d.place = line(b.place, L.placeMax) ?? was.place;
  d.pay = line(b.pay, L.payMax) ?? was.pay;
  if (typeof b.remote === 'boolean') d.remote = b.remote;
  if (R.hours.includes(b.hours as string)) d.hours = b.hours as CompanyDraft['hours'];
  if ('closes' in b) d.closes = day(b.closes);
  if (Array.isArray(b.countries)) d.countries = [...new Set(b.countries.filter((c): c is string => typeof c === 'string' && /^[A-Z]{2}$/.test(c)))].sort();
  return d;
}

export function companyPagesModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const one = async (id: string) => (await db.query<Row>('SELECT * FROM company_pages WHERE id = $1', [id]))[0] ?? null;

    // ---- The Console ----

    const view = (r: Row, me: string) => ({
      id: r.id, kind: r.kind, slug: r.slug, draft: r.draft, live: r.live, state: r.state, at: iso(r.updated_at), shownAt: iso(r.shown_at), down: Boolean(r.down_at),
      closed: Boolean(r.live && isClosed(r.live, ctx.now())), checks: companyChecks(r.kind, r.draft, ctx.now()), mine: r.writers.includes(me) || r.sent_by === me,
    });
    const desk = async (me: string) => ({
      ok: true,
      items: (await db.query<Row>("SELECT * FROM company_pages ORDER BY (state = 'review') DESC, updated_at DESC LIMIT $1", [L.listMax])).map((r) => view(r, me)),
      steps: (await db.query<{ title: string; did: string; note: string | null; by: string | null; at: string | Date }>(
        "SELECT s.title, s.did, s.note, n.name AS by, s.at FROM company_page_steps s LEFT JOIN usernames n ON n.owner_id = s.by_id AND n.status = 'current' ORDER BY s.at DESC, s.id DESC LIMIT $1", [L.stepsShown],
      )).map((s) => ({ ...s, at: iso(s.at) })),
    });
    app.get('/internal/v1/company-pages', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, R.role);
      return me ? reply.header('cache-control', 'no-store').send(await desk(me)) : reply;
    });
    app.post<{ Body: { kind?: unknown } }>('/internal/v1/company-pages', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, R.role);
      if (!me) return reply;
      const kind = req.body?.kind;
      if (kind !== 'role' && kind !== 'story') return fail(reply, 'invalid', 'Choose a role or a story.');
      const at = ctx.now().toISOString();
      const id = newId('companyPage', ctx.now().getTime());
      await db.query('INSERT INTO company_pages (id, kind, draft, writers, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $5)', [id, kind, JSON.stringify(EMPTY_DRAFT), [me], at]);
      return reply.send({ ...(await desk(me)), id });
    });
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/internal/v1/company-pages/:id', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, R.role);
      if (!me) return reply;
      const r = await one(req.params.id);
      if (!r) return fail(reply, 'notFound', 'This isn’t here any more.');
      const b = req.body ?? {};
      if (b.at !== iso(r.updated_at)) return fail(reply, 'conflict', MOVED);
      // Changed words are a draft again: whoever changed them can't approve them, and readers keep the approved ones.
      const at = new Date(Math.max(ctx.now().getTime(), new Date(r.updated_at).getTime() + 1)).toISOString();
      const saved = await db.query<{ id: string }>(
        "UPDATE company_pages SET draft = $2, state = 'draft', sent_by = NULL, writers = (SELECT array_agg(DISTINCT w) FROM unnest(CASE WHEN state = 'approved' THEN '{}'::text[] ELSE writers END || ARRAY[$3::text]) w), updated_at = $4 WHERE id = $1 AND updated_at = $5 RETURNING id",
        [r.id, JSON.stringify(read(r.kind, r.draft, b)), me, at, iso(r.updated_at)],
      );
      return saved.length ? reply.send(await desk(me)) : fail(reply, 'conflict', MOVED);
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; note?: unknown; at?: unknown } }>('/internal/v1/company-pages/:id/do', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, R.role);
      if (!me) return reply;
      const r = await one(req.params.id);
      if (!r) return fail(reply, 'notFound', 'This isn’t here any more.');
      const { did, at: seen } = req.body ?? {};
      const note = line(req.body?.note, L.noteMax)?.trim() || null;
      if (seen !== iso(r.updated_at)) return fail(reply, 'conflict', MOVED);
      const now = ctx.now();
      const at = now.toISOString();
      const stamp = new Date(Math.max(now.getTime(), new Date(r.updated_at).getTime() + 1)).toISOString();
      let sql: string;
      let more: unknown[] = [];
      if (did === 'send' || did === 'approve') {
        const stop = companyChecks(r.kind, r.draft, now).find((c) => c.blocks);
        if (stop) return fail(reply, 'invalid', stop.words);
      }
      if (did === 'send') {
        if (r.state !== 'draft') return fail(reply, 'conflict', 'It is already on its way.');
        sql = "UPDATE company_pages SET state = 'review', sent_by = $4";
        more = [me];
      } else if (did === 'approve' || did === 'return') {
        if (r.state !== 'review') return fail(reply, 'conflict', 'It isn’t waiting for anyone.');
        if (r.writers.includes(me) || r.sent_by === me) return fail(reply, 'forbidden', 'Someone else has to read what you wrote or sent.');
        if (did === 'return') {
          if (!note) return fail(reply, 'invalid', 'Say what to change.', { field: 'note' });
          sql = "UPDATE company_pages SET state = 'draft', sent_by = NULL";
        } else {
          // The address is made once, from the first approved title, and never changes.
          const base = slugFor(r.draft.title) || r.id.toLowerCase().replace('_', '-');
          const taken = new Set((await db.query<{ slug: string }>('SELECT slug FROM company_pages WHERE kind = $1 AND slug LIKE $2 AND id <> $3', [r.kind, `${base}%`, r.id])).map((x) => x.slug));
          let slug = r.slug ?? base;
          for (let n = 2; !r.slug && taken.has(slug); n++) slug = `${base}-${n}`;
          const changed = Boolean(r.live) && JSON.stringify({ ...EMPTY_DRAFT, ...r.live }) !== JSON.stringify({ ...EMPTY_DRAFT, ...r.draft });
          const later = r.draft.showAt && Date.parse(r.draft.showAt) > now.getTime() ? r.draft.showAt : null;
          // What nobody has seen yet, or was taken down to come back later, starts at its time; the rest keeps its day.
          const unseen = !r.shown_at || new Date(r.shown_at).getTime() > now.getTime() || Boolean(r.down_at && later);
          sql = "UPDATE company_pages SET state = 'approved', live = draft, down_at = NULL, slug = $4, shown_at = $5, changed_at = $6";
          more = [slug, unseen ? (later ?? at) : iso(r.shown_at), unseen ? null : changed ? at : iso(r.changed_at)];
        }
      } else if (did === 'take-down') {
        if (!r.live || r.down_at) return fail(reply, 'conflict', 'Nobody can see this now.');
        sql = "UPDATE company_pages SET down_at = $4, state = 'draft', sent_by = NULL";
        more = [at];
      } else if (did === 'delete') {
        if (r.live) return fail(reply, 'conflict', 'This was approved before. Take it down instead.');
        sql = '';
      } else return fail(reply, 'invalid', 'Choose what to do.');
      const done = await db.transaction(async (tx) => {
        const moved = did === 'delete'
          ? await tx.query('DELETE FROM company_pages WHERE id = $1 AND updated_at = $2 AND live IS NULL RETURNING id', [r.id, iso(r.updated_at)])
          : await tx.query(`${sql}, updated_at = $3 WHERE id = $1 AND updated_at = $2 RETURNING id`, [r.id, iso(r.updated_at), stamp, ...more]);
        if (!moved.length) return false;
        await tx.query('INSERT INTO company_page_steps (page_id, title, did, note, by_id, at) VALUES ($1, $2, $3, $4, $5, $6)', [r.id, r.draft.title.trim() || 'Untitled', did, note, me, at]);
        return true;
      });
      return done ? reply.send(await desk(me)) : fail(reply, 'conflict', MOVED);
    });

    // ---- yuhshi.com ----

    const brief = (r: Row) => {
      const l = r.live!;
      const both = { slug: r.slug!, title: l.title.trim(), summary: l.summary.trim(), shownAt: iso(r.shown_at)!, changedAt: iso(r.changed_at) };
      return r.kind === 'story' ? { ...both, post: l.post } : { ...both, team: l.team.trim(), place: l.place.trim(), remote: l.remote, countries: l.countries, hours: l.hours, pay: l.pay.trim(), closes: l.closes, closed: isClosed(l, ctx.now()) };
    };
    for (const [word, kind] of [['careers', 'role'], ['newsroom', 'story']] as const) {
      app.get(`/v1/public/${word}`, async (_req, reply) => {
        const rows = await db.query<Row>('SELECT * FROM company_pages WHERE kind = $1 AND live IS NOT NULL AND down_at IS NULL AND shown_at <= $2 ORDER BY shown_at DESC, id DESC LIMIT $3', [kind, ctx.now().toISOString(), L.listMax]);
        return reply.header('cache-control', `public, max-age=${R.cacheSeconds}`).send({ ok: true, items: rows.filter((r) => kind === 'story' || !isClosed(r.live!, ctx.now())).map(brief) });
      });
      app.get<{ Params: { slug: string } }>(`/v1/public/${word}/:slug`, async (req, reply) => {
        const r = (await db.query<Row>('SELECT * FROM company_pages WHERE kind = $1 AND slug = $2 AND live IS NOT NULL AND shown_at <= $3', [kind, req.params.slug, ctx.now().toISOString()]))[0];
        if (!r) return fail(reply, 'notFound', 'This page isn’t here.');
        if (r.down_at) return reply.status(410).send({ ok: false, code: 'gone', message: 'This was removed.' });
        return reply.header('cache-control', `public, max-age=${R.cacheSeconds}`).send({ ok: true, item: { ...brief(r), words: r.live!.words } });
      });
    }
  };
}
