import { ecosystemPrices, priceBands, type PriceBand } from '@yuhshi/contracts';
import register from '../../../registers/yuhdev.v1.json';
import { listPriceCents } from './billing';
import { events } from './events';
import { learn } from './learn';
import { market } from './market';
import { store } from './store';
import { work } from './work';

/** The rules of YuhDev and YuhAPI (registers/yuhdev.v1.json). The prices themselves are in @yuhshi/contracts. */
export const yuhdev = register;
const P = ecosystemPrices.dev;
export type DevTier = 'free' | 'pro';
export type DevReason = 'rules' | 'resale' | 'tracking' | 'load' | 'unsafe';
export type OpenThing = { id: string; what: string; filters: Record<string, string>; fields: Record<string, string>; example: Record<string, unknown>; /** One by its code has its longer words too. */ about?: boolean };
export const OPEN_THINGS = register.things as unknown as OpenThing[];
export const OPEN_ORIGIN = `https://${register.open.host}${register.open.address}`;

export const freeCalls = P.free.apiCalls;
export const freeChars = P.free.translationChars;
/** What a month includes. Translation is the same on both: YuhDev Pro is for calls. */
export const included = (tier: DevTier): { calls: number; chars: number } => ({ calls: tier === 'pro' ? P.pro.apiCalls : P.free.apiCalls, chars: P.free.translationChars });
export const proCents = (band: PriceBand): number => listPriceCents(P.pro.monthly, band);

/** Money is kept in thousandths of a cent, so a low price level is exact too. */
export const MILLI = 1000;
/** What the next step of calls costs in this price level. */
export const callsStepMilli = (band: PriceBand): number => Math.round(((P.perThousandCalls * MILLI * register.money.callsStep) / 1000) * priceBands[band]);
/** Translation costs the same everywhere (registers/yuhdev.v1.json money.bands). */
export const charsStepMilli = Math.round((P.perMillionTranslationChars * MILLI * register.money.charsStep) / 1_000_000);

/** What the checkout is asked for: "dev_…|pro", or money for an account ("dev_…|money|2500", in US cents). */
export const devItemId = (accountId: string, what: 'pro' | number): string => (what === 'pro' ? `${accountId}|pro` : `${accountId}|money|${what}`);
export function devItem(id: string): { accountId: string; what: 'pro' } | { accountId: string; what: 'money'; cents: number } | null {
  const [accountId, what, n, more] = id.split('|');
  if (!accountId || more !== undefined) return null;
  if (what === 'pro' && n === undefined) return { accountId, what };
  if (what !== 'money' || !n || !/^[1-9]\d{2,5}$/.test(n)) return null;
  const cents = Number(n);
  return cents >= register.money.addMin && cents <= register.money.addMax ? { accountId, what, cents } : null;
}

const idsOf = (list: ReadonlyArray<string | { id: string }>): string[] => list.map((x) => (typeof x === 'string' ? x : x.id));
/** What a filter can be, from the registers themselves; null for a country's letters, and for a category that depends on its group. */
export function filterValues(thing: string, filter: string): string[] | null {
  const all: Record<string, ReadonlyArray<string | { id: string }>> = { 'apps:category': store.categories, 'courses:subject': learn.subjects, 'lessons:subject': learn.subjects, 'events:topic': events.topics, 'market:group': market.groups, 'market:category': market.groups.flatMap((g) => g.categories), 'work:category': work.categories };
  const list = all[`${thing}:${filter}`];
  return list ? [...new Set(idsOf(list))].sort() : null;
}

/** YuhAPI as a standard OpenAPI description, made from the register, so it can never say something else. */
export function openApi(): Record<string, unknown> {
  const type = (v: unknown): Record<string, unknown> => (Array.isArray(v) ? { type: 'array', items: { type: 'string' } } : v === null ? { type: ['number', 'null'] } : { type: typeof v });
  const shape = (t: OpenThing) => ({ type: 'object', required: Object.keys(t.fields), properties: Object.fromEntries(Object.entries(t.fields).map(([k, d]) => [k, { ...type(t.example[k]), description: d }])) });
  const said = (schema: object, example: object) => ({ description: 'OK', content: { 'application/json': { schema, example } } });
  const refused = Object.fromEntries((['401', '402', '403', '404', '422', '429', '503'] as const).map((s) => [s, { description: OPEN_ERRORS[s], content: { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } } }]));
  const paths: Record<string, unknown> = {};
  for (const t of OPEN_THINGS) {
    paths[`/${t.id}`] = {
      get: {
        operationId: `list_${t.id}`, summary: t.what, parameters: Object.entries(t.filters).map(([name, description]) => ({ name, in: 'query', required: false, description, schema: { type: 'string', ...(filterValues(t.id, name) ? { enum: filterValues(t.id, name)! } : {}) } })),
        responses: { 200: said({ type: 'object', required: ['ok', 'items'], properties: { ok: { type: 'boolean' }, items: { type: 'array', items: shape(t) } } }, { ok: true, items: [t.example] }), ...refused },
      },
    };
    paths[`/${t.id}/{code}`] = {
      get: {
        operationId: `one_${t.id}`, summary: `One of them, by its code${t.about ? ', with its longer words' : ''}`, parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: said({ type: 'object', required: ['ok', 'item'], properties: { ok: { type: 'boolean' }, item: t.about ? { allOf: [shape(t), { type: 'object', properties: { about: { type: ['string', 'null'] } } }] } : shape(t) } }, { ok: true, item: t.example }), ...refused },
      },
    };
  }
  paths['/translate'] = {
    post: {
      operationId: 'translate', summary: 'Words in another language. They are passed on to be translated and not kept.',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['text', 'to'], properties: { text: { type: 'string', maxLength: register.limits.translateMax }, to: { type: 'string', description: 'A language code from /languages' }, from: { type: 'string', description: 'Left out, YuhShi finds it' } } }, example: { text: 'Good morning', to: 'fr' } } } },
      responses: { 200: said({ type: 'object', required: ['ok', 'text', 'from', 'to', 'characters'], properties: { ok: { type: 'boolean' }, text: { type: 'string' }, from: { type: ['string', 'null'] }, to: { type: 'string' }, characters: { type: 'integer' } } }, { ok: true, text: 'Bonjour', from: 'en', to: 'fr', characters: 12 }), ...refused },
    },
  };
  return {
    openapi: '3.1.0', info: { title: 'YuhAPI', version: '1', description: 'What is on yuhshi.com for everyone, and translation. Call it from your own server; never put a key in an app or a web page.' },
    servers: [{ url: OPEN_ORIGIN }], security: [{ key: [] }], paths,
    components: {
      securitySchemes: { key: { type: 'http', scheme: 'bearer' } },
      schemas: { Problem: { type: 'object', required: ['ok', 'code', 'message', 'retryable'], properties: { ok: { type: 'boolean' }, code: { type: 'string' }, message: { type: 'string' }, retryable: { type: 'boolean' }, retryAfter: { type: 'integer', description: 'Seconds to wait' } } } },
    },
  };
}
/** What each refusal means, for the guides and the description. */
export const OPEN_ERRORS = {
  401: 'The key is missing, wrong or ended.',
  402: 'The month’s free part is used and there is no money left. Add some in YuhDev.',
  403: 'YuhShi switched this off. YuhDev says why.',
  404: 'There is nothing here, or it isn’t on yuhshi.com any more. Take it out of your copy too.',
  422: 'Something in the request is not right; the message says what.',
  429: 'Too many calls this minute. Wait as long as retryAfter says.',
  503: 'Not available just now. Try again a little later.',
} as const;
