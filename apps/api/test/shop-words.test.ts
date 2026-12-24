/** What people write in YuhMarket, YuhStore and YuhWork, in the reader's language (rule 40; src/market/words.ts). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider, testTranslator, type TextTranslator } from '@yuhshi/providers';
import { sayIn, sweepWords, type Words } from '../src/market/words';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let calls: string[];
let engine: TextTranslator;
let ctx: AppContext;
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  calls = [];
  const plain = testTranslator();
  engine = { detect: async (x) => (calls.push('detect'), plain.detect(x)), translate: async (x, f, t, keep) => (calls.push(`${f}>${t}:${(keep ?? []).join(',')}`), plain.translate(x, f, t, keep)) };
  const options = { db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), translate: engine }, siteOrigin: 'https://yuhshi.com', now: () => clock, files: new MemoryFileStore() };
  app = await buildServer(options);
  ctx = options as unknown as AppContext;
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type T = { userId: string; sessionToken: string };
async function member(name: string): Promise<T> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  return (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as T;
}
const ask = (w: T, url: string, to: unknown = 'en') => app.inject({ method: 'POST', url: `${url}/translate`, headers: { authorization: `Bearer ${w.sessionToken}` }, payload: { to } });
const FR = 'Bonjour, merci de votre visite';
const item = (owner: T, about = FR): Words => ({ id: 'lst_1', kind: 'market-listings', owner: owner.userId, texts: { about, empty: '' }, keep: ['Jollof'] });

describe('the words of a thing', () => {
  it('are translated once, kept until they change, and keep names as written', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    expect(await sayIn(ctx, kofi.userId, 'en', [item(ama)])).toEqual([{ id: 'lst_1', kind: 'market-listings', from: 'fr', texts: { about: `[en] ${FR}` }, improved: false }]);
    expect(calls).toEqual(['detect', 'fr>en:Jollof']);
    await sayIn(ctx, kofi.userId, 'en', [item(ama)]);
    expect(calls).toHaveLength(2);
    expect((await sayIn(ctx, kofi.userId, 'en', [item(ama, `${FR} !`)]))[0]!.texts.about).toBe(`[en] ${FR} !`);
    // The writer's own kept words change: made again.
    await db.query("UPDATE users SET translation_prefs = '{\"mine\":{\"keep\":[\"Bonjour\"]}}' WHERE id = $1", [ama.userId]);
    await sayIn(ctx, kofi.userId, 'en', [item(ama, `${FR} !`)]);
    expect(calls.at(-1)).toBe('fr>en:Bonjour,Jollof');
  });
  it('stay as written for the writer, for who reads that language, and when the writer or the reader says so', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    expect(await sayIn(ctx, ama.userId, 'en', [item(ama)])).toEqual([]);
    expect(await sayIn(ctx, kofi.userId, 'fr', [item(ama)])).toEqual([]);
    const asked = calls.length;
    // Known to be in their language: not asked again.
    await sayIn(ctx, kofi.userId, 'fr', [item(ama)]);
    expect(calls).toHaveLength(asked);
    for (const prefs of ['{"choices":{"fr":"never"}}', '{"understood":["fr"]}']) {
      await db.query('UPDATE users SET translation_prefs = $2 WHERE id = $1', [kofi.userId, prefs]);
      expect(await sayIn(ctx, kofi.userId, 'en', [item(ama)])).toEqual([]);
    }
    await db.query("UPDATE users SET translation_prefs = '{}' WHERE id = $1", [kofi.userId]);
    await db.query("UPDATE users SET translation_prefs = '{\"mine\":{\"translate\":false}}' WHERE id = $1", [ama.userId]);
    expect(await sayIn(ctx, kofi.userId, 'en', [item(ama)])).toEqual([]);
    expect(calls.filter((c) => c.startsWith('fr>en'))).toEqual([]);
  });
  it('show as written when the translator is away, and one that fails stops nothing else', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    const away = { ...ctx, providers: { ...ctx.providers, translate: { ...engine, translate: async (x: string) => { if (x.includes('visite')) throw new Error('away'); return 'Thanks'; } } } } as AppContext;
    expect(await sayIn(away, kofi.userId, 'en', [item(ama), { id: 'lst_2', kind: 'market-listings', owner: ama.userId, texts: { about: 'Merci' } }])).toMatchObject([{ id: 'lst_2', texts: { about: 'Thanks' } }]);
    const { translate: _none, ...without } = ctx.providers as { translate?: unknown };
    expect(await sayIn({ ...ctx, providers: without } as unknown as AppContext, kofi.userId, 'en', [item(ama)])).toEqual([]);
  });
  it('are made again once enough readers rate them low, and only a version that passes replaces them', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    await sayIn(ctx, kofi.userId, 'en', [item(ama)]);
    const rate = (w: T) => db.query("INSERT INTO translation_ratings (user_id, text_kind, text_id, from_lang, to_lang, stars, at) VALUES ($1, 'market-listings', 'lst_1', 'fr', 'en', 1, $2)", [w.userId, clock.toISOString()]);
    clock = new Date(clock.getTime() + 60_000);
    await rate(kofi);
    expect(await sweepWords(ctx)).toEqual({ checked: 0, improved: 0 });
    for (let n = 0; n < 4; n++) await rate(await member(`r${n}`));
    // The same words again pass nothing, and it is not tried every hour.
    clock = new Date(clock.getTime() + 60_000);
    expect(await sweepWords(ctx)).toEqual({ checked: 1, improved: 0 });
    expect(await sweepWords(ctx)).toEqual({ checked: 0, improved: 0 });
    await db.query('UPDATE shop_translations SET looked_at = NULL');
    engine.translate = async () => 'Hello, thank you for your visit';
    expect(await sweepWords(ctx)).toEqual({ checked: 1, improved: 1 });
    expect(await sayIn(ctx, kofi.userId, 'en', [item(ama)])).toMatchObject([{ texts: { about: 'Hello, thank you for your visit' }, improved: true }]);
    expect((await sayIn(ctx, (await member('new')).userId, 'en', [item(ama)]))[0]!.improved).toBe(false);
  });
});

describe('work between two people', () => {
  it('is translated for the two of them and nobody else, each person only what the other wrote', async () => {
    const [ama, kofi, out] = [await member('ama'), await member('kofi'), await member('out')];
    await db.query("INSERT INTO work_services (id, owner_id, code, category, state, title, about, created_at, updated_at) VALUES ('wsv_1', $1, 'k7fq2m9x', 'translation', 'draft', 'x', 'x', now(), now())", [ama.userId]);
    await db.query("INSERT INTO work_jobs (id, service_id, buyer_id, seller_id, title, category, brief, state, quote_note, moved_at, created_at) VALUES ('wjb_1', 'wsv_1', $1, $2, 'x', 'translation', 'Bonjour, une lettre', 'quoted', 'I can do it', now(), now())", [kofi.userId, ama.userId]);
    await db.query("INSERT INTO work_stages (id, job_id, n, title, what, amount, days, revisions) VALUES ('wst_1', 'wjb_1', 1, 'x', 'Merci, trois pages', 900, 3, 1)");
    await db.query("INSERT INTO work_notes (id, job_id, user_id, words, at) VALUES ('wnt_1', 'wjb_1', $1, 'Merci beaucoup', now()), ('wnt_2', 'wjb_1', $2, 'Bonjour Kofi', now())", [kofi.userId, ama.userId]);
    const url = '/v1/work/jobs/wjb_1';
    expect((await ask(out, url)).statusCode).toBe(404);
    expect((await ask(ama, url, 'english')).statusCode).toBe(422);
    expect((await ask(ama, url)).json().said.map((s: { id: string }) => s.id)).toEqual(['wjb_1', 'wnt_1']);
    expect((await ask(kofi, url)).json().said).toMatchObject([{ id: 'wst_1', kind: 'messages', texts: { what: '[en] Merci, trois pages' } }, { id: 'wnt_2' }]);
    // One title is the work's own name, and is not a stage's.
    expect((await ask(kofi, url)).json().said[0].texts).not.toHaveProperty('title');
  });
});
