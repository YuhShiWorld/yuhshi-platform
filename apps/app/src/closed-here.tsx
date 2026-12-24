/**
 * What staff switched off where this person is (registers/switches.v1.json), said at the top of its screens before they
 * try. YuhShi's server decides every time; this only tells them early, and says nothing when it isn't sure.
 */
import { useEffect, useState } from 'react';
import { featureOfScreen } from '@yuhshi/registers/switches';
import { Banner } from '@yuhshi/ui';
import type { Api } from './api';
import { Padded } from './components/Chrome';
import { useApp } from './context';

const KEEP = 10 * 60_000;
/** One answer for a signed-in person and their country, shared by every screen. */
let kept: { me: string; api: Api; country: string | null; at: number; ids: Promise<string[] | null> } | null = null;

export function useClosed(feature: string | null): boolean {
  const { session, country } = useApp();
  const [closed, setClosed] = useState(false);
  const me = session.getSnapshot().me?.userId ?? null;
  useEffect(() => {
    setClosed(false);
    if (!feature || !me) return;
    if (kept?.api !== session.api || kept.me !== me || kept.country !== country || Date.now() - kept.at > KEEP) {
      const k = { me, api: session.api, country, at: Date.now(), ids: session.api.get<{ closed?: string[] }>('/v1/closed').then((r) => (r.ok ? (r.data.closed ?? []) : null)) };
      kept = k;
      // No answer: asked again on the next screen.
      void k.ids.then((ids) => ids === null && kept === k && (kept = null));
    }
    let on = true;
    void kept.ids.then((ids) => on && setClosed(ids?.includes(feature) ?? false));
    return () => {
      on = false;
    };
  }, [session, country, feature, me]);
  return closed;
}

/** Two screens keep an older name for the checks. */
const NAMED: Record<string, string> = { market: 'discover.market' };

/** For `Page`: the line above everything else when the screen's service isn't open here. */
export function ClosedHere({ testID }: { testID: string }) {
  const { w } = useApp();
  const closed = useClosed(featureOfScreen(NAMED[testID] ?? testID.replace(/^screen-/, ''))?.id ?? null);
  return closed ? (
    <Padded>
      <Banner tone="info" icon="lock" message={w.t('closed.here')} testID="closed-here" />
    </Padded>
  ) : null;
}
