/** YuhSupport's desk and YuhAssist's part in it (registers/support.v1.json desk and assist; owner, 2026-12-24). */
import { describe, expect, it } from 'vitest';
import { words } from '@yuhshi/i18n';
import { assist } from '@yuhshi/registers/assist';
import { assistAnswers, canReopen, helpGroups, savedReplies, support as S, topicGuess } from '@yuhshi/registers/support';

const en = (k: string) => words('en').t(k as never, { minutes: 15, times: 5, hours: 48 } as never);

describe('YuhAssist in YuhSupport', () => {
  it('maps only real answers to real topics', () => {
    const facts = new Set(assist.facts.map((f) => f.id));
    for (const [fact, topic] of Object.entries(S.assist.topics)) {
      expect(facts.has(fact), fact).toBe(true);
      expect(S.topics, topic).toContain(topic);
    }
  });
  it('guesses a topic from what was written, and never for danger', () => {
    expect(topicGuess('How do I sign out?', en)).toBe('account');
    expect(topicGuess('Someone is threatening me and I am scared', en)).toBeNull();
    expect(topicGuess('', en)).toBeNull();
  });
  it('tries the English words too when nothing is found in the person’s own language', () => {
    const ar = (k: string) => words('ar').t(k as never, { minutes: 15, times: 5, hours: 48 } as never);
    expect(assistAnswers('How do I sign out?', ar, 1)).toEqual([]);
    expect(assistAnswers('How do I sign out?', ar, 1, en).map((f) => f.id)).toEqual(['signOut']);
    expect(topicGuess('How do I sign out?', ar, en)).toBe('account');
  });
  it('finds answers to show while waiting, never about danger or support itself', () => {
    expect(assistAnswers('How do I sign out?', en, 1).map((f) => f.id)).toEqual(['signOut']);
    expect(assistAnswers('Someone is threatening me', en)).toEqual([]);
    for (const f of assistAnswers('how do I contact support or write to you', en, 5)) expect(S.helpCentre.notHere).not.toContain(f.id);
  });
  it('orders saved replies with YuhAssist’s first, then A–Z, every answer once, never Get help now', () => {
    const r = savedReplies('How do I sign out?', en);
    expect(r[0]).toEqual({ id: 'signOut', fits: true });
    const ids = r.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('safety');
    expect(ids.sort()).toEqual(helpGroups.flatMap((g) => g.facts.map((f) => f.id)).filter((id) => id !== 'safety').sort());
    const rest = savedReplies('', en).map((x) => en(`assist.q.${x.id}`));
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b)));
  });
});

describe('reopening', () => {
  const now = new Date('2026-12-24T12:00:00.000Z');
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  it('is open to a closed case for the days the register says, and never to a joined one', () => {
    expect(canReopen({ state: 'closed', closedAt: ago(S.desk.reopenDays - 1) }, now)).toBe(true);
    expect(canReopen({ state: 'closed', closedAt: ago(S.desk.reopenDays + 1) }, now)).toBe(false);
    expect(canReopen({ state: 'open', closedAt: null }, now)).toBe(false);
    expect(canReopen({ state: 'closed', closedAt: ago(1), merged: true }, now)).toBe(false);
  });
});
