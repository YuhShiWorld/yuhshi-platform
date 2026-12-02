/**
 * Signed-out screens: the ways in from the ways-in register in display order (Yuhshi's own first, then
 * "or", then Google, Microsoft and Apple), the "Check your email" step, finishing a sign-in link, and the
 * results of an outside sign-in. Same steps for every way in (L17). No phone number, no text codes (L4).
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { signInOptions } from '@yuhshi/registers';
import { en, type WordKey } from '@yuhshi/i18n';
import { borderWidth, radius, space, control } from '@yuhshi/tokens';
import { Banner, Button, Choice, Row, Text, TextField, Waiting, useTheme, Logo, HandleField } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page, Padded, TopBar } from '../components/Chrome';
import { LanguageCountry, languageLabel } from './LanguageCountry';
import { GetHelpContent } from './Help';
import { LegalNoticeForm } from './Legal';
import { Footer } from '../components/Footer';
import { assertionToJSON, passkeysSupported, requestOptionsFromJSON } from '../webauthn';

type Step = { kind: 'choose' } | { kind: 'check'; via: 'email' | 'username'; value: string } | { kind: 'language' } | { kind: 'help' } | { kind: 'legal' } | { kind: 'finishing' };
type Notice = { tone: 'info' | 'warning' | 'error' | 'success'; text: string } | null;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OUTSIDE_KEYS: Record<string, WordKey> = { google: 'signIn.withGoogle', microsoft: 'signIn.withMicrosoft', apple: 'signIn.withApple' };

/** The sign-in column: comfortable on phones, never a stretched form on wide screens. */
const SIGNIN_MAX = 440;

export function SignIn() {
  const app = useApp();
  const { w, platform, session, snap, country } = app;
  const { colors } = useTheme();
  const [step, setStep] = useState<Step>({ kind: 'choose' });
  const [notice, setNotice] = useState<Notice>(null);
  const [useUsername, setUseUsername] = useState(false);
  const [value, setValue] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [busy, setBusy] = useState<string | null>(null);
  const [outside, setOutside] = useState<string[]>([]);
  // A shared phone (W4, storage.sharedPhone): a 12-hour session that ends with the browser, and nothing remembered.
  // Kept in memory only, so the next person on this phone is asked again.
  const [phone, setPhone] = useState<'own' | 'shared'>('own');
  const shared = phone === 'shared';
  const started = useRef(false);
  const offline = snap.connection === 'offline';
  // A signed-in address opened while signed out comes back after sign-in (gates that return, L16).
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    const path = platform.location.path();
    if (!path.startsWith('/signin')) {
      if (path !== '/') returnTo.current = path;
      platform.location.replace('/signin' + (typeof window !== 'undefined' && platform.kind === 'web' ? window.location.search + window.location.hash : ''));
    }
  }, [platform]);

  async function finish(data: { userId: string; sessionToken?: string; next?: string | null; shared?: boolean }, way: string) {
    if (!data.shared && !shared) app.rememberSignIn(way);
    const next = data.next ?? returnTo.current;
    platform.location.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/world');
    await session.signedIn(data);
  }

  useEffect(() => {
    platform.setTitle(step.kind === 'check' ? `${w.t('signIn.checkTitle')} · Yuhshi` : step.kind === 'language' ? `${w.t('signIn.languageAndCountry')} · Yuhshi` : step.kind === 'help' ? `${w.t('help.title')} · Yuhshi` : step.kind === 'legal' ? `${w.t('legal.title')} · Yuhshi` : w.t('signIn.title'));
  }, [platform, step.kind, w]);

  // Arriving from a sign-in link (#token=…), an email confirmation (#confirm=…) or an outside sign-in (?outside=…).
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const hash = platform.location.takeHash();
    const result = platform.location.takeQuery('outside');
    if (result) {
      const key = `outside.${result}`;
      const known = key in en ? (key as WordKey) : 'outside.failed';
      setNotice({ tone: result === 'connected' || result === 'confirm-email' ? 'info' : 'warning', text: w.t(known) });
    }
    const token = hash.token ?? hash.confirm;
    if (!token) return;
    setStep({ kind: 'finishing' });
    void (async () => {
      const path = hash.token ? '/v1/auth/email/finish' : '/v1/auth/outside/confirm';
      const res = await session.api.post<{ userId: string; sessionToken: string; next?: string | null; shared?: boolean }>(path, { token, deviceName: platform.deviceName(), cookie: platform.kind === 'web' });
      if (res.ok) return finish(res.data, 'email-link');
      setStep({ kind: 'choose' });
      setNotice({ tone: 'warning', text: res.kind === 'offline' ? w.t('signIn.needsConnection') : w.t('signIn.linkExpired') });
    })();
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Outside ways in are asked for only after the screen opens, and never load anything from the provider before a tap.
  useEffect(() => {
    if (platform.kind !== 'web' || offline) return;
    let live = true;
    void session.api.get<{ providers: Array<{ id: string }> }>(`/v1/auth/outside${country ? `?country=${country}` : ''}`).then((r) => {
      if (live && r.ok) setOutside(r.data.providers.map((p) => p.id));
    });
    return () => {
      live = false;
    };
  }, [platform.kind, offline, country, session.api]);

  async function sendLink(again = false) {
    const v = value.trim();
    if (!useUsername && !EMAIL.test(v)) return setFieldError(w.t('signIn.emailInvalid'));
    if (useUsername && !v) return setFieldError(w.t('signIn.usernameMissing'));
    setFieldError(undefined);
    setBusy('link');
    const res = await session.api.post(useUsername ? '/v1/auth/username/start' : '/v1/auth/email/start', useUsername ? { username: v, shared } : { email: v, shared });
    setBusy(null);
    if (res.ok) {
      if (!shared) app.rememberSignIn(useUsername ? 'username' : 'email-link');
      setStep({ kind: 'check', via: useUsername ? 'username' : 'email', value: v });
      setNotice(again ? { tone: 'success', text: w.t('signIn.sentAgain') } : null);
      return;
    }
    if (res.kind === 'offline') return setNotice({ tone: 'warning', text: w.t('signIn.needsConnection') });
    if (res.code === 'rateLimited') return setNotice({ tone: 'warning', text: w.t('signIn.tooMany') });
    if (res.status === 400) return setFieldError(useUsername ? w.t('signIn.usernameMissing') : w.t('signIn.emailInvalid'));
    setNotice({ tone: 'error', text: w.t('common.somethingWrong') });
  }

  async function passkey() {
    setBusy('passkey');
    setNotice(null);
    try {
      const opts = await session.api.post<{ challengeId: string; options: Parameters<typeof requestOptionsFromJSON>[0] }>('/v1/auth/passkey/options');
      if (!opts.ok) throw new Error(opts.kind);
      const cred = (await navigator.credentials.get({ publicKey: requestOptionsFromJSON(opts.data.options) })) as PublicKeyCredential | null;
      if (!cred) throw new Error('cancelled');
      const res = await session.api.post<{ userId: string; sessionToken: string }>('/v1/auth/passkey/finish', { challengeId: opts.data.challengeId, response: assertionToJSON(cred), deviceName: platform.deviceName(), cookie: true, shared });
      if (!res.ok) throw new Error('failed');
      await finish(res.data, 'passkey');
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setNotice({ tone: 'warning', text: m === 'offline' ? w.t('signIn.needsConnection') : m === 'failed' ? w.t('signIn.passkeyFailed') : w.t('signIn.passkeyCancelled') });
    } finally {
      setBusy(null);
    }
  }

  async function outsideStart(p: string) {
    setBusy(p);
    const res = await session.api.post<{ url: string }>(`/v1/auth/outside/${p}/start`, { deviceName: platform.deviceName(), shared, ...(country ? { country } : {}) });
    if (res.ok) {
      if (!shared) app.rememberSignIn(p);
      return platform.location.open(res.data.url);
    }
    setBusy(null);
    setNotice({ tone: 'warning', text: res.kind === 'offline' ? w.t('signIn.needsConnection') : w.t('outside.not-available') });
  }

  if (step.kind === 'finishing') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background.main, justifyContent: 'center' }}>
        <Waiting label={w.t('signIn.finishing')} longerLabel={w.t('common.takingLonger')} />
      </View>
    );
  }

  // Crisis help needs no account: it is one tap from the sign-in page and works offline.
  if (step.kind === 'help') {
    return (
      <View style={{ flex: 1 }}>
        <TopBar title={w.t('help.title')} back={{ label: w.t('common.backTo', { screen: w.t('signIn.title') }), onPress: () => setStep({ kind: 'choose' }) }} />
        <Page testID="signin-help">
          <GetHelpContent onChooseCountry={() => setStep({ kind: 'language' })} />
        </Page>
      </View>
    );
  }
  // Rights holders may not have an account: notices are open from the sign-in page (G6).
  if (step.kind === 'legal') {
    return (
      <View style={{ flex: 1 }}>
        <TopBar title={w.t('legal.title')} back={{ label: w.t('common.backTo', { screen: w.t('signIn.title') }), onPress: () => setStep({ kind: 'choose' }) }} />
        <Page testID="signin-legal">
          <Padded>
            <LegalNoticeForm />
          </Padded>
        </Page>
      </View>
    );
  }
  if (step.kind === 'language') {
    return (
      <View style={{ flex: 1 }}>
        <TopBar title={w.t('signIn.languageAndCountry')} back={{ label: w.t('common.backTo', { screen: w.t('signIn.title') }), onPress: () => setStep({ kind: 'choose' }) }} />
        <Page testID="signin-language">
          <LanguageCountry />
        </Page>
      </View>
    );
  }

  if (step.kind === 'check') {
    return (
      <View style={{ flex: 1 }}>
        <TopBar title={w.t('signIn.checkTitle')} back={{ label: w.t('common.backTo', { screen: w.t('signIn.title') }), onPress: () => setStep({ kind: 'choose' }) }} />
        <Page testID="signin-check">
          <Padded>
            {notice ? <Banner tone={notice.tone} icon="check" message={notice.text} /> : null}
            <Text variant="body.primary">{step.via === 'email' ? w.t('signIn.checkBody', { email: step.value }) : w.t('signIn.checkBodyUsername')}</Text>
            <Button label={w.t('signIn.sendAgain')} variant="secondary" loading={busy === 'link'} disabled={offline} onPress={() => void sendLink(true)} />
            <Button label={step.via === 'email' ? w.t('signIn.differentEmail') : w.t('signIn.useEmail')} variant="ghost" onPress={() => { setUseUsername(false); setValue(''); setStep({ kind: 'choose' }); }} />
          </Padded>
        </Page>
      </View>
    );
  }

  const options = signInOptions('sign-in');
  const showPasskey = platform.kind === 'web' && passkeysSupported();
  const last = (id: string) => (app.lastSignIn === id ? <Text variant="meta.timestamp" tone="secondary" align="center">{w.t('signIn.lastUsed')}</Text> : null);

  return (
    <Page testID="signin">
      <Padded>
        <View style={{ width: '100%', maxWidth: SIGNIN_MAX, alignSelf: 'center', gap: space.md }}>
        <View style={{ gap: space.xs, paddingTop: space.xl, paddingBottom: space.lg }}>
          <View style={{ paddingBottom: space.lg }}>
            <Logo surface="splash" height={space.xxxl} />
          </View>
          <Text variant="heading.screen" accessibilityRole="header">{w.t('signIn.title')}</Text>
          <Text variant="body.primary" tone="secondary">{w.t('app.tagline')}</Text>
        </View>
        {offline ? <Banner tone="info" icon="offline" message={w.t('signIn.needsConnection')} testID="signin-offline" /> : null}
        {notice ? <Banner tone={notice.tone} icon={notice.tone === 'success' ? 'check' : 'safety'} message={notice.text} testID="signin-notice" /> : null}
        <View style={{ gap: control.groupGap }}>
          <Text variant={control.label} aria-hidden>{w.t('signIn.phoneQuestion')}</Text>
          <Choice
            label={w.t('signIn.phoneQuestion')}
            flush
            value={phone}
            onChange={setPhone}
            testID="signin-phone"
            options={[
              { value: 'own', label: w.t('signIn.phoneOwn'), hint: w.t('signIn.phoneOwnHint') },
              { value: 'shared', label: w.t('signIn.phoneShared'), hint: w.t('signIn.phoneSharedHint') },
            ]}
          />
        </View>

        {options.map((o) => {
          if ('separator' in o) {
            if (!outside.length) return null;
            return (
              <View key="or" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }} accessibilityRole="none">
                <View style={{ flex: 1, height: borderWidth.hairline, backgroundColor: colors.border.default }} />
                <Text variant="body.secondary" tone="secondary">{w.t('signIn.or')}</Text>
                <View style={{ flex: 1, height: borderWidth.hairline, backgroundColor: colors.border.default }} />
              </View>
            );
          }
          if (o.id === 'email-link' && !useUsername) {
            return (
              <View key={o.id} style={{ gap: control.groupGap }}>
                <TextField label={w.t('signIn.email')} hint={w.t('signIn.emailHint')} error={fieldError} value={value} onChangeText={setValue} keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} inputMode="email" onSubmitEditing={() => void sendLink()} testID="email" />
                <View style={{ gap: space.xs }}>
                  <Button fullWidth label={w.t('signIn.withEmail')} onPress={() => void sendLink()} loading={busy === 'link'} disabled={offline || (busy !== null && busy !== 'link')} testID="continue-email" />
                  {last('email-link')}
                </View>
              </View>
            );
          }
          if (o.id === 'username') {
            if (!useUsername) return <Button key={o.id} fullWidth label={w.t('signIn.useUsername')} variant="ghost" onPress={() => { setUseUsername(true); setValue(''); setFieldError(undefined); }} />;
            return (
              <View key={o.id} style={{ gap: control.groupGap }}>
                <HandleField label={w.t('signIn.username')} hint={w.t('signIn.usernameHint')} status={fieldError ? { state: 'problem', message: fieldError } : { state: 'idle' }} value={value} onChangeText={setValue} onSubmitEditing={() => void sendLink()} testID="username" />
                <View style={{ gap: space.xs }}>
                  <Button fullWidth label={w.t('signIn.withUsername')} onPress={() => void sendLink()} loading={busy === 'link'} disabled={offline} testID="continue-username" />
                  {last('username')}
                </View>
                <Button fullWidth label={w.t('signIn.useEmail')} variant="ghost" onPress={() => { setUseUsername(false); setValue(''); setFieldError(undefined); }} />
              </View>
            );
          }
          if (o.id === 'passkey') {
            if (!showPasskey) return null;
            return (
              <View key={o.id} style={{ gap: space.xs }}>
                <Button fullWidth label={w.t('signIn.withPasskey')} variant="secondary" icon="lock" loading={busy === 'passkey'} disabled={offline} onPress={() => void passkey()} testID="continue-passkey" />
                {last('passkey')}
              </View>
            );
          }
          if (o.outside && outside.includes(o.id)) {
            return (
              <View key={o.id} style={{ gap: space.xs }}>
                <Button fullWidth label={w.t(OUTSIDE_KEYS[o.id]!)} variant="secondary" loading={busy === o.id} disabled={offline} onPress={() => void outsideStart(o.id)} testID={`continue-${o.id}`} />
                {last(o.id)}
              </View>
            );
          }
          return null;
        })}

        <Text variant="body.secondary" tone="secondary">{w.t('signIn.adults')}</Text>
        </View>
      </Padded>
      <View style={{ width: '100%', maxWidth: SIGNIN_MAX + space.lg * 2, alignSelf: 'center', borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle, marginTop: space.md }}>
        <Row
          icon="translate"
          title={w.t('signIn.languageAndCountry')}
          detail={[languageLabel(app.lang), country ? w.country(country) : null].filter(Boolean).join(' · ')}
          onPress={() => setStep({ kind: 'language' })}
          testID="signin-language-row"
        />
        <Row icon="safety" title={w.t('help.needHelp')} detail={w.t('help.forYouOrSomeone')} onPress={() => setStep({ kind: 'help' })} testID="signin-help-row" />
        <Row icon="report" title={w.t('signIn.legalRow')} detail={w.t('signIn.legalRowHint')} onPress={() => setStep({ kind: 'legal' })} testID="signin-legal-row" />
      </View>
      <Footer />
    </Page>
  );
}
