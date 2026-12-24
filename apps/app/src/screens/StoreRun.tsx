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
import { useApp } from '../context';
import { useMiniApp } from '../mini-app';
import { appName, runningApp } from '../store';
import type { Navigate } from './Shell';

export function StoreRun({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge, compact } = useSpacing();
  const [run] = useState(runningApp);
  const [asking, setAsking] = useState(false);
  const mini = useMiniApp(run);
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
      </View>
      <MiniAppView mini={mini} onClose={nav.back} />
      <UsesSheet app={asking ? app : null} onClose={() => setAsking(false)} onDone={(install) => { setAsking(false); if (app) mini.setApp({ ...app, install }); }} />
    </View>
  );
}
