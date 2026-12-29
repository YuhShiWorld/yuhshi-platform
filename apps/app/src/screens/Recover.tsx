/**
 * "Can't sign in?" (Sign-Up and Sign-In Framework): another device, a backup or recovery code (back in at once),
 * YuhConnect connections (2 of 3 approve, then 24 hours), email and phone codes together (24 hours), or an ID check with the
 * identity partner (72 hours). A waiting request is kept on this device (yuh_recovery_wait) so the person can come
 * back and finish it. After any of them, other devices are signed out and some changes wait 24 hours.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { space } from '@yuhshi/tokens';
import { AccountField, Banner, Button, Choice, Text, TextField, Waiting } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page } from '../components/Chrome';
import type { SignedInData } from './SignIn';
import { need, needOnline } from '../needs';

type Way = 'other-device' | 'code' | 'passport-friends' | 'email-and-phone-codes' | 'id-check';
interface Wait { id: string; secret: string; method: Way; readyAt?: string | null; emailCodeId?: string; phoneCodeId?: string }

/** The sign-in column width (SignIn.tsx), kept here to avoid an import loop. */
const MAX = 440;

export function Recover({ shared, onSignedIn, onOtherDevice }: { shared: boolean; onSignedIn: (d: SignedInData) => void; onOtherDevice: () => void }) {
  const { w, session, platform, snap, country } = useApp();
  const offline = snap.connection === 'offline';
  const [way, setWay] = useState<Way>('code');
  const [who, setWho] = useState('');
  const [code, setCode] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [wait, setWait] = useState<Wait | null>(() => {
    try {
      const saved = platform.prefs.get('yuh_recovery_wait');
      return saved ? (JSON.parse(saved) as Wait) : null;
    } catch {
      return null;
    }
  });
  const [status, setStatus] = useState<{ status: string; readyAt: string | null; approvals: number } | null>(null);

  const keep = (next: Wait | null) => {
    setWait(next);
    if (next && !shared) platform.prefs.set('yuh_recovery_wait', JSON.stringify(next));
    else platform.prefs.remove('yuh_recovery_wait');
  };
  const failed = (r: { kind: string; message: string | null }) => setError(r.kind === 'offline' ? w.t('signIn.needsConnection') : (r.message ?? w.t('common.somethingWrong')));

  const check = useCallback(async () => {
    if (!wait) return;
    const r = await session.api.post<{ status: string; readyAt: string | null; approvals: number }>('/v1/recover/status', { id: wait.id, secret: wait.secret });
    if (r.ok) setStatus(r.data);
  }, [wait, session]);
  useEffect(() => {
    void check();
  }, [check]);

  async function withCode() {
    setBusy('code');
    setError(undefined);
    const r = await session.api.post<SignedInData>('/v1/recover/code', { identifier: who, code, deviceName: platform.deviceName(), cookie: platform.kind === 'web', shared });
    setBusy(null);
    if (r.ok) return onSignedIn(r.data);
    failed(r);
  }

  async function start() {
    setBusy('start');
    setError(undefined);
    const r = await session.api.post<{ id: string; secret: string; readyAt?: string; url?: string | null; emailCodeId?: string; phoneCodeId?: string }>('/v1/recover/start', { identifier: who, method: way, ...(country ? { country } : {}) });
    setBusy(null);
    if (!r.ok) return failed(r);
    keep({ id: r.data.id, secret: r.data.secret, method: way, readyAt: r.data.readyAt ?? null, ...(r.data.emailCodeId ? { emailCodeId: r.data.emailCodeId, phoneCodeId: r.data.phoneCodeId } : {}) });
    if (way === 'id-check' && r.data.url) platform.location.open(r.data.url);
  }

  async function sendCodes() {
    if (!wait) return;
    setBusy('codes');
    setError(undefined);
    const r = await session.api.post<{ readyAt: string }>('/v1/recover/codes', { id: wait.id, secret: wait.secret, emailCodeId: wait.emailCodeId, emailCode, phoneCodeId: wait.phoneCodeId, phoneCode });
    setBusy(null);
    if (!r.ok) return failed(r);
    keep({ ...wait, readyAt: r.data.readyAt, emailCodeId: undefined, phoneCodeId: undefined });
    await check();
  }

  async function finish() {
    if (!wait) return;
    setBusy('finish');
    setError(undefined);
    const r = await session.api.post<SignedInData>('/v1/recover/finish', { id: wait.id, secret: wait.secret, deviceName: platform.deviceName(), cookie: platform.kind === 'web', shared });
    setBusy(null);
    if (r.ok) {
      keep(null);
      return onSignedIn(r.data);
    }
    if (r.status === 422) keep(null);
    failed(r);
  }

  const column = (children: ReactNode) => (
    <Page testID="recover">
      <Padded>
        <View style={{ width: '100%', maxWidth: MAX, alignSelf: 'center', gap: space.lg }}>
          {offline ? <Banner tone="info" icon="offline" message={w.t('signIn.needsConnection')} /> : null}
          {error ? <Banner tone="warning" icon="failed" message={error} testID="recover-error" /> : null}
          {notice ? <Banner tone="info" icon="check" message={notice} /> : null}
          {children}
        </View>
      </Padded>
    </Page>
  );

  // A request in progress: codes to type, approvals to wait for, or a time to wait until.
  if (wait) {
    const ready = status?.readyAt && new Date(status.readyAt).getTime() <= Date.now();
    const ended = status?.status === 'cancelled' || status?.status === 'refused' || status?.status === 'done';
    if (wait.method === 'email-and-phone-codes' && wait.emailCodeId) {
      return column(
        <>
          <Text variant="body.primary">{w.t('recover.codesIntro')}</Text>
          <TextField label={w.t('recover.emailCode')} value={emailCode} onChangeText={setEmailCode} inputMode="numeric" autoComplete="one-time-code" testID="recover-email-code" />
          <TextField label={w.t('recover.phoneCode')} value={phoneCode} onChangeText={setPhoneCode} inputMode="numeric" autoComplete="one-time-code" onSubmitEditing={() => void sendCodes()} testID="recover-phone-code" />
          <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth label={w.t('code.continue')} loading={busy === 'codes'} onPress={() => void sendCodes()} testID="recover-codes-go" />
          <Button fullWidth variant="ghost" label={w.t('recover.startAgain')} onPress={() => keep(null)} />
        </>,
      );
    }
    return column(
      <>
        <Text variant="heading.section" accessibilityRole="header">{w.t(`recover.waiting.${wait.method}` as WordKey)}</Text>
        {ended ? (
          <Banner tone="warning" icon="safety" message={w.t('recover.ended')} />
        ) : status?.status === 'waiting-approvals' ? (
          <Text variant="body.primary">{w.t('recover.approvals', { count: String(status.approvals) })}</Text>
        ) : status?.readyAt ? (
          <Text variant="body.primary">{ready ? w.t('recover.readyNow') : w.t('recover.readyAt', { time: w.date(status.readyAt) })}</Text>
        ) : (
          <Text variant="body.primary">{w.t('recover.checking')}</Text>
        )}
        <Text variant="body.secondary" tone="secondary">{w.t('recover.whyWait')}</Text>
        {!ended ? (
          ready ? (
            <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth label={w.t('recover.finish')} loading={busy === 'finish'} onPress={() => void finish()} testID="recover-finish" />
          ) : (
            <Button fullWidth variant="secondary" label={w.t('recover.checkAgain')} onPress={() => { void check(); setNotice(w.t('recover.checked')); }} testID="recover-check" />
          )
        ) : null}
        <Button fullWidth variant="ghost" label={w.t('recover.startAgain')} onPress={() => keep(null)} testID="recover-start-again" />
        {!status ? <Waiting label={w.t('common.loading')} longerLabel={w.t('common.takingLonger')} /> : null}
      </>,
    );
  }

  return column(
    <>
      <Text variant="body.primary">{w.t('recover.intro')}</Text>
      <Choice order={{ fixed: 'pairs' }} layout="list"
        label={w.t('recover.howQuestion')}
        flush
        value={way}
        onChange={(v) => {
          setWay(v);
          setError(undefined);
          if (v === 'other-device') onOtherDevice();
        }}
        testID="recover-way"
        options={[
          { value: 'other-device', label: w.t('recover.way.other-device'), hint: w.t('recover.wayHint.other-device') },
          { value: 'code', label: w.t('recover.way.code'), hint: w.t('recover.wayHint.code') },
          { value: 'passport-friends', label: w.t('recover.way.passport-friends'), hint: w.t('recover.wayHint.passport-friends') },
          { value: 'email-and-phone-codes', label: w.t('recover.way.email-and-phone-codes'), hint: w.t('recover.wayHint.email-and-phone-codes') },
          { value: 'id-check', label: w.t('recover.way.id-check'), hint: w.t('recover.wayHint.id-check') },
        ]}
      />
      <AccountField label={w.t('password.who')} hint={w.t('password.whoHint')} value={who} onChangeText={setWho} testID="recover-who" />
      {way === 'code' ? (
        <>
          <TextField label={w.t('recover.codeLabel')} hint={w.t('recover.codeHint')} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} onSubmitEditing={() => void withCode()} testID="recover-code" />
          <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} fullWidth label={w.t('code.continue')} loading={busy === 'code'} onPress={() => void withCode()} testID="recover-code-go" />
        </>
      ) : way !== 'other-device' ? (
        <Button needs={[needOnline(w, offline ? 'offline' : 'online'), need(!!who.trim(), w.t('device.whoMissing'), 'recover-who', w.t('password.who'))]} fullWidth label={w.t('recover.start')} loading={busy === 'start'} onPress={() => void start()} testID="recover-start" />
      ) : null}
      <Text variant="body.secondary" tone="secondary">{w.t('recover.after')}</Text>
    </>,
  );
}
