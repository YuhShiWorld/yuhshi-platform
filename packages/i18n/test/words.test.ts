import { describe, expect, it } from 'vitest';
import { placeholders } from '@yuhshi/registers';
import { personNameMessages, TAGLINE, usernameMessages } from '@yuhshi/contracts';
import { ar, chooseableLanguages, directionOf, en, LANGUAGES, pickLanguage, words, type WordKey } from '../src/index';

const PACKS = { en, ar } as Record<string, Record<string, string>>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('screen words (W3, L6)', () => {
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
    for (const pack of Object.values(PACKS)) for (const [k, v] of Object.entries(pack)) for (const b of banned) expect(v.toLowerCase(), k).not.toContain(b.toLowerCase());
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
