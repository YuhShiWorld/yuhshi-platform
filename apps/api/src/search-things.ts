/**
 * What Search finds in YuhShi's services beside people, videos and apps: YuhShi Courses, YuhEvents, experiences, things for
 * sale, YuhWork services, shops and YuhSpaces. Each kind says where its words are and asks its own service who may see it,
 * so Search can never show more than the service itself does; nobody blocked either way, nothing from a service that is off
 * where the person lives.
 */
import type { Db } from '@yuhshi/db';
import { findMatches } from '@yuhshi/registers/find';
import type { AppContext } from './server';
import { featureOnFor } from './switches';
import { maySee as mayEvent } from './modules/events';
import { maySee as mayExperience } from './modules/explore';
import { maySeeCourse } from './modules/learn';
import { SHOWN as ITEM } from './modules/market';
import { blockedWith } from './modules/spaces';
import { SHOWN as SERVICE } from './modules/work';

export type FoundThing = { kind: ThingKind; id: string; name: string; by: string | null; place: string | null; at: string | null };
export const THING_KINDS = ['course', 'event', 'experience', 'item', 'service', 'shop', 'space'] as const;
export type ThingKind = (typeof THING_KINDS)[number];
type Row = { id: string; owner: string; name: string; also: string | null; place: string | null; at: string | Date | null };
type Kind = {
  /** Its switch (registers/switches.v1.json). */
  feature: string;
  /** Its words now, or nothing once it is gone: id, name and other words. */
  words: string;
  /** Those the person may see among $1 ids; $2 is the person, $3 now. */
  rows: string;
  may?: (db: Db, r: Record<string, unknown>, me: string) => Promise<boolean>;
};
const KINDS: Record<ThingKind, Kind> = {
  course: {
    feature: 'yuhlearn',
    words: "SELECT id, title AS name, subject AS also FROM learn_courses WHERE id = ANY($1) AND status = 'open' AND deleted_at IS NULL",
    rows: "SELECT c.*, c.teacher_id AS owner, c.title AS name, c.subject AS also, NULL AS place, NULL AS at FROM learn_courses c WHERE c.id = ANY($1) AND c.status = 'open' AND c.deleted_at IS NULL AND $2::text IS NOT NULL AND $3::text IS NOT NULL",
    may: (db, r, me) => maySeeCourse(db, me, r as never),
  },
  event: {
    feature: 'yuhevents',
    words: 'SELECT id, title AS name, topic AS also FROM yuh_events WHERE id = ANY($1) AND cancelled_at IS NULL AND ended_at IS NULL AND space_id IS NULL',
    rows: "SELECT e.*, e.host_id AS owner, e.title AS name, e.topic AS also, e.place, e.starts_at AS at FROM yuh_events e WHERE e.id = ANY($1) AND e.cancelled_at IS NULL AND e.ended_at IS NULL AND e.space_id IS NULL AND $2::text IS NOT NULL AND e.starts_at + e.minutes * interval '1 minute' > $3::timestamptz",
    may: (db, r, me) => mayEvent(db, r as never, me),
  },
  experience: {
    feature: 'yuhexplore',
    words: 'SELECT id, title AS name, kind AS also FROM explore_experiences WHERE id = ANY($1) AND closed_at IS NULL',
    rows: 'SELECT x.*, x.host_id AS owner, x.title AS name, x.kind AS also, x.place, (SELECT min(s.starts_at) FROM explore_sessions s WHERE s.experience_id = x.id AND s.cancelled_at IS NULL AND s.started_at IS NULL AND s.starts_at > $3::timestamptz) AS at FROM explore_experiences x WHERE x.id = ANY($1) AND x.closed_at IS NULL AND $2::text IS NOT NULL',
    may: async (db, r, me) => r.at !== null && (await mayExperience(db, r as never, me)),
  },
  item: {
    feature: 'yuhmarket',
    words: "SELECT id, live->>'title' AS name, live->>'category' AS also FROM market_listings WHERE id = ANY($1) AND live IS NOT NULL AND state <> 'removed'",
    rows: `SELECT l.id, l.owner_id AS owner, l.live->>'title' AS name, l.live->>'category' AS also, NULL AS place, NULL AS at FROM market_listings l WHERE l.id = ANY($1) AND ${ITEM} AND $2::text IS NOT NULL AND $3::text IS NOT NULL`,
  },
  service: {
    feature: 'yuhwork',
    words: "SELECT id, live->>'title' AS name, live->>'category' AS also FROM work_services WHERE id = ANY($1) AND live IS NOT NULL AND state <> 'removed'",
    rows: `SELECT s.id, s.owner_id AS owner, s.live->>'title' AS name, s.live->>'category' AS also, NULL AS place, NULL AS at FROM work_services s WHERE s.id = ANY($1) AND ${SERVICE} AND $2::text IS NOT NULL AND $3::text IS NOT NULL`,
  },
  shop: {
    feature: 'yuhmarket',
    words: "SELECT user_id AS id, live->>'name' AS name, NULL AS also FROM shops WHERE user_id = ANY($1) AND live IS NOT NULL",
    rows: "SELECT s.user_id AS id, s.user_id AS owner, s.live->>'name' AS name, NULL AS also, NULL AS place, NULL AS at FROM shops s WHERE s.user_id = ANY($1) AND s.live IS NOT NULL AND $2::text IS NOT NULL AND $3::text IS NOT NULL",
  },
  space: {
    feature: 'yuhspace',
    words: 'SELECT id, name, type AS also FROM yuh_spaces WHERE id = ANY($1) AND deleted_at IS NULL',
    // One by invitation only is found by its own members.
    rows: "SELECT s.id, s.founder_id AS owner, s.name, s.type AS also, NULL AS place, NULL AS at FROM yuh_spaces s WHERE s.id = ANY($1) AND s.deleted_at IS NULL AND (s.access <> 'invitation' OR EXISTS (SELECT 1 FROM yuh_space_members m WHERE m.space_id = s.id AND m.user_id = $2)) AND (EXISTS (SELECT 1 FROM yuh_space_members m WHERE m.space_id = s.id AND m.user_id = $2) OR NOT EXISTS (SELECT 1 FROM space_violations z WHERE z.space_id = s.id AND z.reversed_at IS NULL AND 'find' = ANY(z.limits) AND (z.until IS NULL OR z.until > $3)))",
  },
};

/** The words of these things, for the list Search reads (`readWaiting`). */
export async function thingWords(tx: Db, kind: string, ids: string[]): Promise<Array<{ id: string; texts: (string | null)[] }>> {
  if (!ids.length || !Object.hasOwn(KINDS, kind)) return [];
  return (await tx.query<{ id: string; name: string | null; also: string | null }>(KINDS[kind as ThingKind].words, [ids])).map((r) => ({ id: r.id, texts: [r.name, r.also?.replace(/-/g, ' ') ?? null] }));
}

/** What someone may see that starts with these words, up to `most` of each kind; `more` where there are others. */
export async function findThings(ctx: AppContext, me: string, q: string, most: number, read: number): Promise<{ things: FoundThing[]; more: ThingKind[] }> {
  const { db } = ctx;
  const country = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [me]))[0]?.country ?? null;
  const found = await db.query<{ kind: ThingKind; id: string }>('SELECT DISTINCT kind, id FROM (SELECT kind, id, row_number() OVER (PARTITION BY kind ORDER BY id DESC) AS n FROM search_terms WHERE kind = ANY($1) AND term LIKE $2) x WHERE n <= $3', [THING_KINDS, `${q}%`, read]);
  if (!found.length) return { things: [], more: [] };
  const apart = await blockedWith(db, me);
  const things: FoundThing[] = [];
  const more: ThingKind[] = [];
  for (const kind of THING_KINDS) {
    const ids = [...new Set(found.filter((f) => f.kind === kind).map((f) => f.id))];
    const K = KINDS[kind];
    if (!ids.length || !(await featureOnFor(ctx, K.feature, country))) continue;
    const rows = (await db.query<Row>(K.rows, [ids, me, ctx.now().toISOString()])).filter((r) => r.name && !apart.has(r.owner));
    const seen: Row[] = [];
    // The best first, so the check of who may see it is asked only for what will show.
    for (const r of findMatches(rows, q, { name: (x) => x.name, also: (x) => [x.also?.replace(/-/g, ' ')] })) {
      if (K.may && !(await K.may(db, r as unknown as Record<string, unknown>, me))) continue;
      if (seen.length === most) {
        more.push(kind);
        break;
      }
      seen.push(r);
    }
    const makers = new Map((await db.query<{ id: string; name: string | null }>("SELECT u.id, coalesce(u.display_name, n.name) AS name FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.id = ANY($1)", [[...new Set(seen.map((r) => r.owner))]])).map((u) => [u.id, u.name]));
    things.push(...seen.map((r) => ({ kind, id: r.id, name: r.name, by: kind === 'space' ? null : (makers.get(r.owner) ?? null), place: r.place, at: r.at ? new Date(r.at).toISOString() : null })));
  }
  return { things, more };
}
