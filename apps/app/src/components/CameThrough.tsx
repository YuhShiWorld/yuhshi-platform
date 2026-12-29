/**
 * Whose link someone came through, where they see what they pay (Plans, YuhBusiness): that a part of what they pay goes
 * to a partner, that their price is the same, and End this. Nothing at all for everyone else.
 */
import { online } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { partnersProblem, type Through } from '../partners';
import { isolate } from '../text-breaks';

export function CameThrough({ org }: { org?: string }) {
  const { w, session, snap } = useApp();
  const [x, setX] = useState<Through | null>(null);
  const [ended, setEnded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const path = `/v1/partners/through${org ? `?org=${org}` : ''}`;
  const load = useCallback(async () => {
    const r = await session.api.get<{ through: Through | null }>(path);
    if (r.ok) setX(r.data.through);
  }, [path, session]);
  useEffect(() => void load(), [load]);
  if (ended) return <Banner tone="success" icon="check" message={w.t('partners.through.ended')} testID="through-ended" />;
  if (!x) return null;
  const end = async () => {
    setBusy(true);
    const r = await session.api.del(path);
    setBusy(false);
    setProblem(partnersProblem(w, r));
    if (r.ok) setEnded(true);
  };
  const vars = { name: isolate(x.name), percent: w.number(x.percent / 100, { style: 'percent' }), day: x.until ? w.date(x.until) : '' };
  return (
    <Card testID="came-through">
      <View style={{ gap: space.sm }}>
        <Text variant="body.primary">{w.t(!x.paid ? 'partners.through.before' : x.until ? 'partners.through.year' : 'partners.through.always', vars)}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('partners.through.fair')}</Text>
        {problem ? <Banner tone="info" icon="offline" message={problem} testID="through-problem" /> : null}
        <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('partners.through.end')} loading={busy} needs={[online(w, snap.connection === 'offline')]} onPress={() => void end()} testID="through-end" /></View>
      </View>
    </Card>
  );
}
