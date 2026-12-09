import { describe, expect, it } from 'vitest';
import { labelsForScores, labelsForText } from '../src';

describe('hidden text labels', () => {
  const cases: [string, string[]][] = [
    ['WhatsApp me +234 803 555 0101', ['contact-details']],
    ['call me 0803 555 0101', ['contact-details']],
    ['(415) 555-0132', ['contact-details']],
    ['ama.mensah@gmail.com', ['contact-details']],
    ['write ama @ gmail . com', ['contact-details']],
    ['write ama @gmail.com', ['contact-details']],
    ['Thanks @kofi.b and @ana.souza', []],
    ['find me on insta: ama_travels', ['contact-details']],
    ['www.example.com', ['contact-details']],
    ['t.me/amatravels', ['contact-details']],
    ['4111 1111 1111 1111', ['payment-details']],
    ['$amamensah', ['payment-details']],
    ['ama@okaxis', ['payment-details']],
    ['chave pix: 11987654321', ['payment-details', 'contact-details']],
    ['send to PayPal', ['payment-details']],
    ['GB82 WEST 1234 5698 7654 32', ['payment-details']],
    ['123-45-6789', ['sensitive-numbers']],
    ['2345 6789 0123', ['sensitive-numbers']],
    ['123.456.789-09', ['sensitive-numbers']],
  ];
  for (const [text, labels] of cases) {
    it(`labels "${text}"`, () => expect(labelsForText(text).sort()).toEqual([...labels].sort()));
  }
  it('leaves ordinary words, years and short numbers alone', () => {
    for (const t of ['Lagos to Lisbon, one stamp at a time', 'Class of 2026', 'Room 12, 3 friends', 'Since 1998 · 24/7 · 100%', 'Ama Mensah', '']) expect(labelsForText(t)).toEqual([]);
  });
});

describe('content thresholds', () => {
  const base = { Drawing: 0, Hentai: 0, Neutral: 1, Porn: 0, Sexy: 0 };
  it('refuses clear sexual content, holds the doubtful for a person, passes the rest', () => {
    expect(labelsForScores({ ...base, Porn: 0.9, Neutral: 0.1 })).toEqual(['sexual']);
    expect(labelsForScores({ ...base, Hentai: 0.75 })).toEqual(['sexual']);
    expect(labelsForScores({ ...base, Porn: 0.5 })).toEqual(['uncertain']);
    expect(labelsForScores({ ...base, Sexy: 0.9 })).toEqual(['uncertain']);
    expect(labelsForScores({ ...base, Sexy: 0.6, Neutral: 0.4 })).toEqual([]);
    expect(labelsForScores(base)).toEqual([]);
  });
});
