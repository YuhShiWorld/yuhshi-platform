/**
 * A weak connection in a two-person call (registers/calls.v1.json weakConnection): read from the call's own connection
 * numbers on the phone, every checkEveryMs. Weak when what the other phone loses, the round trip or what can be sent
 * stays past the register's lines for weakChecks readings in a row. Nothing about it is kept.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { calls as CALLS } from '@yuhshi/registers/calls';

const W = CALLS.weakConnection;

export type Sample = { loss: number | null; roundTripMs: number | null; sendKbps: number | null };

/** One reading past any of the register's lines. Unknown numbers never count as weak. */
export function isWeak(s: Sample): boolean {
  return (s.loss !== null && s.loss > W.weakWhen.lossOver) || (s.roundTripMs !== null && s.roundTripMs > W.weakWhen.roundTripOverMs) || (s.sendKbps !== null && s.sendKbps < W.weakWhen.sendKbpsUnder);
}

type Totals = { lost: number; got: number };

/** The numbers since the last reading: loss both ways (the worse of the two), the round trip and what can be sent. */
export async function readSample(pc: RTCPeerConnection, last: Totals): Promise<{ sample: Sample; totals: Totals }> {
  const stats = await pc.getStats();
  let roundTripMs: number | null = null;
  let sendKbps: number | null = null;
  let farLoss: number | null = null;
  const totals: Totals = { lost: 0, got: 0 };
  stats.forEach((r: Record<string, unknown>) => {
    if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') {
      if (typeof r.currentRoundTripTime === 'number') roundTripMs = r.currentRoundTripTime * 1000;
      if (typeof r.availableOutgoingBitrate === 'number') sendKbps = r.availableOutgoingBitrate / 1000;
    } else if (r.type === 'remote-inbound-rtp' && typeof r.fractionLost === 'number') {
      farLoss = Math.max(farLoss ?? 0, r.fractionLost);
    } else if (r.type === 'inbound-rtp') {
      totals.lost += typeof r.packetsLost === 'number' ? Math.max(0, r.packetsLost) : 0;
      totals.got += typeof r.packetsReceived === 'number' ? r.packetsReceived : 0;
    }
  });
  const lost = totals.lost - last.lost;
  const all = lost + (totals.got - last.got);
  const nearLoss = all > 0 ? lost / all : null;
  const loss = nearLoss === null ? farLoss : farLoss === null ? nearLoss : Math.max(nearLoss, farLoss);
  return { sample: { loss, roundTripMs, sendKbps }, totals };
}

/**
 * Calls onWeak once the connection has read weak weakChecks times in a row, while `watch` is on. Off while the call is
 * already going to sound only, so it never repeats itself; on again after Video again, counting from zero.
 */
export function useWeakConnection(pc: RefObject<RTCPeerConnection | null>, watch: boolean, onWeak: () => void): void {
  const latest = useRef(onWeak);
  latest.current = onWeak;
  useEffect(() => {
    if (!watch) return;
    let run = 0;
    let last: Totals = { lost: 0, got: 0 };
    let live = true;
    const t = setInterval(() => {
      const p = pc.current;
      if (!p || typeof p.getStats !== 'function') return;
      void readSample(p, last).then(
        ({ sample, totals }) => {
          if (!live) return;
          last = totals;
          run = isWeak(sample) ? run + 1 : 0;
          if (run >= W.weakChecks) {
            run = 0;
            latest.current();
          }
        },
        () => undefined,
      );
    }, W.checkEveryMs);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [pc, watch]);
}
