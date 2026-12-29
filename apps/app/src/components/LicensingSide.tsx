/** The maker's side of licences on one item (registers/market.v1.json licensing). */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Check, Row, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { askState, openRequest, otherName, type LicenceAsk } from '../licences';
import { problemWords } from '../market';
import type { Navigate } from '../screens/Shell';

type Side = { may: boolean; takes: boolean; only: { until: string | null } | null };
/** On the maker's own item: whether people can ask for a licence of their own, who asks now, and whether someone is the only one. */
export function LicensingSide({ id, nav }: { id: string; nav: Navigate }) {
  const { w, session } = useApp();
  const [side, setSide] = useState<Side | null>(null);
  const [asks, setAsks] = useState<LicenceAsk[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const path = `/v1/market/listings/${id}/licensing`;
  useEffect(() => {
    let live = true;
    void session.api.get<Side>(path).then((r) => live && r.ok && setSide(r.data));
    void session.api.get<{ asks: LicenceAsk[] }>(`/v1/market/licence-asks?as=maker&item=${id}`).then((r) => live && r.ok && setAsks(r.data.asks));
    return () => void (live = false);
  }, [path, id, session]);
  if (!side?.may) return null;
  const turn = async (takes: boolean) => {
    const before = side;
    setNote(null);
    setSide({ ...side, takes });
    const r = await session.api.post<Side>(path, { takes });
    if (r.ok) return setSide(r.data);
    setSide(before);
    setNote(problemWords(w, r));
  };
  return (
    <View style={{ gap: space.sm }} testID="licence-side">
      <Text variant="heading.card" accessibilityRole="header">{w.t('market.lic.side')}</Text>
      {side.only ? <Banner tone="info" icon="lock" message={side.only.until ? w.t('market.lic.onlyNow', { day: w.date(side.only.until, { day: 'numeric', month: 'long', year: 'numeric' }) }) : w.t('market.lic.onlyGood')} testID="licence-only-now" /> : null}
      <Check flush label={w.t('market.lic.takes')} hint={w.t('market.lic.takesHint')} checked={side.takes} onChange={(on) => void turn(on)} testID="licence-takes" />
      {asks.map((a) => <Row key={a.id} flush icon={a.state === 'asked' ? 'pending' : a.state === 'paid' ? 'check' : 'market'} title={w.t('market.lic.theyAsk', { name: otherName(w, a) })} detail={askState(w, a)} onPress={() => openRequest(nav, a.id)} testID={`licence-side-${a.id}`} />)}
      {note ? <Banner tone="warning" icon="failed" message={note} testID="licence-side-note" /> : null}
    </View>
  );
}
