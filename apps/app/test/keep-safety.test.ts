/** Reports and blocks from calls, rooms and YuhPub are never lost with the connection (M, 2026-12-23). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type R = { ok: boolean; kind?: string; message?: string | null };
const make = (answers: R[], store: Record<string, unknown> = {}) => {
  const queued: Array<[string, Record<string, unknown>]> = [];
  const sent: string[] = [];
  return {
    queued,
    sent,
    store,
    session: {
      api: { post: async (path: string) => (sent.push(path), answers.shift() ?? { ok: true }) },
      keep: async (k: string, v: unknown) => void (store[k] = v),
      kept: async (k: string) => store[k] ?? null,
      queue: async (type: string, _id: string, body: Record<string, unknown>) => (queued.push([type, body]), true),
    } as never,
  };
};
const body = { reason: 'harassment', alsoBlock: true, frames: ['x'] };
const OFF: R = { ok: false, kind: 'offline', message: null };

describe('reports and blocks made in a call', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });
  it('keeps a report with no connection, says so truthfully, and sends it when the connection is back', async () => {
    const { sendReport, reportedKey } = await import('../src/calls/keep-safety');
    const s = make([OFF, OFF, { ok: true }]);
    expect(await sendReport(s.session, '/v1/now/calls/a/report', 'usr_1', body)).toEqual({ ok: true });
    expect(reportedKey()).toBe('now.reportedKept');
    expect(s.store['safety:waiting']).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.store['safety:waiting']).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.store['safety:waiting']).toEqual([]);
    expect(s.sent).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(20000);
    expect(s.sent).toHaveLength(3);
  });
  it('after a restart it still goes, and as a report about the person when the call is gone', async () => {
    const { startSafety } = await import('../src/calls/keep-safety');
    const s = make([{ ok: false, kind: 'refused', message: 'This room has closed.' }], { 'safety:waiting': [{ path: '/v1/spaces/a/rooms/b/report', target: 'usr_1', body }] });
    await startSafety(s.session);
    expect(s.queued).toEqual([['report.filed', { subjectKind: 'person', userId: 'usr_1', reason: 'harassment', alsoBlock: true }]]);
    expect(s.store['safety:waiting']).toEqual([]);
  });
  it('says a refusal instead of closing as if it was sent', async () => {
    const { sendReport, reportedKey } = await import('../src/calls/keep-safety');
    expect(await sendReport(make([{ ok: false, kind: 'refused', message: 'Choose who you are reporting.' }]).session, '/x', null, body)).toEqual({ ok: false, message: 'Choose who you are reporting.' });
    expect(reportedKey()).toBe('now.reported');
  });
  it('a block that can’t go at once joins what waits to be sent', async () => {
    const { sendBlock } = await import('../src/calls/keep-safety');
    const s = make([OFF]);
    expect(await sendBlock(s.session, '/x', 'usr_1')).toEqual({ ok: true });
    expect(s.queued).toEqual([['block.added', { userId: 'usr_1' }]]);
  });
});
