/**
 * Whether a feature or a partner is switched on where someone is (registers/switches.v1.json). Asked on the server only.
 * `guardSwitches` stands in front of every route: an action that would start something switched off is refused there, so
 * no service has to ask for itself.
 */
import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { connectors, type Connector } from '@yuhshi/registers/partners';
import { launchBarMissing } from '@yuhshi/registers/launch-bar';
import { EVERYWHERE, isOn, stoppedBy, switchedFeature, switches, type Need, type SwitchedFeature } from '@yuhshi/registers/switches';
import { hashToken, requestToken } from './auth';
import { countVisits } from './insights';
import { meter } from './meter';
import { fail, type AppContext } from './server';
import { guardLimits } from './violations';

export async function switchesOf(db: Db, feature: string): Promise<Map<string, boolean>> {
  return new Map((await db.query<{ place: string; is_on: boolean }>('SELECT place, is_on FROM feature_switches WHERE feature = $1', [feature])).map((r) => [r.place, r.is_on]));
}
export async function featureOn(db: Db, feature: string, place: string | null): Promise<boolean> {
  const f = switchedFeature(feature);
  if (!f) throw new Error(`"${feature}" has no switch in registers/switches.v1.json`);
  return isOn(f, await switchesOf(db, feature), place);
}

/** What opens place by place is open for everyone in test mode, as its own service already is there. */
const startsOn = (ctx: Pick<AppContext, 'environment'>, f: SwitchedFeature) => (ctx.environment === 'live' ? f.on : true);

/** Which of these are off for someone in this place. One question to the database, however many. */
export async function offFor(ctx: Pick<AppContext, 'db' | 'environment'>, features: readonly SwitchedFeature[], place: string | null): Promise<SwitchedFeature[]> {
  if (!features.length) return [];
  const rows = await ctx.db.query<{ feature: string; place: string; is_on: boolean }>('SELECT feature, place, is_on FROM feature_switches WHERE feature = ANY($1) AND place = ANY($2)', [features.map((f) => f.id), place ? [EVERYWHERE, place] : [EVERYWHERE]]);
  return features.filter((f) => !isOn({ on: startsOn(ctx, f) }, new Map(rows.filter((r) => r.feature === f.id).map((r) => [r.place, r.is_on])), place));
}

/** The same for one feature by its id. */
export async function featureOnFor(ctx: Pick<AppContext, 'db' | 'environment'>, feature: string, place: string | null): Promise<boolean> {
  return (await offFor(ctx, [switchedFeature(feature)!], place)).length === 0;
}

/** The partners the code asks, each with its own switch; ids are "partner:stripe". */
export const switchedPartners = (connectors.connectors as readonly Connector[]).filter((c) => c.roles.some((r) => switches.partners.roles.includes(r))).sort((a, b) => a.name.localeCompare(b.name, 'en'));
const PARTNER = 'partner:';
/** A feature or a partner by its switch's id. */
export function switchFor(id: unknown): { id: string; name: string; places: boolean; on: boolean; needs?: Need } | null {
  if (typeof id === 'string' && id.startsWith(PARTNER)) {
    const c = switchedPartners.find((x) => x.id === id.slice(PARTNER.length));
    // GIFs come from one partner for everyone, whatever their country.
    return c ? { id, name: c.name, places: !c.roles.includes('gifs'), on: true } : null;
  }
  return switchedFeature(id);
}
/** Of these partners, the ones that are not switched off in this place. */
export async function partnersOn(db: Db, ids: readonly string[], place: string | null): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await db.query<{ feature: string; place: string; is_on: boolean }>('SELECT feature, place, is_on FROM feature_switches WHERE feature = ANY($1) AND place = ANY($2)', [ids.map((i) => PARTNER + i), place ? [EVERYWHERE, place] : [EVERYWHERE]]);
  return ids.filter((id) => isOn({ on: true }, new Map(rows.filter((r) => r.feature === PARTNER + id).map((r) => [r.place, r.is_on])), place));
}

/** Why something can't be switched on yet in the live system; empty when it can. */
export const missingBefore = (ctx: Pick<AppContext, 'environment'>, s: { needs?: Need }): string[] => (ctx.environment === 'live' && s.needs === 'launchBar' ? launchBarMissing() : []);

/** The country on the account of whoever sends this; null when nobody is signed in or they chose none. */
async function placeOf(ctx: AppContext, token: string): Promise<string | null> {
  if (!token) return null;
  return (await ctx.db.query<{ country: string | null }>('SELECT u.country FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2', [hashToken(token), ctx.now().toISOString()]))[0]?.country ?? null;
}

export const closedWords = (name: string) => `${name} isn’t open in your country right now. What you already have stays yours.`;

export function guardSwitches(ctx: AppContext, app: FastifyInstance): void {
  // Session M5's other hook on every route: who opened what a business offers (YuhInsights).
  countVisits(ctx, app);
  // What each request really uses, by country, for the staff page (registers/control.v1.json).
  meter(ctx, app);
  // What is switched off for one person after a broken rule (registers/violations.v1.json).
  guardLimits(ctx, app);
  app.addHook('preHandler', async (req, reply) => {
    const asked = stoppedBy(req.method, req.routeOptions.url ?? '', req.body);
    if (!asked.length) return;
    const off = await offFor(ctx, asked, await placeOf(ctx, requestToken(req).token));
    if (off[0]) return fail(reply, 'notOpenYet', closedWords(off[0].name));
  });
}
