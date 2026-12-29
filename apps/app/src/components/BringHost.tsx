/** Bring it to people: the one button on what someone made, and what listens for it. The sheet is a part (BringSheet.tsx). */
import { Suspense, useEffect, useState } from 'react';
import { Button } from '@yuhshi/ui';
import { bringToPeople, onBring, type BringAsk } from '../bring';
import { useApp } from '../context';
import { part } from '../part';
import type { Navigate } from '../screens/Shell';

const BringSheet = part('BringSheet.BringSheet', () => import('./BringSheet').then((m) => m.BringSheet), { over: true });

/** The button itself, the same on everything someone made. */
export function BringButton({ kind, id, title, onBefore }: BringAsk & { /** Closes the sheet it stands in first. */ onBefore?: () => void }) {
  const { w } = useApp();
  return <Button size="sm" variant="secondary" icon="yuh-ads" label={w.t('bring.button')} onPress={() => { onBefore?.(); bringToPeople({ kind, id, title }); }} testID="bring" />;
}

export function BringHost({ nav }: { nav: Navigate }) {
  const [ask, setAsk] = useState<BringAsk | null>(null);
  useEffect(() => onBring(setAsk), []);
  return ask ? <Suspense fallback={null}><BringSheet key={`${ask.kind}:${ask.id}`} ask={ask} nav={nav} onClose={() => setAsk(null)} /></Suspense> : null;
}
