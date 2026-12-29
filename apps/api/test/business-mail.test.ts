/** Emails about ads, campaigns, surveys and payments a bank asks back (src/business-mail.ts; build session M5). */
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { words } from '@yuhshi/i18n';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { ads as A } from '@yuhshi/registers/ads';
import { emails as E } from '@yuhshi/registers/emails';
import { campaign as C } from '@yuhshi/registers/campaign';
import { insights as I } from '@yuhshi/registers/insights';
import { findPost } from '../src/post/finders';
import { sendWaiting } from '../src/post/send';
import { buildServer, type AppContext } from '../src/server';

const MINUTE = 60_000;
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let ctx: AppContext;
let boss = '';
let ama = '';
beforeEach(async () => {
  // Tuesday 8 December, noon.
  clock = new Date('2026-12-08T12:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  const o = { db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock, vault: new MemoryVault(), ownerUserIds: [] };
  app = await buildServer(o);
  ctx = o as unknown as AppContext;
  boss = await person('boss');
  ama = await person('ama');
  await db.query("INSERT INTO orgs (id, name, kind, country, owner_id, created_at) VALUES ('org1', 'Adom Foods', 'company', 'GH', $1, $2)", [boss, at()]);
  await db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ('org1', $1, 'owner', 'in', $2)", [boss, at()]);
  await look();
  mail.outbox.length = 0;
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const at = (ms = 0) => new Date(clock.getTime() + ms).toISOString();
const wait = (ms: number) => void (clock = new Date(clock.getTime() + ms));
async function person(name: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const { userId } = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string };
  await db.query("UPDATE users SET display_name = $2, country = 'GH', push_zone = 'Africa/Accra', signup_completed_at = $3 WHERE id = $1", [userId, name, at()]);
  return userId;
}
/** One look of the clock, a minute later: what went out, to whom. */
async function look() {
  mail.outbox.length = 0;
  wait(MINUTE);
  await findPost(ctx);
  return mail.outbox.map((m) => ({ to: m.to.split('@')[0], subject: m.subject, text: m.text }));
}
const put = (table: string, r: Record<string, unknown>) => db.query(`INSERT INTO ${table} (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(r));
const ad = (id: string, more: Record<string, unknown> = {}) => put('ads', { id, org_id: 'org1', maker_id: boss, name: 'Cloth', format: 'break', lang: 'en', bid_cents: 600, daily_cents: 500, starts_on: '2026-12-01', state: 'running', created_at: at(), updated_at: at(), ...more });
const order = (id: string, user: string, more: Record<string, unknown> = {}) => put('pay_orders', { id, user_id: user, kind: 'course', item_id: 'c1', title: 'Twi for beginners', amount_minor: 2000, currency: 'USD', status: 'paid', created_at: at(), environment: 'test', client_key: id, ...more });

it('has every word an email can need, in English and Arabic', () => {
  const keys = [
    ...['approve', 'decline', 'stop', 'fix'].map((x) => `post.now.ad.${x}`), ...['brief', 'survey'].flatMap((k) => ['approve', 'decline', 'stop'].map((x) => `post.now.${k}.${x}`)),
    ...['chosen', 'shown', 'looks-good', 'changes', 'posted', 'accepted', 'stopped', 'late', 'taken-down', 'video-removed'].map((x) => `post.now.work.${x}`),
    ...['open', 'won', 'lost', 'part'].map((x) => `post.now.bank.${x}`), ...['open', 'won', 'lost'].map((x) => `post.now.sale.${x}`), ...['paid', 'refused', 'final'].map((x) => `post.now.answers.${x}`),
    ...A.reasons.map((x) => `ads.reason.${x}`), ...C.reasons.map((x) => `camp.reason.${x}`), ...I.reasons.map((x) => `ins.reason.${x}`), ...I.refuse.map((x) => `sur.refuse.${x}`),
    ...E.choices.flatMap((c) => [`emails.choice.${c.id}`, `emails.choiceHint.${c.id}`, `post.why.choice.${c.id}`]),
  ];
  for (const lang of ['en', 'ar']) for (const k of keys) expect(words(lang).t(k as never), `${k} ${lang}`).not.toBe(k);
});

it('an ad: a person’s decision with its reason, a page that changed later, and nothing for an answer given at once', async () => {
  await ad('adv_1', { state: 'declined' });
  await db.query("INSERT INTO ad_decisions (ad_id, did, reason, note, by_id, at) VALUES ('adv_1', 'decline', 'landing', 'A note only YuhAds shows', $1, $2)", [ama, at(1000)]);
  await ad('adv_2', { name: 'Shawls', state: 'fix', sent_at: at(-86_400_000), link_at: at(2000) });
  await ad('adv_3', { name: 'Hats', state: 'fix', sent_at: at(1000), link_at: at(2000) });
  const sent = await look();
  expect(sent.map((m) => m.subject).sort()).toEqual(['News about your ad “Cloth”', 'News about your ad “Shawls”']);
  const cloth = sent.find((m) => m.subject.includes('Cloth'))!;
  expect(cloth).toMatchObject({ to: 'boss' });
  expect(cloth.text).toContain('Not approved');
  expect(cloth.text).toContain('isn’t what the ad says');
  expect(cloth.text).not.toContain('A note only');
  expect(cloth.text).toContain('https://app.yuhshi.com/profile/business/ads');
  expect(await look()).toEqual([]);
});

it('money for ads: once when little is left, with what is left', async () => {
  await order('o1', boss, { kind: 'ads' });
  await db.query("INSERT INTO ad_money (order_id, org_id, user_id, paid_cents, left_milli, told, told_at, at) VALUES ('o1', 'org1', $1, 2000, 3999000, true, $2, $3)", [boss, at(1000), at()]);
  const [m, ...rest] = await look();
  expect(rest).toEqual([]);
  expect(m).toMatchObject({ to: 'boss', subject: 'Adom Foods: the money for ads is almost used' });
  expect(m!.text).toContain('$39.99');
});

it('a question from an ad waits ten minutes, comes once a day, and never says who asked or what', async () => {
  await ad('adv_1');
  const ask = (id: string, answer: string | null = null) => db.query("INSERT INTO ad_asks (id, ad_id, org_id, asker_id, words, answer, asked_at) VALUES ($1, 'adv_1', 'org1', $2, 'Do you send to Kumasi?', $3, $4)", [id, ama, answer, at(1000)]);
  await ask('q1');
  expect(await look()).toEqual([]);
  wait(9 * MINUTE);
  const sent = await look();
  expect(sent.map((m) => m.subject)).toEqual(['A question for Adom Foods is waiting']);
  expect(sent[0]!.text).not.toMatch(/ama|Kumasi/);
  await ask('q2');
  wait(20 * MINUTE);
  expect(await look()).toEqual([]);
  wait(86_400_000);
  await ask('q3', 'Yes');
  wait(20 * MINUTE);
  expect(await look()).toEqual([]);
});

it('a form from an ad comes once a day, and never says who sent it, what they gave or how many', async () => {
  await ad('adv_1', { format: 'lead' });
  const lead = (id: string, user: string, when: string) => put('ad_leads', { id, ad_id: 'adv_1', org_id: 'org1', user_id: user, answers: JSON.stringify({ name: 'Ama Mensah' }), at: when });
  await lead('l1', ama, at(1000));
  const sent = await look();
  expect(sent.map((m) => [m.to, m.subject])).toEqual([['boss', 'Adom Foods: someone sent the form in your ad']]);
  expect(sent[0]!.text).not.toMatch(/\bama\b|Mensah/i);
  await lead('l2', boss, clock.toISOString());
  wait(20 * MINUTE);
  expect(await look()).toEqual([]);
});

it('the week’s ads come on Monday, in one email, only when they were seen, and can be switched off', async () => {
  await ad('adv_1');
  await ad('adv_2');
  for (const [id, day, views, clicks, milli] of [['adv_1', '2026-12-08', 100, 4, 1_000_000], ['adv_2', '2026-12-13', 20, 1, 250_000], ['adv_1', '2026-12-14', 999, 9, 9]] as const) await db.query('INSERT INTO ad_days (ad_id, day, views, clicks, milli) VALUES ($1, $2::date, $3, $4, $5)', [id, day, views, clicks, milli]);
  clock = new Date('2026-12-14T06:58:00.000Z');
  expect(await look()).toEqual([]);
  const sent = await look();
  expect(sent.map((m) => m.subject)).toEqual(['Adom Foods: your ads last week']);
  for (const x of ['120', '5', '$12.50']) expect(sent[0]!.text).toContain(x);
  expect(sent[0]!.text).not.toMatch(/\b999\b/);
  expect(sent[0]!.text).toContain('Stop these emails');
  expect(await look()).toEqual([]);
  await db.query(`UPDATE users SET email_prefs = '{"choices":{"business":false}}' WHERE id = $1`, [boss]);
  clock = new Date('2026-12-21T06:59:30.000Z');
  expect(await look()).toEqual([]);
});

it('someone who left the business no longer gets its results, and a night waits for morning', async () => {
  await ad('adv_1', { maker_id: ama });
  await ad('adv_2');
  for (const id of ['adv_1', 'adv_2']) await db.query("INSERT INTO ad_days (ad_id, day, views) VALUES ($1, '2026-12-09', 10)", [id]);
  await db.query("UPDATE users SET push_zone = 'America/Los_Angeles' WHERE id = $1", [boss]);
  clock = new Date('2026-12-14T06:59:30.000Z');
  expect(await look()).toEqual([]);
  clock = new Date('2026-12-14T16:00:00.000Z');
  await sendWaiting(ctx);
  expect(mail.outbox.map((m) => m.to)).toEqual(['boss@example.com']);
});

async function campaign() {
  await db.query("INSERT INTO campaigns (id, org_id, maker_id, brand, title, lang, category, post_kind, post_count, post_days, changes, pay_cents, places, apply_by, state, created_at, updated_at) VALUES ('c1', 'org1', $1, 'Adom Foods', 'Jollof at home', 'en', 'food', 'glints', 1, 14, 1, 12000, 2, '2026-12-20', 'open', $2, $2)", [boss, at()]);
  await db.query("INSERT INTO campaign_places (id, campaign_id, user_id, words, state, brand_new, moved_at, created_at) VALUES ('p1', 'c1', $1, 'My words', 'applied', true, $2, $2)", [ama, at()]);
}
let notes = 0;
const note = (event: string | null, by: string | null, brand: boolean, text = '') => db.query("INSERT INTO campaign_notes (id, place_id, user_id, by_brand, event, words, at) VALUES ($1, 'p1', $2, $3, $4, $5, $6)", [`n${++notes}`, by, brand, event, text, at(1000)]);

it('a brief: the decision, then that someone applied, never who or how many', async () => {
  await campaign();
  await db.query("INSERT INTO campaign_decisions (campaign_id, did, reason, by_id, at) VALUES ('c1', 'approve', NULL, $1, $2)", [ama, at(1000)]);
  await note('applied', ama, false);
  expect((await look()).map((m) => m.subject)).toEqual(['News about your brief “Jollof at home”']);
  wait(10 * MINUTE);
  const sent = await look();
  expect(sent.map((m) => [m.to, m.subject])).toEqual([['boss', 'Someone applied to “Jollof at home”']]);
  expect(sent[0]!.text).not.toMatch(/\bama\b|My words/);
});

it('a campaign’s steps go to the side they are for, and words between the two stay in YuhShi', async () => {
  await campaign();
  const who = async (event: string | null, by: string | null, brand: boolean) => {
    await note(event, by, brand, 'Private words');
    const sent = await look();
    for (const m of sent) {
      expect(m.text).not.toContain('Private words');
      expect(m.text).toContain(m.to === 'ama' ? '/profile/campaigns' : '/profile/business/briefs');
    }
    return sent.map((m) => m.to).sort();
  };
  expect(await who('chosen', boss, true)).toEqual(['ama']);
  expect(await who('shown', ama, false)).toEqual(['boss']);
  expect(await who('changes', boss, true)).toEqual(['ama']);
  expect(await who('late', null, false)).toEqual(['ama', 'boss']);
  expect(await who('stopped', ama, false)).toEqual(['boss']);
  expect(await who('stopped', boss, true)).toEqual(['ama']);
  expect(await who(null, ama, false)).toEqual([]);
  expect(await who('not-chosen', null, true)).toEqual([]);
});

it('a paid campaign isn’t told twice as an ordinary order', async () => {
  await db.query("INSERT INTO market_orders (id, number, kind, subject_id, buyer_id, seller_id, title, way, amount, currency, seller_gets, payment_ref, step, money, created_at, updated_at) SELECT 'mo' || w, 'YS-' || w, 'service', 'p1', $1, $2, 'Jollof at home', w, 12960, 'USD', 10440, w, 'delivered', 'held', $3, $3 FROM unnest(ARRAY['campaign', 'in-order']) w", [boss, ama, at()]);
  await db.query("INSERT INTO market_order_steps (order_id, step, by_who, at) SELECT 'mo' || w, 'delivered', 'seller', $1 FROM unnest(ARRAY['campaign', 'in-order']) w", [at(1000)]);
  expect((await look()).map((m) => m.text.includes('YS-in-order'))).toEqual([true]);
});

it('a survey: the decision, the end, and what a person decided about someone’s pay', async () => {
  await db.query("INSERT INTO surveys (id, org_id, maker_id, brand, title, lang, minutes, hour_cents, people, open_days, state, closed_at, created_at, updated_at) VALUES ('s1', 'org1', $1, 'Adom Foods', 'How you cook', 'en', 5, 1200, 6, 7, 'declined', NULL, $2, $2)", [boss, at()]);
  const did = (what: string, reason: string | null, take: string | null = null) => db.query("INSERT INTO survey_decisions (survey_id, take_id, did, reason, by_id, at) VALUES ('s1', $1, $2, $3, $4, $5)", [take, what, reason, boss, at(1000)]);
  await did('decline', 'length');
  const [no] = await look();
  expect(no).toMatchObject({ to: 'boss', subject: 'News about your survey “How you cook”' });
  expect(no!.text).toContain('It takes longer than it says.');
  await db.query("UPDATE surveys SET state = 'closed', closed_at = $1", [at(1000)]);
  expect((await look()).map((m) => m.subject)).toEqual(['Your survey “How you cook” is finished']);
  await db.query("INSERT INTO survey_takes (id, survey_id, user_id, state, started_at, until) VALUES ('t1', 's1', $1, 'refused', $2, $2)", [ama, at()]);
  await did('refuse', 'notRead', 't1');
  const [refused] = await look();
  expect(refused).toMatchObject({ to: 'ama', subject: 'Your answers to “How you cook”' });
  expect(refused!.text).toContain('You can ask for someone else to look');
  await did('pay', null, 't1');
  expect((await look())[0]!.text).toContain('You are paid for them');
});

it('a live key: whoever pays hears of it once, and a test key makes no noise', async () => {
  await db.query("INSERT INTO dev_accounts (id, user_id, org_id, what, rules_at, month, created_at) VALUES ('dev1', $1, 'org1', 'A site', $2, '2026-12', $2)", [ama, at()]);
  await db.query("INSERT INTO dev_keys (id, account_id, name, test, hash, last4, made_by, created_at) VALUES ('k1', 'dev1', 'Our website', false, 'h1', 'k7f2', $1, $2), ('k2', 'dev1', 'Trying', true, 'h2', 'aaaa', $1, $2)", [ama, at(1000)]);
  const [m, ...rest] = await look();
  expect(rest).toEqual([]);
  expect(m).toMatchObject({ to: 'boss', subject: 'A live YuhAPI key was made: “Our website”' });
  expect(m!.text).toContain('k7f2');
  expect(await look()).toEqual([]);
});

it('a payment a bank asks back: the buyer and each seller, when it opens and when it ends, and never twice', async () => {
  await db.query("INSERT INTO pay_bundles (id, user_id, status, partner_ref, amount_minor, currency, created_at, environment, client_key) VALUES ('b1', $1, 'paid', 'pi_1', 4000, 'USD', $2, 'test', 'b1')", [ama, at()]);
  await order('o1', ama, { bundle_id: 'b1', seller_id: boss, bank_asked_at: at(1000) });
  await order('o2', ama, { bundle_id: 'b1', title: 'YuhShi colours', bank_asked_at: at(1000) });
  await db.query("INSERT INTO pay_claims (id, ref, payment_ref, user_id, amount_minor, currency, state, reason, asking, opened_at, environment) VALUES ('cl1', 'r1', 'pi_1', $1, 4000, 'USD', 'answer', 'fraud', false, $2, 'test')", [ama, at(1000)]);
  const open = await look();
  expect(open.map((m) => m.to).sort()).toEqual(['ama', 'boss']);
  expect(open.find((m) => m.to === 'ama')!.text).toContain('$40.00');
  expect(open.find((m) => m.to === 'boss')!.text).toContain('Your part waits');
  // The seller is never told who the buyer is.
  expect(open.find((m) => m.to === 'boss')!.text).not.toMatch(/\bama\b/);
  expect(await look()).toEqual([]);
  await db.query("UPDATE pay_claims SET ended = 'lost', state = 'lost', part = true, ended_at = $1", [at(1000)]);
  await db.query('UPDATE pay_orders SET bank_asked_at = NULL');
  const end = await look();
  expect(end.find((m) => m.to === 'ama')!.text).toContain('part of the money');
  expect(end.find((m) => m.to === 'boss')!.text).toContain('yours again');
});
