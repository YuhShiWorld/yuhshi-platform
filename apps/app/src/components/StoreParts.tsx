/**
 * The parts every YuhStore screen shares (approved preview, 2026-12-08): an app's icon, its row, and the one way to choose
 * what an app can use: each thing its own switch, off at the start, with what it can never use said beside it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, Switch, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { yuhstoreRules } from '@yuhshi/contracts';
import type { AppUse } from '@yuhshi/registers/store';
import { borderWidth, iconSize, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Icon, Text, useSpacing, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { useSay } from '../market';
import { appName, appPriceWords, kindWords, starSpoken, starWords, storeProblem, useWords, type StoreCard, type StoreInstall } from '../store';
import { AppSheet } from './AppSheet';
import { MarketTag } from './ListingCard';
import { PictureImage } from './Still';
import { needChoice } from '../needs';

/** The app's own icon, or its first letters on its category's colour until it has one. Decorative: the name is beside it. */
export function AppIcon({ app, size = parts.store.icon, path }: { app: { id: string; name: string; category: string; icon?: unknown }; size?: number; path?: string }) {
  const { colors } = useTheme();
  const from = path ?? (typeof app.icon === 'string' ? `/v1/store/apps/${app.id}/pictures/${app.icon}?w=${size > parts.store.icon ? 320 : 160}` : null);
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: (parts.store.iconRadius * size) / parts.store.icon, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: parts.store.colors[app.category as keyof typeof parts.store.colors] ?? parts.store.colors.tools }}>
      <Text variant="heading.card" color={colors.brand.onFill} maxFontSizeMultiplier={1.2}>{Array.from(app.name.trim())[0]?.toUpperCase() ?? ''}</Text>
      {from ? <PictureImage path={from} /> : null}
    </View>
  );
}

/** One app in a list: icon, name, its line, stars or New, kind, Works on Lite, and its price. */
export function AppRow({ app, onPress, pick = false }: { app: StoreCard; onPress: () => void; pick?: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { compact } = useSpacing();
  const price = appPriceWords(w, useSay(), app);
  const facts = [starWords(w, app), kindWords(w, app.kind), ...(app.lite ? [w.t('store.onLite')] : [])];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[app.name, app.line, starSpoken(w, app), kindWords(w, app.kind), app.lite ? w.t('store.onLite') : null, app.has ? w.t('store.have') : price].filter(Boolean).join('. ')}
      onPress={onPress}
      testID={`store-app-${pick ? 'pick-' : ''}${app.id}`}
      {...({ dataSet: { part: 'store-row' } } as object)}
      style={({ pressed }) => ({ flexGrow: 1, flexBasis: parts.store.cardMin, maxWidth: '100%', flexDirection: 'row', alignItems: 'flex-start', gap: space.md, padding: compact ? space.sm : space.md, borderRadius: parts.card.radius, borderWidth: parts.card.border, borderColor: colors.border.subtle, backgroundColor: pressed ? colors.background.secondary : colors.background.card })}
    >
      {compact ? null : <AppIcon app={app} />}
      <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
        <Text variant="label.control" style={{ fontWeight: '700' }} {...({ dir: 'auto' } as object)}>{appName(app)}</Text>
        <Text variant="body.secondary" tone="secondary" {...({ dir: 'auto' } as object)}>{app.line}</Text>
        <Text variant="meta.footnote" tone="secondary">{facts.join(' · ')}</Text>
        <View style={{ flexDirection: 'row', paddingTop: space.xxs }}><MarketTag label={app.has ? w.t('store.have') : price} free={!app.has && app.price === null} /></View>
      </View>
    </Pressable>
  );
}

/** One thing an app may use, with its own switch. */
export function UseSwitch({ use, on, onChange }: { use: AppUse; on: boolean; onChange: (on: boolean) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: parts.row.minHeight, paddingVertical: space.xs, borderBottomWidth: borderWidth.hairline, borderBottomColor: colors.border.subtle }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="body.primary">{useWords(w, use)}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t(`store.useHint.${use}` as WordKey)}</Text>
      </View>
      <Switch value={on} onValueChange={onChange} accessibilityRole="switch" accessibilityLabel={useWords(w, use)} accessibilityHint={w.t(`store.useHint.${use}` as WordKey)} trackColor={{ false: colors.border.control, true: colors.brand.fill }} thumbColor={colors.background.card} testID={`store-use-${use}`} />
    </View>
  );
}

/** What no app can ever use, in four plain lines. */
export function NeverUses() {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs }} testID="store-never">
      {(['talk', 'people', 'money', 'rank'] as const).map((k) => (
        <View key={k} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <View style={{ paddingTop: 2 }}><Icon name="close" size={iconSize.sm} color={colors.state.error.text} /></View>
          <Text variant="body.secondary" style={{ flex: 1 }}>{w.t(`store.never.${k}` as WordKey)}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * The permission sheet. `first`: right after getting the app, everything off and "Not now" beside "Allow chosen"; later,
 * from Connected apps, the switches show what is on now.
 */
export function UsesSheet({ app, first = false, onClose, onDone }: { app: { id: string; name: string; uses: AppUse[]; install: StoreInstall | null } | null; first?: boolean; onClose: () => void; onDone: (install: StoreInstall) => void }) {
  const { w, session } = useApp();
  const [on, setOn] = useState<AppUse[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<'allow' | 'later' | null>(null);
  const id = app?.id;
  useEffect(() => {
    setOn(app?.install?.allowed ?? []);
    setProblem(null);
    // Only when another app is asked about: an answer from the server never moves a switch under the finger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const send = async (what: 'allow' | 'later') => {
    if (!app) return;
    setBusy(what);
    const r = await session.api.post<{ install: StoreInstall }>(`/v1/store/apps/${app.id}/allow`, { allow: what === 'later' ? (app.install?.allowed ?? []) : on });
    setBusy(null);
    if (!r.ok) return setProblem(storeProblem(w, r));
    onDone(r.data.install);
  };
  let foot: ReactNode = <Button fullWidth label={w.t('store.save')} loading={busy === 'allow'} onPress={() => void send('allow')} testID="store-uses-save" />;
  if (first)
    foot = (
      <View style={{ gap: space.sm }}>
        <Button fullWidth label={w.t('store.allowChosen')} needs={[needChoice(w, on.length)]} loading={busy === 'allow'} onPress={() => void send('allow')} testID="store-uses-allow" />
        <Button fullWidth variant="secondary" label={w.t('store.later')} loading={busy === 'later'} onPress={() => void send('later')} testID="store-uses-later" />
      </View>
    );
  return (
    <AppSheet open={app !== null} title={app ? w.t(first ? 'store.askTitle' : 'store.manageTitle', { name: appName(app) }) : ''} onClose={onClose} footer={foot} testID="store-uses">
      {app ? (
        <View style={{ gap: space.sm }}>
          <Text variant="body.secondary" tone="secondary">{w.t('store.askHint')}</Text>
          <View>{app.uses.map((u) => <UseSwitch key={u} use={u} on={on.includes(u)} onChange={(yes) => setOn((x) => (yes ? [...x, u] : x.filter((y) => y !== u)))} />)}</View>
          <Text variant="body.secondary" testID="store-uses-never">{w.t('store.neverShort')}</Text>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="store-uses-problem" /> : null}
        </View>
      ) : null}
    </AppSheet>
  );
}
export const accessDays = yuhstoreRules.unusedAccessDays;
