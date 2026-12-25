import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { placeholders } from '@yuhshi/registers';
import { personNameMessages, TAGLINE, usernameMessages } from '@yuhshi/contracts';
import { ar, chooseableLanguages, directionOf, en, LANGUAGES, pickLanguage, words, type WordKey } from '../src/index';

const PACKS = { en, ar } as Record<string, Record<string, string>>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('screen words (W3, L6)', () => {
  it('gives each key one meaning: no two word files share one, or one would quietly replace the other', () => {
    const seen = new Map<string, string>();
    const dir = join(import.meta.dirname, '..', 'src', 'packs');
    for (const f of ['en.ts', ...readdirSync(join(dir, 'lanes')).filter((x) => x.endsWith('.en.ts')).map((x) => `lanes/${x}`)])
      for (const [, key] of readFileSync(join(dir, f), 'utf8').matchAll(/^\s*['"]?([\w.-]+)['"]?\s*:\s*['"`]/gm)) {
        expect(seen.get(key!) ?? f, `${key} is in ${seen.get(key!)} and ${f}`).toBe(f);
        seen.set(key!, f);
      }
    expect(seen.size).toBeGreaterThan(3000);
  });
  it('has a pack for every language, with every source key and the same placeholders', () => {
    for (const l of LANGUAGES) {
      const pack = PACKS[l.code]!;
      expect(pack, l.code).toBeTruthy();
      for (const key of Object.keys(en) as WordKey[]) {
        expect(pack[key], `${l.code} ${key}`).toBeTruthy();
        // Plural forms may drop {count} where the language says the number in words ("one change").
        if (!/\.(zero|one|two)$/.test(key)) expect(vars(pack[key]!), `${l.code} ${key}`).toEqual(vars(en[key]));
      }
      for (const key of Object.keys(pack)) {
        const plural = key.match(/^(.*)\.(zero|one|two|few|many|other)$/);
        expect(key in en || (plural && `${plural[1]}.other` in en), `${l.code} has unknown key ${key}`).toBe(true);
      }
    }
  });

  it('keeps the tagline as the one source string, and the brand name never translated', () => {
    expect(en['app.tagline']).toBe(TAGLINE);
    for (const l of LANGUAGES) expect(PACKS[l.code]!['app.name']).toBe('YuhShi');
  });

  it('never puts filler, internal names or popularity words on screen', () => {
    const banned = [...placeholders.neverOnScreen, 'YuhLedger', 'YuhStat', 'YuhControl', 'YuhReach', 'followers', 'likes'];
    // One comparison at the end: one for every word of every language took over 5 seconds on GitHub's machines (2026-12-25).
    const low = banned.map((b) => b.toLowerCase());
    const found = Object.entries(PACKS).flatMap(([lang, pack]) => Object.entries(pack).flatMap(([k, v]) => low.filter((b) => v.toLowerCase().includes(b)).map((b) => `${lang} ${k}: ${b}`)));
    expect(found).toEqual([]);
  });

  it('shows packs to people only after they pass the translation testing; previews show drafts for checks', () => {
    expect(chooseableLanguages(false).map((l) => l.code)).toEqual(['en']);
    expect(chooseableLanguages(true).map((l) => l.code)).toEqual(['en', 'ar']);
    expect(pickLanguage(['ar-EG', 'en'], true)).toBe('ar');
    expect(pickLanguage(['ar-EG', 'en'], false)).toBe('en');
    expect(pickLanguage(['sw-KE'], true)).toBe('en');
  });

  it('reads Arabic right to left, with its own plural rules and numbers', () => {
    expect(directionOf('ar')).toBe('rtl');
    expect(directionOf('en')).toBe('ltr');
    const a = words('ar');
    expect(a.tn('sync.waiting', 1)).toBe('تغيير واحد في الانتظار');
    expect(a.tn('sync.waiting', 2)).toBe('تغييران في الانتظار');
    expect(a.tn('sync.waiting', 3)).toContain('تغييرات');
    const e = words('en');
    expect(e.tn('sync.waiting', 1)).toBe('1 change waiting');
    expect(e.tn('sync.waiting', 1200)).toBe('1,200 changes waiting');
    expect(e.t('common.backTo', { screen: 'Settings' })).toBe('Back to Settings');
    expect(e.size(20 * 1024 * 1024)).toBe('20 MB');
    expect(e.size(1536)).toBe('1.5 KB');
    expect(e.country('ng')).toBe('Nigeria');
  });

  it('has words for every reason a username or a name can be refused, matching the English source', () => {
    for (const r of Object.keys(usernameMessages)) expect(en[`handle.reason.${r}` as WordKey], r).toBe(usernameMessages[r as keyof typeof usernameMessages]);
    for (const r of Object.keys(personNameMessages)) expect(en[`names.reason.${r}` as WordKey], r).toBe(personNameMessages[r as keyof typeof personNameMessages]);
  });
});

describe('safety words (W4.2)', () => {
  it('match the safety register in English, for every reason and outcome', async () => {
    const { safety } = await import('@yuhshi/registers');
    for (const r of safety.reasons) {
      expect(en[`safety.reason.${r.id}` as WordKey], r.id).toBe(r.words.en);
      expect(en[`safety.hint.${r.id}` as WordKey], r.id).toBe(r.hint.en);
    }
    for (const g of safety.guidelines) expect(en[`safety.guideline.${g.id}` as WordKey], g.id).toBe(g.words.en);
    for (const o of safety.outcomes) {
      expect(en[`safety.outcome.${o.id}.reporter` as WordKey], o.id).toBe(o.forReporter.en);
      if (o.forPerson) expect(en[`safety.outcome.${o.id}.person` as WordKey], o.id).toBe(o.forPerson.en);
    }
  });
});

describe('avatar maker names (owner, 2026-12-10)', () => {
  it('names every option of every part, and a ring is never read as a colour', async () => {
    const { avatars } = await import('@yuhshi/registers');
    const parts = avatars.parts as Record<string, { options: readonly string[] }>;
    for (const pack of [en, ar] as Record<string, string>[]) {
      for (const [part, { options }] of Object.entries(parts))
        for (const o of options) {
          const key = part === 'ring' && o !== 'none' ? `avatar.option.ring.${o}` : `avatar.option.${o}`;
          expect(pack[key], key).toBeTruthy();
        }
      const colours = new Set(parts.head!.options.map((o) => pack[`avatar.option.${o}`]));
      for (const o of parts.ring!.options) if (o !== 'none') expect(colours.has(pack[`avatar.option.ring.${o}`])).toBe(false);
    }
  });
});

describe('Drops text (owner, 2026-12-10)', () => {
  it('names every live type a drop can come from, in the owner\'s order, in every language', () => {
    for (const pack of [en, ar] as Record<string, string>[])
      // In the owner's order everywhere (2026-12-10): YuhHop, YuhPub, YuhGo, G-YuhGo.
      expect(pack['discover.dropsEmptyBody']).toMatch(/YuhHop.*YuhPub.*YuhGo.*G-YuhGo/);
  });
});

describe('comment times (owner, 2026-12-11: on the viewer’s own clock and time zone)', () => {
  it('says how long ago, short and spoken, then a date after five weeks', () => {
    const e = words('en');
    const now = new Date('2026-12-11T12:00:00Z');
    expect(e.ago('2026-12-11T11:59:30Z', now).short).toBe('Just now');
    expect(e.ago('2026-12-11T05:00:00Z', now).short).toBe('7h');
    expect(e.ago('2026-12-11T05:00:00Z', now).spoken).toBe('7 hours ago');
    expect(e.ago('2026-12-08T12:00:00Z', now).short).toBe('3d');
    expect(e.ago('2026-11-20T12:00:00Z', now).short).toBe('3w');
    expect(e.ago('2026-09-01T12:00:00Z', now).short).not.toMatch(/w$/);
    expect(e.ago('2025-09-01T12:00:00Z', now).short).toContain('2025');
    expect(e.when('2026-12-11T05:00:00Z')).toMatch(/2026/);
    const a = words('ar');
    expect(a.ago('2026-12-11T05:00:00Z', now).spoken.length).toBeGreaterThan(0);
  });
});
