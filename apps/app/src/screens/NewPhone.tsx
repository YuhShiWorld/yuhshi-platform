/**
 * Settings › New phone (NOTICE, point 67; registers/new-phone.v1.json). On the old device: one code, after Confirm it's
 * you, that signs in the new phone and brings the choices kept here. On the new phone the same address asks once, brings
 * them, says what came and what didn't, and can put everything back.
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, View } from 'react-native';
import { newPhone } from '@yuhshi/registers/new-phone';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Row, Text } from '@yuhshi/ui';
import { Padded, Page, Section } from '../components/Chrome';
import { withConfirm } from '../components/Confirm';
import { QrCode } from '../components/QrCode';
import { useApp } from '../context';
import { needOnline } from '../needs';
import { hasAgreed, hold, keepSounds, openBag, packBag, peekHeld, prefsBefore, scanAddress, sealBag, soundsHere, takeHeld, type Bag, type Sounds } from '../new-phone';
import type { Prefs } from '../settings';
import { tellTones } from '../tones/tell';
import type { Navigate } from './Shell';

type Before = { prefs: Partial<Prefs>; lang: string; country: string | null; sounds: Sounds };
type State =
  | { is: 'start' }
  | { is: 'shown'; address: string; until: string }
  | { is: 'there' }
  | { is: 'asked' }
  | { is: 'came'; bag: Bag; before: Before }
  | { is: 'back' }
  /** The code is no use any more; the banner says what to do on the other device. */
  | { is: 'over' };

export function NewPhone({ nav }: { nav: Navigate }) {
  const app = useApp();
  const { w, session, snap, platform } = app;
  const me = snap.me?.userId ?? '';
  const [state, setState] = useState<State>({ is: 'start' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const started = useRef(false);
  const now = useRef(app);
  now.current = app;
  const say = (words: string) => AccessibilityInfo.announceForAccessibility(words);

  const bring = async () => {
    const h = peekHeld();
    if (!h) return setState({ is: 'start' });
    setBusy(true);
    setProblem(null);
    const r = await session.api.post<{ bring: string }>('/v1/me/new-phone', { code: h.code });
    if (!r.ok) {
      setBusy(false);
      // Without a connection the code still holds, so it can be tried again.
      if (r.kind === 'refused') takeHeld();
      setState({ is: r.kind === 'refused' ? 'over' : 'asked' });
      return setProblem(w.t(r.kind === 'offline' ? 'signIn.needsConnection' : r.kind === 'refused' ? (r.code === 'forbidden' ? 'newPhone.shared' : 'newPhone.ended') : 'common.somethingWrong'));
    }
    takeHeld();
    const bag = await openBag(r.data.bring, h.key);
    if (!bag) {
      setBusy(false);
      setState({ is: 'over' });
      return setProblem(w.t('newPhone.unread'));
    }
    const a = now.current;
    const before: Before = { prefs: prefsBefore(a.prefs, bag.prefs), lang: a.lang, country: a.country, sounds: await soundsHere(me).catch(() => ({ choices: {}, people: {}, favourites: [] })) };
    a.setPrefs(bag.prefs);
    if (bag.country) a.setCountry(bag.country);
    await keepSounds(me, bag.sounds).catch(() => undefined);
    void tellTones(session, bag.sounds.choices);
    if (bag.lang && bag.lang !== a.lang) await a.setLang(bag.lang);
    setBusy(false);
    setState({ is: 'came', bag, before });
    say(now.current.w.t('newPhone.came'));
  };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Signed in with the code a moment ago: the yes was given there.
    if (hasAgreed()) return void bring();
    if (hold(platform.location.takeHash()) || peekHeld()) setState({ is: 'asked' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const make = async () => {
    setBusy(true);
    setProblem(null);
    const { sealed, key } = await sealBag(await packBag(me, app));
    const r = await withConfirm(() => session.api.post<{ code: string; until: string; url: string }>('/v1/me/home-code', { bring: sealed }));
    setBusy(false);
    if (r.ok) setState({ is: 'shown', address: scanAddress(r.data.url, { code: r.data.code, key }), until: r.data.until });
    else if (!(r.kind === 'refused' && r.code === 'confirmNeeded')) setProblem(w.t(r.kind === 'offline' ? 'signIn.needsConnection' : r.kind === 'refused' && r.code === 'forbidden' ? 'homeCode.shared' : 'common.somethingWrong'));
  };
  // While the code shows: is the new phone in? The code goes from the screen the moment it was used, has ended, or YuhShi is left.
  const until = state.is === 'shown' ? state.until : null;
  useEffect(() => {
    if (!until) return;
    const end = (words: string) => {
      setState({ is: 'start' });
      setProblem(words);
      say(words);
    };
    const look = setInterval(() => {
      if (Date.now() >= Date.parse(until)) return end(w.t('homeCode.ended'));
      void session.api.get<{ state: 'waiting' | 'there' | 'ended' }>('/v1/me/new-phone').then((r) => {
        if (!r.ok || r.data.state === 'waiting') return;
        if (r.data.state === 'ended') return end(w.t('homeCode.ended'));
        setState({ is: 'there' });
        say(w.t('newPhone.there'));
      });
    }, newPhone.askEverySeconds * 1000);
    return () => clearInterval(look);
  }, [until, session, w]);
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    const s = AppState.addEventListener('change', (v) => setCovered(v !== 'active'));
    return () => s.remove();
  }, []);

  const putBack = async () => {
    if (state.is !== 'came') return;
    const { before } = state;
    app.setPrefs(before.prefs);
    if (before.country) app.setCountry(before.country);
    await keepSounds(me, before.sounds).catch(() => undefined);
    void tellTones(session, before.sounds.choices);
    if (before.lang !== app.lang) await app.setLang(before.lang);
    setState({ is: 'back' });
    say(now.current.w.t('newPhone.back'));
  };

  const online = [needOnline(w, snap.connection)];
  const Line = ({ words, id }: { words: string; id?: string }) => <Text variant="body.secondary" tone="secondary" testID={id}>{words}</Text>;
  return (
    <Page testID="new-phone">
      <Padded>
        <View style={{ gap: space.md, paddingVertical: space.md }}>
          {problem ? <View accessibilityLiveRegion="polite"><Banner tone="warning" icon="failed" message={problem} testID="new-phone-problem" /></View> : null}
          {state.is === 'start' ? (
            <>
              <Text variant="body.primary">{w.t('newPhone.intro')}</Text>
              {snap.outbox.waiting ? <Banner tone="info" icon="send" message={w.t('newPhone.waiting')} testID="new-phone-waiting" /> : null}
              <View style={{ gap: space.xs }}>
                <Text variant="label.control" accessibilityRole="header">{w.t('newPhone.stays')}</Text>
                <Line words={w.t('newPhone.staysList')} />
              </View>
              <Button needs={online} fullWidth label={w.t('newPhone.show')} loading={busy} onPress={() => void make()} testID="new-phone-show" />
            </>
          ) : null}
          {state.is === 'shown' ? (
            <>
              <Text variant="body.primary">{w.t('newPhone.how')}</Text>
              {covered ? null : <QrCode value={state.address} label={w.t('newPhone.label')} />}
              <Text variant="body.primary" testID="new-phone-until">{w.t('newPhone.until', { time: w.date(state.until, { dateStyle: undefined, timeStyle: 'short' }) })}</Text>
              <Line words={w.t('newPhone.other')} />
            </>
          ) : null}
          {state.is === 'there' ? <Banner tone="success" icon="check" message={w.t('newPhone.there')} testID="new-phone-there" /> : null}
          {state.is === 'asked' ? (
            <>
              <Text variant="body.primary">{w.t('newPhone.ask')}</Text>
              <Button needs={online} fullWidth label={w.t('newPhone.bring')} loading={busy} onPress={() => void bring()} testID="new-phone-bring" />
              <Button fullWidth variant="secondary" label={w.t('perm.notNow')} onPress={() => { takeHeld(); nav.back(); }} testID="new-phone-no" />
            </>
          ) : null}
          {state.is === 'came' ? (
            <>
              <Banner tone="success" icon="check" message={w.t('newPhone.came')} testID="new-phone-came" />
              {state.bag.own ? <Line words={w.t('newPhone.own')} id="new-phone-own" /> : null}
              {state.bag.discreet ? <Banner tone="info" icon="hide" message={w.t('newPhone.discreet')} testID="new-phone-discreet" /> : null}
              <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('newPhone.putBack')} onPress={() => void putBack()} testID="new-phone-back" /></View>
            </>
          ) : null}
          {state.is === 'back' ? <Banner tone="info" icon="check" message={w.t('newPhone.back')} testID="new-phone-was-back" /> : null}
        </View>
      </Padded>
      {state.is === 'came' ? (
        <Section title={w.t('newPhone.next')}>
          <Row icon="notifications" title={w.t('newPhone.alerts')} onPress={() => nav.open('settings.notifications')} testID="new-phone-alerts" />
          <Row icon="saved-locally" title={w.t('here.title')} detail={w.t('here.row')} onPress={() => nav.open('settings.this-device')} testID="new-phone-device" />
        </Section>
      ) : null}
      {state.is === 'there' ? (
        <Section title={w.t('newPhone.giving')} hint={w.t('newPhone.givingHint')}>
          <Row icon="leave" leaving title={w.t('settings.signOut')} onPress={() => nav.open('settings.sign-out')} testID="new-phone-sign-out" />
        </Section>
      ) : null}
    </Page>
  );
}
