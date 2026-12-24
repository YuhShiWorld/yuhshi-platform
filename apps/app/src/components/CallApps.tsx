/**
 * Mini apps over a call (YuhStore, owner 2026-12-08: "a Mini apps button inside a G-YuhGo"). The call's own stage opens
 * this sheet: first the person's own mini apps, then the one they choose, running in the same sealed frame as on its own
 * page (mini-app.ts). It never leaves the call: the sheet stops at the standard line, or sits at the side on wide
 * screens, and the pictures above or beside it stay clear. Only this person sees the app unless they show it to everyone
 * (registers/store.v1.json together): then each person who joins runs their own copy, and the app knows seats, never
 * names. It never sees or hears the call (inCalls).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { motion, parts, space } from '@yuhshi/tokens';
import { Banner, Button, EmptyState, sheetTopLine, Row, Skeleton, Text, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { useMiniApp, type MiniRun } from '../mini-app';
import { isolate } from '../market';
import type { AppTogether } from '../together';
import { ReportSheet } from '../screens/StoreApp';
import { appName, storeProblem, type YourApp } from '../store';
import { AppSheet } from './AppSheet';
import { MiniAppView } from './MiniAppView';
import { AppRow, UsesSheet } from './StoreParts';

/** The mini apps this person can open now. Apps on their own site, and any that ended or are switched off, stay out. */
export const forCalls = (items: YourApp[]): YourApp[] => items.filter((a) => a.kind === 'mini-app' && a.running && a.install.mayUse && !a.install.ended);

export function CallAppsSheet({ open, onClose, onFind, together, nameOf }: { open: boolean; onClose: () => void; /** Opens YuhStore at its Calls kind, the call in the small player. */ onFind?: () => void; /** Showing an app to everyone in the call (together.ts). */ together?: AppTogether; nameOf?: (userId: string) => string }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [run, setRun] = useState<MiniRun | null>(null);
  // Closed is closed: the next time starts with the list, and nothing goes on running out of sight.
  useEffect(() => {
    if (!open) setRun(null);
  }, [open]);
  const shown = together?.shown ?? null;
  const joined = shown?.seat ? shown : null;
  // The app this person is in with the others. Closing the sheet closes their own copy; the others go on.
  const both = useMemo<MiniRun | null>(() => (joined ? { id: joined.app.id, name: joined.app.name, trying: false } : null), [joined?.id, joined?.app.id, joined?.app.name]); // eslint-disable-line react-hooks/exhaustive-deps
  const was = useRef(false);
  useEffect(() => {
    // It ended for everyone: their own copy closes with it.
    if (was.current && !joined && open) onClose();
    was.current = Boolean(joined);
  }, [joined, open, onClose]);
  const close = () => {
    if (joined) together!.leave();
    was.current = false;
    onClose();
  };
  if (!open) return null;
  const place = { side: width >= parts.commentsStage.wideFrom && width > height, sideWidth: parts.commentsStage.sideWidth, topLine: sheetTopLine({ width, height, top: insets.top }) };
  const running = both ?? run;
  return running ? <Running run={running} place={place} onClose={close} together={together} /> : <Choosing place={place} together={together} nameOf={nameOf} onClose={onClose} onFind={onFind} onRun={(a) => setRun({ id: a.id, name: a.name, trying: false })} />;
}
type Place = { side: boolean; sideWidth: number; topLine: number };

function Choosing({ place, together, nameOf, onClose, onFind, onRun }: { place: Place; together: AppTogether | undefined; nameOf: ((userId: string) => string) | undefined; onClose: () => void; onFind: (() => void) | undefined; onRun: (a: YourApp) => void }) {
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
      {/* What someone shows to everyone, also after Not now. */}
      {together?.shown && nameOf ? (
        <View>
          <Row icon="friends" title={w.t('store.together.line', { name: isolate(nameOf(together.shown.by)), app: isolate(together.shown.app.name) })} detail={together.shown.needsApp ? w.t('store.together.needs') : w.t('store.together.join')} {...(together.shown.needsApp ? {} : { onPress: () => void together.join() })} testID="call-apps-shown" />
        </View>
      ) : null}
      {together?.problem ? <Banner tone="info" icon="offline" message={together.problem} testID="call-apps-together-problem" /> : null}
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

function Running({ run, place, onClose, together }: { run: MiniRun; place: Place; onClose: () => void; together: AppTogether | undefined }) {
  const { w, session } = useApp();
  const { edge } = useSpacing();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const joined = together?.shown?.seat ? together.shown : null;
  const mini = useMiniApp(run, joined ? together!.shared : null);
  const [panel, setPanel] = useState<'together' | 'report' | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const { app } = mini;
  const [asking, setAsking] = useState(false);
  const box = useRef<ComponentRef<typeof View>>(null);
  // The app fills what the sheet has left under its title, which can be one or two lines: measured once the sheet stands.
  const [room, setRoom] = useState<number | null>(null);
  const uses = Boolean(app?.install && app.uses.length);
  // One app at a time for everyone, and only one its developer made for it.
  const mayShow = Boolean(together && !joined && !together.shown && app?.install && app.together && app.together !== 'no');
  const aside = joined || mayShow ? (
    <Button size="sm" variant="secondary" icon="friends" label={w.t(joined ? 'store.together.everyone' : 'store.together.show')} accessibilityLabel={w.t(joined ? 'store.together.shown' : 'store.together.show')} onPress={() => { setTold(null); setPanel('together'); }} testID="call-app-together" />
  ) : uses ? (
    <Button size="sm" variant="secondary" icon="safety" label={w.t('store.whatUses')} onPress={() => setAsking(true)} testID="call-app-uses" />
  ) : undefined;
  useEffect(() => {
    const t = setTimeout(() => box.current?.measureInWindow((_x, y) => setRoom(Math.max(space.xxxl * 2, Math.floor(height - y - insets.bottom - space.sm)))), motion.maxShift);
    return () => clearTimeout(t);
  }, [width, height, insets.bottom, uses, joined, mayShow]);
  return (
    <AppSheet open title={appName(run)} titleAside={aside} onClose={onClose} {...place} testID="call-app">
      <View ref={box} style={{ marginHorizontal: -edge, marginTop: space.sm - space.lg, marginBottom: -space.lg, height: room ?? space.xxxl * 2 }} testID="call-app-room">
        <MiniAppView mini={mini} onClose={onClose} />
      </View>
      <UsesSheet app={asking ? app : null} onClose={() => setAsking(false)} onDone={(install) => { setAsking(false); if (app) mini.setApp({ ...app, install }); }} />
      <AppSheet open={panel === 'together'} title={w.t(joined ? 'store.together.shown' : 'store.together.show')} onClose={() => setPanel(null)} {...place} {...(joined ? {} : { footer: <Button fullWidth icon="friends" label={w.t('store.together.show')} loading={together?.busy ?? false} onPress={() => void together!.show(run.id).then((ok) => ok && setPanel(null))} testID="call-app-show" /> })} testID="call-app-together-sheet">
        <Text variant="body.primary" testID="call-app-together-how">{joined ? w.t('store.together.how', { n: joined.seat! }) : w.t(app?.together === 'owners' ? 'store.together.askOwners' : 'store.together.ask')}</Text>
        {together?.problem ? <Banner tone="info" icon="offline" message={together.problem} testID="call-app-together-problem" /> : null}
        {told ? <Banner tone="success" icon="check" message={told} testID="call-app-reported" /> : null}
        {joined || uses ? (
          <View>
            {joined && !app?.mine ? <Row icon="report" title={w.t('store.report')} onPress={() => setPanel('report')} testID="call-app-report" /> : null}
            {uses ? <Row icon="safety" title={w.t('store.whatUses')} onPress={() => { setPanel(null); setAsking(true); }} testID="call-app-uses" /> : null}
          </View>
        ) : null}
        {joined ? (
          <View style={{ gap: space.sm }}>
            <Button fullWidth variant="secondary" label={w.t('store.together.closeMine')} onPress={onClose} testID="call-app-close-mine" />
            {joined.mayStop ? <Button fullWidth variant="destructive" label={w.t('store.together.stop')} loading={together!.busy} onPress={() => void together!.stop()} testID="call-app-stop" /> : null}
          </View>
        ) : null}
      </AppSheet>
      <ReportSheet open={panel === 'report'} title={w.t('store.report')} onClose={() => setPanel('together')} onSend={(reason) => void session.api.post(`/v1/store/apps/${run.id}/report`, { reason }).then((r) => { setPanel('together'); setTold(r.ok ? w.t('store.reported') : storeProblem(w, r)); })} />
    </AppSheet>
  );
}
