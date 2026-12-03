/**
 * "Confirm it's you" (Sign-Up and Sign-In Framework): before a sensitive change, the person proves it is them with a
 * passkey, their password, or a code by email or text. Any screen calls `withConfirm(action)`: when YuhShi answers
 * "confirmNeeded", this sheet opens, and the action runs again once confirmed. Never used for Report, Block, Leave,
 * Quick hide or Get help now.
 */
import { useEffect, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { cinema, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Text, TextField, useTheme, useSpacing } from '@yuhshi/ui';
import type { ApiResult } from '../api';
import { useApp } from '../context';
import { assertionToJSON, passkeysSupported, requestOptionsFromJSON } from '../webauthn';

type Ask = { resolve: (ok: boolean) => void };
/** The same comfortable column as the sign-in page. */
const SHEET_MAX = 440;
let listener: ((ask: Ask) => void) | null = null;

/** Opens the sheet and resolves true once the person has confirmed, false if they close it. */
export function askConfirm(): Promise<boolean> {
  return new Promise((resolve) => (listener ? listener({ resolve }) : resolve(false)));
}

/** Runs an action; if YuhShi asks for "Confirm it's you", asks the person, then runs it once more. */
export async function withConfirm<T>(run: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  const first = await run();
  if (first.ok || first.code !== 'confirmNeeded') return first;
  return (await askConfirm()) ? run() : first;
}

interface Ways { password: boolean; passkeys: number; email: boolean; phone: { last2: string | null } | null }

export function ConfirmHost() {
  const { w, session, platform } = useApp();
  const { colors } = useTheme();
  const sp = useSpacing();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [ways, setWays] = useState<Ways | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<{ id: string; channel: 'email' | 'phone'; value: string } | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    listener = (a) => {
      setAsk(a);
      setPassword('');
      setCode(null);
      setError(undefined);
      setWays(null);
      void session.api.get<{ password: { set: boolean }; passkeys: number; email: unknown; phone: { last2: string | null } | null }>('/v1/me/security').then((r) => {
        if (r.ok) setWays({ password: r.data.password.set, passkeys: r.data.passkeys, email: Boolean(r.data.email), phone: r.data.phone });
      });
    };
    return () => {
      listener = null;
    };
  }, [session]);

  if (!ask) return null;
  const done = (ok: boolean) => {
    ask.resolve(ok);
    setAsk(null);
  };
  const failed = (r: ApiResult<unknown>) => setError(r.ok ? undefined : r.kind === 'offline' ? w.t('signIn.needsConnection') : (r.message ?? w.t('common.somethingWrong')));

  async function withPassword() {
    setBusy('password');
    const r = await session.api.post('/v1/auth/confirm/password', { password });
    setBusy(null);
    if (r.ok) return done(true);
    failed(r);
  }
  async function sendCode(channel: 'email' | 'phone') {
    setBusy(channel);
    const r = await session.api.post<{ codeId: string }>('/v1/auth/confirm/code/start', { channel });
    setBusy(null);
    if (r.ok) {
      setError(undefined);
      return setCode({ id: r.data.codeId, channel, value: '' });
    }
    failed(r);
  }
  async function withCode() {
    if (!code) return;
    setBusy('code');
    const r = await session.api.post('/v1/auth/confirm/code/finish', { codeId: code.id, code: code.value });
    setBusy(null);
    if (r.ok) return done(true);
    failed(r);
  }
  async function withPasskey() {
    setBusy('passkey');
    try {
      const o = await session.api.post<{ challengeId: string; options: Parameters<typeof requestOptionsFromJSON>[0] }>('/v1/auth/confirm/passkey/options');
      if (!o.ok) return failed(o);
      const cred = (await navigator.credentials.get({ publicKey: requestOptionsFromJSON(o.data.options) })) as PublicKeyCredential | null;
      if (!cred) return;
      const r = await session.api.post('/v1/auth/confirm/passkey/finish', { challengeId: o.data.challengeId, response: assertionToJSON(cred) });
      if (r.ok) return done(true);
      failed(r);
    } catch {
      setError(w.t('signIn.passkeyCancelled'));
    } finally {
      setBusy(null);
    }
  }

  const canPasskey = Boolean(ways?.passkeys) && platform.kind === 'web' && passkeysSupported();
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => done(false)}>
      <View style={{ flex: 1, backgroundColor: cinema.veil, justifyContent: 'center', padding: sp.edge }}>
        <View role="dialog" aria-modal aria-label={w.t('confirm.title')} accessibilityViewIsModal style={{ width: '100%', maxWidth: SHEET_MAX, alignSelf: 'center', backgroundColor: colors.background.card, borderRadius: parts.card.radius, maxHeight: '90%' }} testID="confirm-sheet">
          <ScrollView contentContainerStyle={{ padding: sp.cardPadding ?? parts.card.padding, gap: space.md }}>
            <Text variant="heading.section" accessibilityRole="header">{w.t('confirm.title')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('confirm.body')}</Text>
            {error ? <Banner tone="warning" icon="failed" message={error} testID="confirm-error" /> : null}
            {!ways ? <Text variant="body.secondary" tone="secondary">{w.t('common.loading')}</Text> : null}
            {code ? (
              <View style={{ gap: space.md }}>
                <TextField
                  label={w.t('code.label')}
                  hint={code.channel === 'email' ? w.t('confirm.codeSentEmail') : w.t('confirm.codeSentPhone', { last2: ways?.phone?.last2 ?? '' })}
                  value={code.value}
                  onChangeText={(v) => setCode({ ...code, value: v })}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  onSubmitEditing={() => void withCode()}
                  testID="confirm-code"
                />
                <Button label={w.t('confirm.confirm')} loading={busy === 'code'} onPress={() => void withCode()} testID="confirm-code-go" />
              </View>
            ) : (
              <>
                {canPasskey ? <Button variant="secondary" icon="lock" label={w.t('confirm.passkey')} loading={busy === 'passkey'} onPress={() => void withPasskey()} testID="confirm-passkey" /> : null}
                {ways?.password ? (
                  <View style={{ gap: space.md }}>
                    <TextField label={w.t('password.label')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" onSubmitEditing={() => void withPassword()} testID="confirm-password" />
                    <Button label={w.t('confirm.confirm')} loading={busy === 'password'} onPress={() => void withPassword()} testID="confirm-password-go" />
                  </View>
                ) : null}
                {ways?.email ? <Button variant="ghost" label={w.t('confirm.codeByEmail')} loading={busy === 'email'} onPress={() => void sendCode('email')} testID="confirm-email" /> : null}
                {ways?.phone ? <Button variant="ghost" label={w.t('confirm.codeByText', { last2: ways.phone.last2 ?? '' })} loading={busy === 'phone'} onPress={() => void sendCode('phone')} testID="confirm-phone" /> : null}
              </>
            )}
            <Button variant="ghost" label={w.t('common.cancel')} onPress={() => done(false)} testID="confirm-cancel" />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
