/** Your shop's words and whether it is on yuhshi.com. A person reads the words before anyone sees them; the shop itself is always there. */
import { online } from '../needs';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { shops as R, type ShopDraft } from '@yuhshi/registers/shops';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, EmptyState, Skeleton, Text, TextField } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { Padded, Page } from '../components/Chrome';
import { LinkWords } from '../components/MarketLink';
import { useApp } from '../context';
import { openShop, type MyShop } from '../shop';
import type { Navigate } from './Shell';

const EMPTY: ShopDraft = { name: '', line: '', about: '' };
const ICON = { waiting: 'pending', listed: 'check', declined: 'failed' } as const;
const TONE = { waiting: 'info', listed: 'success', declined: 'warning' } as const;

export function ShopEdit({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [d, setD] = useState<MyShop | null>(null);
  const [f, setF] = useState<ShopDraft>(EMPTY);
  const [problem, setProblem] = useState<{ field?: string | undefined; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const words = useCallback((r: { kind?: string; message?: string | null }) => (r.kind === 'offline' ? w.t('shop.offline') : (r.message ?? w.t('common.somethingWrong'))), [w]);
  const load = useCallback(async () => {
    const r = await session.api.get<MyShop>('/v1/shops/mine');
    if (!r.ok) return setProblem({ message: words(r) });
    setProblem(null);
    setD(r.data);
    setF(r.data.shop?.words ?? EMPTY);
  }, [session, words]);
  useEffect(() => void load(), [load]);
  if (!d)
    return (
      <Page testID="screen-discover.shop-edit">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem.message} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="shop-edit-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  if (!d.ageChecked)
    return (
      <Page testID="screen-discover.shop-edit">
        <EmptyState kind="first-use" icon="safety" title={w.t('market.sellAge')} body={w.t('market.sellAgeBody')} action={{ label: w.t('market.checkAge'), onPress: () => nav.open('settings.age-check') }} testID="shop-age" />
      </Page>
    );
  const s = d.shop;
  const me = snap.me?.userId;
  const err = (k: keyof ShopDraft) => (problem?.field === k ? { error: problem.message } : {});
  const set = (x: Partial<ShopDraft>) => setF({ ...f, ...x });
  const changed = !s || (['name', 'line', 'about'] as const).some((k) => f[k].trim() !== s.words[k]);
  const send = async () => {
    setBusy(true);
    const r = await session.api.put<MyShop>('/v1/shops/mine', f);
    setBusy(false);
    if (!r.ok) return setProblem({ field: r.field, message: words(r) });
    setProblem(null);
    setD(r.data);
    setF(r.data.shop!.words);
  };
  const site = async (on: boolean) => {
    const before = d;
    setD({ ...d, shop: { ...s!, onSite: on } });
    const r = await session.api.put<MyShop>('/v1/shops/mine/on-site', { on });
    if (r.ok) return setD(r.data);
    setD(before);
    setProblem({ message: words(r) });
  };
  return (
    <Page testID="screen-discover.shop-edit">
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.sm }}>
          <Text variant="body.primary" tone="secondary">{w.t('shop.editIntro')}</Text>
          <View accessibilityLiveRegion="polite" style={{ gap: space.sm }}>
            {s ? <Banner tone={TONE[s.state]} icon={ICON[s.state]} message={s.state === 'declined' ? `${w.t(`shop.reason.${s.reason ?? 'unclear'}` as WordKey)} ${w.t(s.shown ? 'shop.declinedKept' : 'shop.declined')}` : w.t(s.state === 'waiting' && s.shown ? 'shop.waitingKept' : `shop.${s.state}` as WordKey)} testID="shop-state" /> : null}
            {problem && !problem.field ? <Banner tone="warning" icon="failed" message={problem.message} testID="shop-edit-note" /> : null}
          </View>
          <TextField label={w.t('shop.name')} hint={w.t('shop.nameHint')} value={f.name} onChangeText={(name) => set({ name })} maxLength={R.words.nameMax} counter {...err('name')} testID="shop-edit-name" />
          <TextField label={w.t('shop.lineLabel')} hint={w.t('shop.lineHint')} value={f.line} onChangeText={(line) => set({ line })} maxLength={R.words.lineMax} counter {...err('line')} testID="shop-edit-line" />
          <TextField label={w.t('shop.aboutLabel')} hint={w.t('shop.aboutHint')} value={f.about} onChangeText={(about) => set({ about })} multiline maxLength={R.words.aboutMax} counter {...err('about')} testID="shop-edit-about" />
          <View style={{ gap: space.sm }}>
            <Button fullWidth label={w.t('shop.send')} loading={busy} needs={[online(w, snap.connection === 'offline'), !f.name.trim() && w.t('need.name'), (!!f.name.trim() && !changed) && w.t('need.change')]} onPress={() => void send()} testID="shop-send" />
            {me ? <Button fullWidth variant="secondary" icon="market" label={w.t('shop.seeYours')} onPress={() => openShop(nav, me)} testID="shop-see-mine" /> : null}
          </View>
          {s?.shown ? (
            <Card testID="shop-site">
              <View style={{ gap: space.sm }}>
                <Check flush label={w.t('learn.public')} hint={w.t('shop.siteHint')} checked={s.onSite} onChange={(on) => void site(on)} testID="shop-site-check" />
                {/* Breaks only after a slash (rule 13). */}
                {s.link ? <Text variant="meta.footnote" tone="secondary" selectable testID="shop-site-link"><LinkWords link={s.link} /></Text> : null}
              </View>
            </Card>
          ) : null}
        </View>
      </Padded>
    </Page>
  );
}
