/** Offensive words in usernames and codes (blocked-words.v1.json; build session M1, 2026-12-24). */
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkUsername, suggestUsernames } from '@yuhshi/contracts';
import licences from '../../../registers/licences.v1.json';
import data from '../src/blocked-words.v1.json';
import { codeSpells, wordVerdict } from '../src/blocked-words';

const reason = (name: string) => {
  const r = checkUsername(name, wordVerdict);
  return r.ok ? 'ok' : r.reason;
};

describe('offensive words in usernames', () => {
  it('refuses them alone, joined, with dots, numbers and stretched letters', () => {
    for (const n of ['fuckyou', 'f.u.c.k', 'fuuuuck_it', 'big.bitch', 'ass', 'ass_99', 'shit99', 'the.porn', 'sharmoota', 'ya_sharmota', 'kosomak', '9a7ba', 'ka7ba.x', 'khawal']) expect(reason(n), n).toBe('notAllowed');
  });
  it('sends numbers written in place of letters to a person', () => {
    for (const n of ['fvck3r', 'f0r3ver', 'am4']) expect(reason(n), n).toBe('ok');
    for (const n of ['n1gger', 'b1tchy', 'sh1t', 'my.p0rn']) expect(reason(n), n).toBe('review');
  });
  it('never refuses real names and good words that hold one inside', () => {
    for (const n of ['hassan', 'cassandra', 'harshit', 'akshita.p', 'dikshit', 'siriporn', 'pornchai', 'manal', 'marseille', 'scunthorpe', 'joaquim', 'montenegro', 'therapist.ama', 'grapes', 'assane', 'mamadou', 'khawaldeh', 'mrhandsome', 'cockatoo', 'class_of_99', 'who_remembers', 'pakistan1', 'essex.girl', 'sussex', 'dickens', 'haji.musa', 'shota', 'analytics', 'jamal', 'sheikha', 'mara', 'tina', 'airi', 'zac', 'ama4', 'kwame.99', 'nkosi', 'fatou', 'phuc.nguyen', 'niggle', 'snigger', 'cumbria', 'document']) expect(['ok', 'reserved'], n).toContain(reason(n));
  });
  it('lets a person decide where a word is also somebody’s name', () => {
    for (const n of ['dick', 'kike.garcia', 'semen_ivanov', 'negro', 'khara', 'nayek.r']) expect(reason(n), n).toBe('review');
  });
  it('never blocks who somebody is', () => {
    for (const n of ['gay.ama', 'lesbian_mum', 'queer', 'trans_joy', 'muslim', 'jewish.cook', 'christian', 'african', 'arab', 'gypsy', 'roma', 'black.joy']) expect(reason(n), n).toBe('ok');
  });
  it('never suggests one', () => {
    expect(suggestUsernames('bitch', (n) => wordVerdict(n) === null)).toEqual([]);
  });
});

describe('offensive words in random codes', () => {
  it('draws again, also when numbers read as letters', () => {
    for (const c of ['x4fuck2m', 'abcunt23', 'mm45543k', 'kka7bapq', '2r4p3mnq']) expect(codeSpells(c), c).toBe(true);
  });
  it('is rare enough that codes stay quick to make', () => {
    let refused = 0;
    const abc = '23456789abcdefghjkmnpqrstuvwxyz';
    for (let i = 0; i < 20_000; i++) if (codeSpells([...randomBytes(8)].map((b) => abc[b % 31]).join(''))) refused++;
    expect(refused / 20_000).toBeLessThan(0.05);
  });
});

describe('where the words come from', () => {
  it('names each list with its maker and a licence G10 allows', () => {
    const allowed = [...licences.allowed.licences, ...licences.allowedForDataAndFonts.licences];
    expect(data.sources.length).toBeGreaterThan(2);
    for (const s of data.sources) {
      expect(allowed).toContain(s.licence);
      expect(s.by && s.url.startsWith('https://') && s.version).toBeTruthy();
    }
  });
  it('keeps every word lower case, and says why a word goes to a person or is left out', () => {
    for (const w of [...data.inside, ...data.whole, ...data.codes, ...Object.keys(data.review)]) expect(w).toMatch(/^[a-z0-9]{3,}$/);
    for (const why of [...Object.values(data.review), ...Object.values(data.leftOut)]) expect(why.length).toBeGreaterThan(3);
  });
});
