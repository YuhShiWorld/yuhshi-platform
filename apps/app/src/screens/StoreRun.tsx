/**
 * A mini app running inside YuhShi. YuhShi's own bar stays above it with its name and what it can use, so it can never
 * pass itself off as YuhShi. How it runs is in mini-app.ts, shared with the sheet over a G-YuhGo. A developer trying
 * their own file gets sample details and nothing is kept.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { borderWidth, space } from '@yuhshi/tokens';
import { Button, Text, useSpacing, useTheme } from '@yuhshi/ui';
import { MiniAppView } from '../components/MiniAppView';
import { UsesSheet } from '../components/StoreParts';
import { twoCopies } from '@yuhshi/registers/together';
import { useApp } from '../context';
import { useMiniApp, type MiniRun } from '../mini-app';
import { appName, runningApp } from '../store';
import type { Navigate } from './Shell';

/** Two people in one app, side by side or one above the other: what a call does, tried without one. */
function TwoPeople({ run, onClose }: { run: MiniRun; onClose: () => void }) {
  const { w } = useApp();
  const { edge } = useSpacing();
  const [pair] = useState(twoCopies);
  const one = useMiniApp(run, pair[0]);
  const other = useMiniApp(run, pair[1]);
  return (
    <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap' }} testID="store-run-two">
      {[one, other].map((mini, i) => (
        <View key={i} style={{ flexGrow: 1, flexBasis: 320, minHeight: 240 }}>
          <Text variant="meta.footnote" tone="secondary" style={{ paddingHorizontal: edge, paddingVertical: space.xs }}>{w.t('store.together.person', { n: i + 1 })}</Text>
          <MiniAppView mini={mini} onClose={onClose} />
        </View>
      ))}
    </View>
  );
}

export function StoreRun({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge, compact } = useSpacing();
  const [run] = useState(runningApp);
  const [asking, setAsking] = useState(false);
  const [two, setTwo] = useState(false);
  const mini = useMiniApp(two ? null : run);
  const { app } = mini;
  const trying = run?.trying === true;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background.canvas }} testID="screen-discover.store-run">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingVertical: compact ? space.xs : space.sm, borderBottomWidth: borderWidth.hairline, borderBottomColor: colors.border.subtle, backgroundColor: colors.background.card }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140 }}>
          <Text variant="label.control" style={{ fontWeight: '700' }} testID="store-run-name">{run ? appName(run) : ''}</Text>
          {compact && !trying ? null : <Text variant="meta.footnote" tone="secondary">{trying ? w.t('store.runTry') : w.t('store.kind.mini-app')}</Text>}
        </View>
        {app?.install && app.uses.length ? <Button size="sm" variant="secondary" icon="safety" label={w.t('store.whatUses')} onPress={() => setAsking(true)} testID="store-run-uses" /> : null}
        {trying && run?.two ? <Button size="sm" variant="secondary" icon="friends" label={w.t(two ? 'store.together.tryOne' : 'store.together.tryTwo')} onPress={() => setTwo(!two)} testID="store-run-two-people" /> : null}
      </View>
      {two && run ? <TwoPeople run={run} onClose={nav.back} /> : <MiniAppView mini={mini} onClose={nav.back} />}
      <UsesSheet app={asking ? app : null} onClose={() => setAsking(false)} onDone={(install) => { setAsking(false); if (app) mini.setApp({ ...app, install }); }} />
    </View>
  );
}
