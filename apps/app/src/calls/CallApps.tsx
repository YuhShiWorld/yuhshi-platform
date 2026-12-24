/**
 * Mini apps in a G-YuhGo (from M's list, 2026-12-23; registers/store.v1.json): one sheet with the person's own mini
 * apps that are ready to open, A to Z (rule 42). Opening one puts the call in the small player (rule 63) and runs the
 * app in YuhStore's sealed frame (`runApp`), so the call goes on and the app sees only what the person switched on
 * for it, never who is in the call. With none yet, Find mini apps opens YuhStore on its Calls kind.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Button, MenuGroup, Row, Skeleton, Text } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { AppIcon } from '../components/StoreParts';
import { useApp } from '../context';
import { appName, storeProblem, type YourApp } from '../store';

/** What can be opened now from a call: a mini app that is on, still yours to use, and asks for nothing first. */
export function readyInCall(a: YourApp): boolean {
  return a.kind === 'mini-app' && a.running && !a.offReason && a.install.mayUse && !a.install.ended && a.install.toAsk.length === 0;
}

export function CallApps({ open, onClose, onRun, onFind }: { open: boolean; onClose: () => void; onRun: (a: { id: string; name: string }) => void; onFind: () => void }) {
  const { w, session } = useApp();
  const [apps, setApps] = useState<YourApp[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(0);
  const load = useCallback(async () => {
    const n = ++asked.current;
    setProblem(null);
    const r = await session.api.get<{ items: YourApp[] }>('/v1/store/mine');
    if (n !== asked.current) return;
    if (!r.ok) return setProblem(storeProblem(w, r));
    setApps(r.data.items.filter(readyInCall));
  }, [session, w]);
  // Asked again each time the sheet opens, so an app added a moment ago is there.
  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  return (
    <AppSheet open={open} title={w.t('callApps.title')} onClose={onClose} testID="group-apps-sheet">
      <View style={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary" testID="group-apps-note">{w.t('callApps.note')}</Text>
        {problem ? (
          <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="group-apps-problem" />
        ) : apps === null ? (
          <Skeleton shape="list" />
        ) : apps.length ? (
          <MenuGroup testID="group-apps-list">
            {apps.map((a) => (
              <Row
                key={a.id}
                title={appName(a)}
                detail={a.line}
                leading={<AppIcon app={a} />}
                accessibilityLabel={w.t('callApps.openLabel', { name: a.name })}
                onPress={() => onRun({ id: a.id, name: a.name })}
                testID={`group-app-${a.id}`}
              />
            ))}
          </MenuGroup>
        ) : (
          <Text variant="body.primary" testID="group-apps-none">{w.t('callApps.none')}</Text>
        )}
        {problem ? null : <Button variant="secondary" icon="market" label={w.t('callApps.find')} onPress={onFind} testID="group-apps-find" />}
      </View>
    </AppSheet>
  );
}
