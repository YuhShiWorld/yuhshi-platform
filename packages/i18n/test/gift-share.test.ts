import { describe, expect, it } from 'vitest';
import { ar, en } from '../src/all';

// The sender of a gift never sees what the receiver gets (owner, 2026-12-10: "Sender is not supposed to have that
// message, only the receiver"). No gift word a sender reads carries a share or a percentage.
describe('gift words', () => {
  it('never tell the sender the receiver\'s share', () => {
    for (const pack of [en, ar] as Array<Record<string, string>>)
      for (const [k, v] of Object.entries(pack)) if (k.startsWith('gifts.')) expect(v, k).not.toMatch(/\d+\s?%|٪|85/);
  });
});
