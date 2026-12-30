/**
 * The YuhShi app (W3). Settings are read before the first screen, so the language, direction and theme
 * are right from the first frame; then the session opens, offline if need be, and the five tabs appear.
 */
import { part } from './part';
import { keepInvite } from './invite';
import { keepPartner } from './partners';
import { askHardToFind } from './hard-to-find';
import { ClosedHost, ClosedNotice } from './components/Closed';
import { useAskClosed, useClosed } from './maintenance';
import { useInTheMiddle } from './popups';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Platform as RNPlatform, View } from 'react-native';
import { stage } from '@yuhshi/tokens';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Figtree_400Regular } from '@expo-google-fonts/figtree/400Regular';
import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium';
import { Figtree_600SemiBold } from '@expo-google-fonts/figtree/600SemiBold';
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold';
import { directionOf, hasLanguage, loadLanguage, SOURCE_LANGUAGE } from '@yuhshi/i18n';
import { useSpeakWays } from './speak';
import { SpeakProvider, ThemeProvider, Waiting, useTheme, KeyboardRoom } from '@yuhshi/ui';
import { platform as devicePlatform, type Platform } from './platform';
import { liteOn, readSettings, writeSetting, type DeviceSettings } from './settings';
import { AppSession } from './session';
import { AppProvider, useApp } from './context';
// Signed-out screens load only for people who are signed out.
// The signed-in app: asked for at once by someone who was signed in here, so signing in is all a new person waits for.
const Shell = part('Shell.Shell', () => import('./screens/Shell').then((m) => m.Shell));
const SignIn = part('SignIn.SignIn', () => import('./screens/SignIn').then((m) => m.SignIn));
// Sign-up steps load only while a new account is being set up.
const SignUp = part('SignUp.SignUp', () => import('./screens/SignUp').then((m) => m.SignUp));
import { LockCover } from './components/LockCover';
import { usePhoneNow } from './calls/phone';
import { ConfirmHost } from './components/Confirm';
import { DiscreetHost } from './components/Discreet';
import { NeutralScreen, useQuickHideKeys } from './components/QuickHide';
import { statusBarStyle, useImmersive } from './mood';
import { SaveHost } from './save/save';
import { loadOwnFonts } from './own-fonts';
import { useHideAgain } from './show-hide';
import { startFlags } from './flags';
import { rememberParts, startKeeping } from './kept-parts';

/** The picture of a YuhPub that also goes out elsewhere, opened only by YuhShi's own recorder (registers/live-elsewhere.v1.json). Never the app itself: no sign-in, no session. */
const LiveOut = lazy(() => import('./live-out/LiveOut'));
const isLiveOut = () => RNPlatform.OS === 'web' && typeof window !== 'undefined' && window.location.pathname === '/live-out';

export function App(props: { platform?: Platform } = {}) {
  const [out] = useState(isLiveOut);
  return out ? <Suspense fallback={null}><LiveOut /></Suspense> : <YuhShiApp {...props} />;
}

/** YuhShi Lite for Android opens app.yuhshi.com/?lite=1 (apps/lite-android): Lite is on there, unless the person chose otherwise. */
function startSettings(platform: Platform): DeviceSettings {
  const was = readSettings(platform);
  if (RNPlatform.OS !== 'web' || typeof window === 'undefined' || was.prefs.lite !== 'auto' || new URLSearchParams(window.location?.search ?? '').get('lite') !== '1') return was;
  const prefs = { ...was.prefs, lite: 'on' as const };
  writeSetting(platform, 'yuh_prefs', JSON.stringify(prefs));
  return { ...was, prefs };
}

/** The person's language first: nothing draws in English and then changes. English comes with the app, so it never waits. */
function YuhShiApp({ platform = devicePlatform }: { platform?: Platform } = {}) {
  const [initial, setInitial] = useState<DeviceSettings | null>(() => {
    const was = startSettings(platform);
    return hasLanguage(was.lang) ? was : null;
  });
  useEffect(() => {
    if (initial) return;
    const was = startSettings(platform);
    void loadLanguage(was.lang).then((here) => setInitial(here ? was : { ...was, lang: SOURCE_LANGUAGE, meant: was.lang }));
  }, [initial, platform]);
  return initial ? <Ready platform={platform} initial={initial} /> : null;
}

function Ready({ platform, initial }: { platform: Platform; initial: DeviceSettings }) {
  // Apply the language before anything draws.
  useMemo(() => {
    platform.applyLanguage(initial.lang, directionOf(initial.lang));
    platform.noindex();
  }, [platform, initial.lang]);
  const prefsRef = useMemo(() => ({ current: initial.prefs }), [initial.prefs]);
  const session = useMemo(
    () => new AppSession(platform, { lite: () => prefsRef.current.lite === 'on' || (prefsRef.current.lite === 'auto' && platform.lowMemory()), mediaOnWeak: () => prefsRef.current.mediaOnWeak }),
    [platform, prefsRef],
  );
  useEffect(() => {
    void session.start();
    return () => session.stop();
  }, [session]);
  // Every country flag is ready before a screen needs it: the one flag file loads quietly after the first screen.
  // On YuhShi Lite they wait until a screen needs one: half of the first download would be flags (Lite's first load is under 1 MB).
  useEffect(() => (liteOn(prefsRef.current, platform.lowMemory()) ? undefined : startFlags(platform)), [platform, prefsRef]);
  // In a browser: YuhShi's own files stay here from now on, so it opens without internet (kept-parts.ts). The core comes
  // ahead only where that costs nobody anything: not on YuhShi Lite, with Data Saver or on a shared phone.
  useEffect(() => rememberParts(platform), [platform]);
  useEffect(() => {
    const calm = () => !liteOn(prefsRef.current, platform.lowMemory()) && !platform.reducedData() && session.getSnapshot().status === 'signed-in';
    const t = setTimeout(() => void startKeeping(platform, calm), 4000);
    return () => clearTimeout(t);
  }, [platform, session, prefsRef]);
  // Fonts never block the app: after a short wait the system font is used until Figtree arrives.
  const [fontsLoaded, fontError] = useFonts({ Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold });
  const [fontWaitOver, setFontWaitOver] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setFontWaitOver(true), 1000);
    return () => clearTimeout(t);
  }, []);

  return (
    <SafeAreaProvider>
      <AppProvider platform={platform} session={session} initial={initial}>
        <Themed prefsRef={prefsRef} ready={fontsLoaded || !!fontError || fontWaitOver} />
      </AppProvider>
    </SafeAreaProvider>
  );
}

function Themed({ prefsRef, ready }: { prefsRef: { current: unknown }; ready: boolean }) {
  const app = useApp();
  // An invitation in the address (yuhshi.com/invite/…) is kept through sign-up, before the sign-in screen changes the address.
  useState(() => (RNPlatform.OS === 'web' && typeof window !== 'undefined' ? keepPartner(app.platform.prefs, window.location.search, Date.now()) : undefined));
  useState(() => (RNPlatform.OS === 'web' && typeof window !== 'undefined' ? keepInvite(app.platform.prefs, window.location.search, Date.now()) : undefined));
  // The search every long menu opens with (rule "menu-order"); "Hard to find something?" goes to YuhFeedback from there.
  const menuWords = useMemo(() => ({ search: app.w.t('menu.search'), empty: (query: string) => app.w.t('menu.none', { query }), pinned: app.w.t('menu.pinned'), pin: app.w.t('menu.pin'), unpin: app.w.t('menu.unpin'), hardToFind: app.w.t('menu.hardToFind'), onHardToFind: askHardToFind }), [app.w]);
  const hideWords = useMemo(() => ({ show: app.w.t('showHide.show'), hide: app.w.t('showHide.hide'), hidden: app.w.t('showHide.hidden') }), [app.w]);
  const needWords = useMemo(() => ({ error: app.w.t('need.error'), attention: app.w.t('need.attention'), warning: app.w.t('need.warning'), seen: app.w.t('need.seen'), go: app.w.t('need.go') }), [app.w]);
  // The microphone of every box and writing bar (rule "speak"); null where this device can't.
  const speakWays = useSpeakWays();
  // Pins are the person's own, at most 3 a menu, kept with their settings.
  const menuPins = useMemo(() => ({ of: (menu: string) => app.prefs.menuPins?.[menu] ?? [], set: (menu: string, values: string[]) => app.setPrefs({ menuPins: { ...(app.prefs.menuPins ?? {}), [menu]: values.slice(-3) } }) }), [app]);
  prefsRef.current = app.prefs;
  // The person's own scripts in YuhShi's own Noto (web); the device's fonts on YuhShi Lite and with Data Saver.
  const reads = [app.w.lang, ...(app.snap.me?.languages ?? [])].join(' ');
  const light = app.lite || app.platform.reducedData();
  useEffect(() => {
    if (RNPlatform.OS === 'web') loadOwnFonts(reads.split(' '), light);
  }, [reads, light]);
  return (
    <ThemeProvider preference={app.prefs.theme} contrast={app.prefs.contrast} roomy={app.prefs.roomy} direction={app.w.dir} lang={app.w.lang} menuWords={menuWords} hideWords={hideWords} needWords={needWords} menuPins={menuPins}>
      <SpeakProvider ways={speakWays}>
        <Root ready={ready} />
      </SpeakProvider>
    </ThemeProvider>
  );
}

function Root({ ready }: { ready: boolean }) {
  const { snap, w, hidden, session } = useApp();
  // YuhShi closed for maintenance (registers/maintenance.v1.json): one page over everything but a call or a payment.
  useAskClosed(session.api);
  const { opened } = useClosed();
  const middle = useInTheMiddle();
  useQuickHideKeys();
  useHideAgain(snap.status);
  const { colors, scheme } = useTheme();
  const immersive = useImmersive();
  const { locked } = usePhoneNow();
  // The browser's theme colour (the phone's top bar on the web) follows the mood and the app's own theme, not only the
  // system's light or dark setting (decision 15, 2026-12-08).
  const topColour = immersive ? stage.night : colors.background.canvas;
  useEffect(() => {
    if (RNPlatform.OS !== 'web' || typeof document === 'undefined') return;
    for (const m of Array.from(document.querySelectorAll('meta[name="theme-color"]'))) m.setAttribute('content', topColour);
  }, [topColour]);
  const body =
    !ready || snap.status === 'starting' ? (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} />
      </View>
    ) : snap.status === 'signed-out' ? (
      <Suspense fallback={<Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} />}>
        <SignIn />
      </Suspense>
    ) : snap.me?.signupComplete === false ? (
      <Suspense fallback={<Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} />}>
        <SignUp />
      </Suspense>
    ) : (
      <Suspense fallback={<Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} />}>
        <Shell />
      </Suspense>
    );
  return (
    // The whole app reads in the language's direction; on the web this is also set on <html dir>.
    // The app ends where the on-screen keyboard starts, on every device (rule "keyboard").
    <KeyboardRoom style={{ backgroundColor: colors.background.canvas }} {...{ dir: w.dir, lang: w.lang }}>
      <StatusBar style={statusBarStyle(scheme, immersive)} animated />
      {/* Quick hide covers the app without unmounting it, so everything comes back exactly as it was. */}
      <View style={{ flex: 1, display: hidden ? 'none' : 'flex' }} aria-hidden={hidden || locked} importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}>
        {/* Everything is asked for afresh once YuhShi opens again. */}
        {snap.status === 'signed-in' ? <ClosedNotice /> : null}
        <View key={opened} style={{ flex: 1 }}>{body}</View>
        <ClosedHost busy={middle} />
      </View>
      {hidden ? <NeutralScreen /> : null}
      <LockCover />
      <DiscreetHost />
      {snap.status === 'signed-in' ? <SaveHost /> : null}
      {snap.status === 'signed-in' ? <ConfirmHost /> : null}
    </KeyboardRoom>
  );
}
