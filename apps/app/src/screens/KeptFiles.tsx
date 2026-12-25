/**
 * YuhWallet, Your storage (registers/kept-files.v1.json): how much of someone's big files YuhShi keeps, what takes
 * the most, and more of it with YuhAddon Storage. Nothing is ever deleted because it is full, and nothing pushes anyone
 * to buy: making room comes first. Only its owner sees it.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { planNames } from '@yuhshi/contracts';
import type { WordKey, Words } from '@yuhshi/i18n';
import { formatMoney } from '@yuhshi/registers';
import { keptFiles as K, type KeptKind } from '@yuhshi/registers/kept-files';
import { GIGABYTES } from '@yuhshi/registers/plan-points';
import { borderWidth, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Row, Skeleton, Text, useTheme } from '@yuhshi/ui';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { buy } from '../pay';
import { asPrice } from '../price-words';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';

type Size = { id: string; gb: number; amountMinor: number; until: string | null; renews: boolean };
export type KeptData = { mine: Record<KeptKind, number>; used: number; planGb: number; addedGb: number; limit: number; shared: boolean; largest: Array<{ kind: KeptKind; id: string; title: string | null; bytes: number }>; currency: string; open: boolean; sizes: Size[] };
const KINDS: ReadonlyArray<{ id: KeptKind; icon: 'video' | 'download' | 'live'; screen: string }> = [
  { id: 'videos', icon: 'video', screen: 'discover.mine' },
  { id: 'market', icon: 'download', screen: 'discover.market-selling' },
  { id: 'recordings', icon: 'live', screen: 'profile.replays' },
];

/** "3.2 GB", or "640 MB" where that says more, in the reader's own digits. */
export const spaceWords = (w: Pick<Words, 'number'>, bytes: number): string => {
  const gb = bytes / K.gigabyte;
  if (gb >= 1 || bytes === 0) return w.number(gb, { ...GIGABYTES, maximumFractionDigits: gb >= 100 ? 0 : 1 });
  return w.number(Math.max(1, Math.round(bytes / 1_000_000)), { style: 'unit', unit: 'megabyte', unitDisplay: 'short' });
};

export function KeptFiles({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const [data, setData] = useState<KeptData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<KeptData>('/v1/me/storage');
    if (r.ok) setData(r.data);
    setProblem(r.ok ? null : r.kind === 'offline' ? w.t('kept.offline') : (r.message ?? w.t('common.somethingWrong')));
  }, [session, w]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!data)
    return (
      <Page testID="screen-profile.kept">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="kept-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const share = data.limit ? data.used / data.limit : 1;
  const says = w.t('kept.of', { used: spaceWords(w, data.used), all: spaceWords(w, data.limit) });
  return (
    <Page testID="screen-profile.kept">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Card testID="kept-now">
            <View style={{ gap: space.sm }}>
              <Text variant="heading.section" testID="kept-used">{says}</Text>
              <View accessibilityRole="progressbar" accessibilityLabel={says} accessibilityValue={{ min: 0, max: 100, now: Math.min(100, Math.round(share * 100)) }} style={{ height: space.sm, borderRadius: radius.full, backgroundColor: colors.background.secondary, borderWidth: borderWidth.hairline, borderColor: colors.border.control, overflow: 'hidden' }}>
                <View style={{ width: `${Math.min(100, Math.max(share * 100, data.used ? 2 : 0))}%`, height: '100%', backgroundColor: share >= K.nearShare ? colors.state.warning.fill : colors.brand.fill }} />
              </View>
              <Text variant="body.secondary" tone="secondary">{[w.t('kept.plan', { size: w.number(data.planGb, GIGABYTES) }), ...(data.addedGb ? [w.t('kept.added', { size: w.number(data.addedGb, GIGABYTES) })] : []), ...(data.shared ? [w.t('kept.shared')] : [])].join(' ')}</Text>
            </View>
          </Card>
          {share >= 1 ? <Banner tone="warning" icon="storage" message={w.t('kept.full')} testID="kept-full" /> : share >= K.nearShare ? <Banner tone="info" icon="storage" message={w.t('kept.near')} testID="kept-near" /> : null}
        </View>
      </Padded>
      <Section title={w.t('kept.what')} hint={w.t('kept.whatHint')}>
        {KINDS.map((k) => <Row key={k.id} icon={k.icon} title={w.t(`kept.kind.${k.id}` as WordKey)} detail={spaceWords(w, data.mine[k.id])} onPress={() => nav.open(k.screen)} testID={`kept-${k.id}`} />)}
      </Section>
      {data.largest.length ? (
        <Section title={w.t('kept.largest')} hint={w.t('kept.largestHint')}>
          {data.largest.map((x, i) => <Row key={`${x.kind}:${x.id}:${i}`} icon={KINDS.find((k) => k.id === x.kind)!.icon} title={x.title ? isolate(x.title) : w.t('kept.untitled')} detail={spaceWords(w, x.bytes)} onPress={() => nav.open(KINDS.find((k) => k.id === x.kind)!.screen)} testID={`kept-large-${i}`} />)}
        </Section>
      ) : null}
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.lg, paddingBottom: space.lg }}>
          <Text variant="heading.card" accessibilityRole="header">{planNames.addon.storage}</Text>
          <Text variant="body.secondary" tone="secondary">{w.t(data.open ? 'kept.more' : 'kept.closed')}</Text>
          {data.sizes.map((s) => {
            const size = w.number(s.gb, GIGABYTES);
            return (
              <Card key={s.id} testID={`kept-size-${s.gb}`}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                  <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, gap: space.xxs }}>
                    <Text variant="body.primary" style={{ fontWeight: '700' }}>{size}</Text>
                    <Text variant="body.secondary" tone="secondary">{s.until ? w.t(s.renews ? 'kept.renews' : 'kept.until', { date: w.date(s.until) }) : w.t('plans.aMonth', { price: asPrice(formatMoney(s.amountMinor, data.currency, w.lang as never)) })}</Text>
                  </View>
                  {data.open ? <Button size="sm" variant="secondary" label={w.t(s.until ? 'plans.addMonth' : 'kept.add')} accessibilityLabel={`${w.t(s.until ? 'plans.addMonth' : 'kept.add')}: ${size}`} onPress={() => void buy({ kind: 'storage', id: s.id }).then(() => load())} testID={`kept-buy-${s.gb}`} /> : null}
                </View>
              </Card>
            );
          })}
          <Text variant="meta.footnote" tone="secondary">{w.t('kept.note')}</Text>
        </View>
      </Padded>
    </Page>
  );
}
