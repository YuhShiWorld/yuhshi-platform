import { describe, expect, it } from 'vitest';
import { checkDisplayName, checkRealName, eventCatalog } from '../src/index';

describe('real name and display name (L19)', () => {
  it('keeps names in any script, spelling and order, tidying only spaces', () => {
    for (const n of ['Marvin Nforlem', 'Ngozi  Okonkwo-Adeyemi', "Seán O'Brien", '王小明', 'محمد بن سلمان', 'Thị Hồng Nguyễn', 'X Æ']) {
      const r = checkRealName(n);
      expect(r.ok, n).toBe(true);
    }
    expect(checkRealName('  Ama   Mensah ')).toEqual({ ok: true, name: 'Ama Mensah' });
  });
  it('refuses empty names, names without letters, contact details and hidden characters', () => {
    expect(checkRealName('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(checkRealName('12345')).toEqual({ ok: false, reason: 'noLetters' });
    expect(checkDisplayName('ama@mail.com')).toEqual({ ok: false, reason: 'contactDetails' });
    expect(checkDisplayName('Ama +234 803 123 4567')).toEqual({ ok: false, reason: 'contactDetails' });
    expect(checkDisplayName('ama.com')).toEqual({ ok: false, reason: 'contactDetails' });
    expect(checkDisplayName('Ama‮evil')).toEqual({ ok: false, reason: 'controlCharacters' });
    expect(checkDisplayName('a'.repeat(51))).toEqual({ ok: false, reason: 'tooLong' });
  });
  it('welcomes nicknames as display names', () => {
    expect(checkDisplayName('Sunny 🌞').ok).toBe(true);
  });
  it('records that names changed without ever writing the real name to the log', () => {
    expect(eventCatalog['names.set'].description).toMatch(/never the real name/);
  });
});
