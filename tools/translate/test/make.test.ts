/** The translation tool (language system L5): nothing it can't stand behind is kept as passed, and what must stay stays. */
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { testTranslations } from '@yuhshi/i18n';
import tool from '../../../registers/translate-tool.v1.json';
import { countBack, engines, jobsFor, keep, kept, listFile, makeLanguage, meaning, slips, unwrap, wrap, type Ask, type Engine, type Meaning } from '../src';

const source = {
  'home.title': 'Your YuhShis', 'home.hint': 'Tap {name} to say hello.', 'need.age': 'Do the age check first.',
  'x.count.one': '{count} change', 'x.count.other': '{count} changes', 'safety.note': 'Never send money to someone you don’t know.',
};
/** A pretend language: every English word with its letters turned round, so going back is exact. */
const turn = (s: string) => s.replace(/\{\w+\}|YuhShis?|[\p{L}’]+/gu, (w) => (/^\{|^YuhShi/.test(w) ? w : [...w].reverse().join('')));
const seen: { by: string; asks: Ask[]; to: string }[] = [];
const engine = (id: string, bend: (t: string, a: Ask, to: string) => string = (t) => t, covers: () => boolean = () => true): Engine => ({
  id, covers,
  async translate(asks, _from, to) {
    seen.push({ by: id, asks: [...asks], to });
    return asks.map((a) => bend(turn(a.text), a, to));
  },
});
const same: Meaning = { alike: async (p) => p.map(([a, b]) => (a === b ? 1 : 0.3)) };

describe('making a language', () => {
  it('writes every text with its own plural forms, and it passes all 11 checks', async () => {
    seen.length = 0;
    const made = await makeLanguage({ lang: 'pl', source, engines: [engine('writer'), engine('llm'), engine('nmt')], meaning: same });
    expect(made.open).toEqual([]);
    expect(Object.keys(made.pack).sort()).toEqual(['home.hint', 'home.title', 'need.age', 'safety.note', 'x.count.few', 'x.count.many', 'x.count.one', 'x.count.other']);
    expect(made.pack['x.count.few']).toBe('{count} segnahc');
    expect(testTranslations('pl', made.pack, source, made.records).failures).toEqual([]);
    // A text about safety has three passes, and the writer is told where a word stands.
    expect(made.records['safety.note']).toMatchObject({ passes: 3, agree: 1, en: source['safety.note'] });
    expect(seen.find((s) => s.by === 'writer' && s.to === 'pl')!.asks.find((a) => a.key === 'need.age')!.note).toBe(tool.context.notes['need.']);
    // Every way back is another engine's.
    expect(seen.filter((s) => s.to === 'en').map((s) => s.by)).toEqual(['llm', 'writer', 'writer']);
  });
  it('tries again with what was wrong, and says what no engine could do', async () => {
    seen.length = 0;
    const forgets = (t: string, a: Ask, to: string) => (to !== 'en' && a.key === 'home.hint' && !a.wrong ? 'paT ot yas olleh.' : t);
    const ok = await makeLanguage({ lang: 'fr', source, engines: [engine('writer', forgets), engine('nmt', forgets)], meaning: same });
    expect(ok.open).toEqual([]);
    expect(seen.some((s) => s.asks.some((a) => a.wrong?.includes('placeholders differ')))).toBe(true);
    const never = (t: string, a: Ask, to: string) => (to !== 'en' && a.key === 'home.hint' ? 'paT ot yas olleh.' : t);
    const not = await makeLanguage({ lang: 'fr', source, engines: [engine('writer', never), engine('nmt', never)], meaning: same });
    expect(not.open.map((f) => f.key)).toContain('home.hint');
  });
  it('makes only what changed, and never stands on one engine alone', async () => {
    const all = [engine('writer'), engine('nmt')];
    const before = await makeLanguage({ lang: 'fr', source, engines: all, meaning: same });
    seen.length = 0;
    const next = await makeLanguage({ lang: 'fr', source: { ...source, 'home.title': 'All your YuhShis' }, engines: all, meaning: same, before });
    expect([...new Set(seen.flatMap((s) => s.asks.map((a) => a.key)))]).toEqual(['home.title']);
    expect(next.pack['need.age']).toBe(before.pack['need.age']);
    await expect(makeLanguage({ lang: 'fr', source, engines: [engine('writer'), engine('llm', (t) => t, () => false)], meaning: same })).rejects.toThrow('needs two engines');
  });
  it('tries words written before as one of the passes', async () => {
    const draft = Object.fromEntries(Object.entries(source).map(([k, v]) => [k, turn(v)]));
    seen.length = 0;
    const made = await makeLanguage({ lang: 'fr', source: { 'home.title': source['home.title'] }, engines: [engine('writer', (t, _a, to) => (to === 'en' ? t : 'autre')), engine('nmt')], meaning: { alike: async (p) => p.map(() => 0.99) }, draft });
    expect(made.pack['home.title']).toBe(turn(source['home.title']));
  });
  it('is kept whole, and a word changed by hand no longer passes', async () => {
    const home = mkdtempSync(join(tmpdir(), 'yuhshi-lang-'));
    mkdirSync(join(home, 'src'));
    const made = await makeLanguage({ lang: 'fr', source, engines: [engine('writer'), engine('nmt')], meaning: same });
    expect(keep('fr', made, home, source).passed).toBe(true);
    expect(kept('fr', home)!.pack).toEqual(made.pack);
    expect(readFileSync(join(home, 'src/made-list.ts'), 'utf8')).toContain("{ code: 'fr', tested: true,");
    const byHand = { ...made.pack, 'need.age': 'Faites la vérification.' };
    expect(testTranslations('fr', byHand, source, made.records).failures.map((f) => f.check)).toContain(6);
    expect(testTranslations('fr', made.pack, { ...source, 'need.age': 'Do the age check now.' }, made.records).failures).toMatchObject([{ check: 6, key: 'need.age' }]);
    expect(listFile([])).toContain('MADE: readonly MadeLanguage[] = [];');
  });
});

describe('what must stay as it is', () => {
  it('goes through an engine in marked pieces and comes back whole', () => {
    const text = 'Open {name}’s YuhGlint on yuhshi.com & say "hi" to @ama.mensah';
    const w = wrap(text);
    expect(w.kept).toEqual(['{name}', 'YuhGlint', 'yuhshi.com', '@ama.mensah']);
    expect(unwrap(w.html, w.kept)).toBe(text);
    // An engine that changed a kept piece can't: ours is put back.
    expect(unwrap(w.html.replace('YuhGlint', 'YuhÉclat'), w.kept)).toBe(text);
  });
  it('a plural form is read with a real number, which becomes the placeholder again', () => {
    expect(jobsFor('ja', source).map((j) => j.key)).not.toContain('x.count.one');
    expect(jobsFor('ar', source).filter((j) => j.key.startsWith('x.count')).map((j) => j.key.split('.').pop())).toEqual(expect.arrayContaining(['zero', 'one', 'two', 'few', 'many', 'other']));
    expect(countBack('٣ تغييرات', '3|{count}')).toBe('{count} تغييرات');
    expect(countBack('1 000 000 de changements', '1000000|{count}')).toBe('{count} de changements');
    expect(countBack('تغييران', '2|{count}')).toBe('تغييران');
  });
  it('notices a lost not and another number, whatever a comparison says', () => {
    expect(slips('Nobody sees this.', 'No one sees this.')).toBe(false);
    expect(slips('You can’t undo this.', 'You can undo this.')).toBe(true);
    expect(slips('Up to 1,000 people', 'Up to 1000 people')).toBe(false);
    expect(slips('18 or over', '16 or over')).toBe(true);
  });
});

describe('asking Google', () => {
  const answers = (said: string[]) => async (url: string, init: { headers: Record<string, string>; body: string }) => {
    said.push(url);
    const body = JSON.parse(init.body) as { contents?: string[]; instances?: { content: string }[] };
    if (url.includes(':translateText')) return { ok: true, status: 200, json: async () => ({ translations: body.contents!.map((translatedText) => ({ translatedText })) }) };
    if (url.includes(':predict')) return { ok: true, status: 200, json: async () => ({ predictions: [{ embeddings: { values: body.instances![0]!.content.includes('money') ? [1, 0] : [0, 1] } }] }) };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '[{"id":0,"text":"Bonjour"}]' }] } }] }) };
  };
  it('uses each model where it knows the language, and the writer only when one is named', async () => {
    const said: string[] = [];
    const cloud = { project: 'p-1', token: async () => 't', fetch: answers(said) as never };
    expect(engines(cloud, (c) => c).map((e) => e.id)).toEqual(['llm', 'nmt']);
    const all = engines({ ...cloud, writer: 'a-model' }, (c) => c);
    expect(all.filter((e) => e.covers('sw')).map((e) => e.id)).toEqual(['writer', 'nmt']);
    expect(await all[0]!.translate([{ key: 'a', text: 'Hello' }], 'en', 'fr')).toEqual(['Bonjour']);
    expect(await all[2]!.translate([{ key: 'a', text: 'Open {name}' }], 'en', 'zh-Hans')).toEqual(['Open {name}']);
    expect(said[1]).toContain('/projects/p-1/locations/global:translateText');
    const m = meaning(cloud);
    expect(await m.alike([['a', 'a'], ['Send money', 'Send love'], ['Send money', 'Give money'], ['Send money', 'Never send money']])).toEqual([1, 0, 1, 0.5]);
  });
  it('waits when the service is busy, and stops when it says no', async () => {
    let n = 0;
    const waits: number[] = [];
    const busy = { project: 'p', token: async () => 't', wait: async (ms: number) => void waits.push(ms), fetch: (async () => (++n < 3 ? { ok: false, status: 429, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ translations: [{ translatedText: 'x' }] }) })) as never };
    expect(await engines(busy, (c) => c)[1]!.translate([{ key: 'a', text: 'y' }], 'en', 'fr')).toEqual(['x']);
    expect(waits).toEqual([1000, 2000]);
    const no = { ...busy, fetch: (async () => ({ ok: false, status: 403, json: async () => ({}) })) as never };
    await expect(engines(no, (c) => c)[1]!.translate([{ key: 'a', text: 'y' }], 'en', 'fr')).rejects.toThrow('403');
  });
});
