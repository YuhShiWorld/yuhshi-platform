/** The invitation someone opened is kept through sign-up, and goes by itself (registers/invites.v1.json). */
import { describe, expect, it } from 'vitest';
import { forgetInvite, keepInvite, readInvite } from '../src/invite';

const store = () => {
  const m = new Map<string, string>();
  return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) } as unknown as Parameters<typeof keepInvite>[0];
};
const DAY = 86_400_000;
describe('the invitation kept on the device', () => {
  it('keeps a real code for 30 days, and nothing else', () => {
    const p = store();
    keepInvite(p, '?invite=<script>', 0);
    expect(readInvite(p, 0)).toBeNull();
    keepInvite(p, '?lang=en&invite=K7M2P9QA', 5);
    expect(readInvite(p, 5 + 29 * DAY)).toBe('k7m2p9qa');
    // Opening the same link again does not start its days again.
    keepInvite(p, '?invite=k7m2p9qa', 20 * DAY);
    expect(readInvite(p, 5 + 30 * DAY)).toBeNull();
    keepInvite(p, '?invite=k7m2p9qa', 40 * DAY);
    forgetInvite(p);
    expect(readInvite(p, 40 * DAY)).toBeNull();
  });
});
