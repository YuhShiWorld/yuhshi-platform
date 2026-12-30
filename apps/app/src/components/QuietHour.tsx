/**
 * Unavailable for 1 hour (NOTICE, point 119): a row at the top of Notifications, and the menu of YuhShi's icon. On a
 * phone the menu does it at once and says so, with Undo. In a browser the menu is only an address, and an address must
 * never switch anything by itself: it opens the question here, one tap away.
 */
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { notice as N } from '@yuhshi/registers/notice';
import { Button, Row, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { ICON_MENU, onIconMenu, setIconMenu } from '../icon-menu';
import { needOnline } from '../needs';
import { forgetQuiet, loadQuiet, quietWords, setQuiet, useQuietNow } from '../quiet-hour';
import type { Navigate } from '../screens/Shell';
import { useOnce } from '../use-once';
import { AppSheet } from './AppSheet';
import { Padded } from './Chrome';
import { UndoLine, type Undoing } from './UndoLine';

export function QuietHour({ nav }: { nav: Navigate }) {
  const { w, session, snap, platform } = useApp();
  const once = useOnce();
  const now = useQuietNow(session);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(() => platform.location.takeQuery('quiet') === '1');
  useEffect(() => void loadQuiet(session), [session, snap.connection]);
  if (!now) return null;
  const set = (on: boolean) => once('quiet', async () => {
    setBusy(true);
    setProblem(null);
    const r = await setQuiet(session, on);
    setBusy(false);
    if (r.ok) {
      setAsking(false);
      return AccessibilityInfo.announceForAccessibility(quietWords(w, r.now));
    }
    setProblem(r.offline ? w.t('need.online') : (r.message ?? w.t('common.somethingWrong')));
  });
  const here = now.state === 'here';
  const online = needOnline(w, snap.connection);
  const wrong = problem ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="quiet-problem">{problem}</Text> : null;
  const back = now.state === 'away' && now.chosen ? <Button size="sm" variant="secondary" label={w.t('pmode.back')} loading={busy} needs={[online]} onPress={() => void set(false)} testID="quiet-back" /> : undefined;
  return (
    <>
      {here ? (
        <Row icon="pause" title={w.t('hour.title')} action accessibilityHint={w.t('hour.hint')} onPress={() => void set(true)} testID="quiet-hour" />
      ) : (
        <Row icon="pause" title={quietWords(w, now)} {...(now.state === 'away' ? { detail: w.t('hour.on') } : {})} {...(back ? { trailing: back, action: true } : {})} onPress={() => nav.open('settings.profile-mode')} accessibilityHint={w.t('hour.change')} testID="quiet-now" />
      )}
      {wrong && !asking ? <Padded>{wrong}</Padded> : null}
      <AppSheet open={asking} title={w.t('hour.ask')} onClose={() => setAsking(false)} footer={here ? <Button label={w.t('hour.title')} loading={busy} needs={[online]} onPress={() => void set(true)} testID="quiet-yes" /> : back} testID="quiet-sheet">
        <Text variant="body.primary" testID="quiet-says">{here ? w.t('hour.hint') : quietWords(w, now)}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('hour.still')}</Text>
        {wrong}
      </AppSheet>
    </>
  );
}

/** Mounted with the app: the icon's menu in the person's language, only while someone is signed in, and what was tapped there. */
export function IconMenuHost() {
  const { w, session, snap } = useApp();
  const me = snap.status === 'signed-in' ? (snap.me?.userId ?? null) : null;
  const now = useQuietNow(session);
  const [said, setSaid] = useState<Undoing | null>(null);
  useEffect(() => {
    if (!me) forgetQuiet();
    else if (ICON_MENU) void loadQuiet(session);
  }, [me, session]);
  const canEnd = now?.state === 'away' && now.chosen;
  // "Unavailable for 1 hour" always stands there: the hour can be over long before YuhShi is opened again.
  useEffect(() => setIconMenu(me ? [{ id: 'quiet', title: w.t('hour.title') }, ...(canEnd ? [{ id: 'back' as const, title: w.t('pmode.back') }] : [])] : []), [me, w, canEnd]);
  const act = useCallback(async (on: boolean) => {
    const r = await setQuiet(session, on);
    setSaid({ id: 'quiet', said: r.ok ? quietWords(w, r.now) : r.offline ? w.t('need.online') : (r.message ?? w.t('common.somethingWrong')), seconds: r.ok && r.began ? N.undo.seconds : 0 });
  }, [session, w]);
  useEffect(() => (me ? onIconMenu((id) => void act(id === 'quiet')) : undefined), [me, act]);
  return said ? <UndoLine now={said} onUndo={() => void act(false)} onOver={() => setSaid(null)} /> : null;
}
