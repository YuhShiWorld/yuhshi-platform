/**
 * Mini apps over a call (YuhStore, owner 2026-12-08: "a Mini apps button inside a G-YuhGo"). The call's own stage opens
 * this sheet: first the person's own mini apps, then the one they choose, running in the same sealed frame as on its own
 * page (mini-app.ts). It never leaves the call: the sheet stops at the standard line, or sits at the side on wide
 * screens, and the pictures above or beside it stay clear. Only this person sees the app, and there is no way for it to
 * see, hear or learn anything about the call (registers/store.v1.json inCalls).
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { motion, parts, space } from '@yuhshi/tokens';
import { Banner, Button, EmptyState, sheetTopLine, Skeleton, Text, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { useMiniApp, type MiniRun } from '../mini-app';
import { appName, storeProblem, type YourApp } from '../store';
import { AppSheet } from './AppSheet';
import { MiniAppView } from './MiniAppView';
import { AppRow, UsesSheet } from './StoreParts';

/** The mini apps this person can open now. Apps on their own site, and any that ended or are switched off, stay out. */
export const forCalls = (items: YourApp[]): YourApp[] => items.filter((a) => a.kind === 'mini-app' && a.running && a.install.mayUse && !a.install.ended);

export function CallAppsSheet({ open, onClose, onFind }: { open: boolean; onClose: () => void; /** Opens YuhStore at its Calls kind, the call in the small player. */ onFind?: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [run, setRun] = useState<MiniRun | null>(null);
  // Closed is closed: the next time starts with the list, and nothing goes on running out of sight.
  useEffect(() => {
    if (!open) setRun(null);
  }, [open]);
  if (!open) return null;
  const place = { side: width >= parts.commentsStage.wideFrom && width > height, sideWidth: parts.commentsStage.sideWidth, topLine: sheetTopLine({ width, height, top: insets.top }) };
  return run ? <Running run={run} place={place} onClose={onClose} /> : <Choosing place={place} onClose={onClose} onFind={onFind} onRun={(a) => setRun({ id: a.id, name: a.name, trying: false })} />;
}
type Place = { side: boolean; sideWidth: number; topLine: number };

function Choosing({ place, onClose, onFind, onRun }: { place: Place; onClose: () => void; onFind: (() => void) | undefined; onRun: (a: YourApp) => void }) {
  const { w, session } = useApp();
  const [items, setItems] = useState<YourApp[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState<YourApp | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<{ items: YourApp[] }>('/v1/store/mine');
    setProblem(r.ok ? null : storeProblem(w, r));
    if (r.ok) setItems(forCalls(r.data.items));
  }, [session, w]);
  useEffect(() => void load(), [load]);
  return (
    <AppSheet open title={w.t('store.call.title')} onClose={onClose} {...place} testID="call-apps">
      {items?.length ? <Text variant="body.secondary" tone="secondary" testID="call-apps-private">{w.t('store.call.private')}</Text> : null}
      {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="call-apps-problem" /> : null}
      {!items && !problem ? <Skeleton shape="list" rows={3} /> : null}
      {/* An app that asks for something new is asked about first, as everywhere: each thing on its own, all off. */}
      {items?.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          {items.map((a) => <AppRow key={a.id} app={a} onPress={() => (a.install.toAsk.length ? setAsking(a) : onRun(a))} />)}
        </View>
      ) : null}
      {items?.length && onFind ? <Button variant="secondary" icon="link" label={w.t('callApps.find')} onPress={onFind} testID="call-apps-find" /> : null}
      {items && !items.length ? <EmptyState kind="first-use" icon="link" title={w.t('store.call.none')} body={w.t('store.call.noneBody')} {...(onFind ? { action: { label: w.t('callApps.find'), onPress: onFind } } : {})} testID="call-apps-none" /> : null}
      <UsesSheet first app={asking} onClose={() => setAsking(null)} onDone={() => { const a = asking!; setAsking(null); onRun(a); }} />
    </AppSheet>
  );
}

function Running({ run, place, onClose }: { run: MiniRun; place: Place; onClose: () => void }) {
  const { w } = useApp();
  const { edge } = useSpacing();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const mini = useMiniApp(run);
  const { app } = mini;
  const [asking, setAsking] = useState(false);
  const box = useRef<ComponentRef<typeof View>>(null);
  // The app fills what the sheet has left under its title, which can be one or two lines: measured once the sheet stands.
  const [room, setRoom] = useState<number | null>(null);
  const uses = Boolean(app?.install && app.uses.length);
  useEffect(() => {
    const t = setTimeout(() => box.current?.measureInWindow((_x, y) => setRoom(Math.max(space.xxxl * 2, Math.floor(height - y - insets.bottom - space.sm)))), motion.maxShift);
    return () => clearTimeout(t);
  }, [width, height, insets.bottom, uses]);
  return (
    <AppSheet open title={appName(run)} titleAside={uses ? <Button size="sm" variant="secondary" icon="safety" label={w.t('store.whatUses')} onPress={() => setAsking(true)} testID="call-app-uses" /> : undefined} onClose={onClose} {...place} testID="call-app">
      <View ref={box} style={{ marginHorizontal: -edge, marginTop: space.sm - space.lg, marginBottom: -space.lg, height: room ?? space.xxxl * 2 }} testID="call-app-room">
        <MiniAppView mini={mini} onClose={onClose} />
      </View>
      <UsesSheet app={asking ? app : null} onClose={() => setAsking(false)} onDone={(install) => { setAsking(false); if (app) mini.setApp({ ...app, install }); }} />
    </AppSheet>
  );
}
