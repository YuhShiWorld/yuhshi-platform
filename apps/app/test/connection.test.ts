/** A weak connection in two-person calls (registers/calls.v1.json weakConnection; open build list B6, 2026-12-17). */
import { describe, expect, it } from 'vitest';
import { calls as CALLS } from '@yuhshi/registers/calls';
import { isWeak, readSample } from '../src/calls/connection';

const W = CALLS.weakConnection;

function fakePc(reports: Record<string, unknown>[]) {
  return { getStats: async () => new Map(reports.map((r, i) => [String(i), r])) } as unknown as RTCPeerConnection;
}

describe('weak connection', () => {
  it('is weak past any of the register lines, and unknown numbers never count', () => {
    expect(isWeak({ loss: null, roundTripMs: null, sendKbps: null })).toBe(false);
    expect(isWeak({ loss: W.weakWhen.lossOver + 0.01, roundTripMs: 100, sendKbps: 2000 })).toBe(true);
    expect(isWeak({ loss: 0, roundTripMs: W.weakWhen.roundTripOverMs + 1, sendKbps: 2000 })).toBe(true);
    expect(isWeak({ loss: 0, roundTripMs: 100, sendKbps: W.weakWhen.sendKbpsUnder - 1 })).toBe(true);
    expect(isWeak({ loss: 0.01, roundTripMs: 120, sendKbps: 1500 })).toBe(false);
  });

  it('reads loss since the last reading, both ways, with the round trip and what can be sent', async () => {
    const pc = fakePc([
      { type: 'candidate-pair', nominated: true, state: 'succeeded', currentRoundTripTime: 0.25, availableOutgoingBitrate: 800_000 },
      { type: 'candidate-pair', nominated: false, state: 'waiting', currentRoundTripTime: 3 },
      { type: 'inbound-rtp', packetsLost: 30, packetsReceived: 970 },
      { type: 'remote-inbound-rtp', fractionLost: 0.02 },
    ]);
    const first = await readSample(pc, { lost: 0, got: 0 });
    expect(first.sample).toEqual({ loss: 0.03, roundTripMs: 250, sendKbps: 800 });
    const again = await readSample(pc, { lost: 20, got: 870 });
    expect(again.sample.loss).toBeCloseTo(10 / 110, 5);
    expect(again.totals).toEqual({ lost: 30, got: 970 });
  });
});
