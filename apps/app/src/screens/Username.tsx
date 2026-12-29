/**
 * Choose or change your username (Username and Handle Framework): the one handle box, checked on the device as you
 * type with the shared rules, then with YuhShi for names already taken, with one reason and three suggestions.
 */
import { need, needChange, needOnline } from '../needs';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { checkUsername } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { space } from '@yuhshi/tokens';
import { Banner, Button, HandleField, Text, type HandleStatus } from '@yuhshi/ui';
import { useApp } from '../context';
import { edits } from '@yuhshi/registers/edits';
import { Padded, Page } from '../components/Chrome';
import type { Navigate } from './Shell';

const CHECK_AFTER_MS = 400;

export function Username({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const current = snap.me?.username ?? null;
  const [value, setValue] = useState(current ?? '');
  const [status, setStatus] = useState<HandleStatus>({ state: 'idle' });
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);
  const offline = snap.connection === 'offline';

  // A new word in the box clears the last message; saving (which changes `current`) keeps "Your username is …" on screen.
  useEffect(() => setNotice(null), [value]);
  useEffect(() => {
    if (!value) return setStatus({ state: 'idle' });
    if (value === current) return setStatus({ state: 'free', message: w.t('username.current') });
    const local = checkUsername(value);
    if (!local.ok) return setStatus({ state: 'problem', message: w.t(`handle.reason.${local.reason}` as WordKey) });
    if (offline) return setStatus({ state: 'idle' });
    setStatus({ state: 'checking', message: w.t('username.checking') });
    const n = ++asked.current;
    const t = setTimeout(async () => {
      const r = await session.api.get<{ free: boolean; reason?: string; suggestions?: string[]; username?: string }>(`/v1/usernames/check?name=${encodeURIComponent(value)}`);
      if (n !== asked.current) return;
      if (!r.ok) return setStatus({ state: 'idle' });
      if (r.data.free) return setStatus({ state: 'free', message: w.t('username.free', { username: r.data.username ?? value }) });
      const key = `handle.reason.${r.data.reason ?? 'notAllowed'}` as WordKey;
      setStatus({ state: 'problem', message: w.t(key), suggestions: r.data.suggestions ?? [] });
    }, CHECK_AFTER_MS);
    return () => clearTimeout(t);
  }, [value, current, offline, session, w]);

  const changes = snap.me?.changes ?? null;
  async function undo() {
    setBusy(true);
    const r = await session.api.post<{ username: string }>('/v1/usernames/undo');
    setBusy(false);
    if (r.ok) {
      setValue(r.data.username);
      setNotice({ tone: 'success', text: w.t('edits.usernameUndone', { username: r.data.username }) });
      await session.refreshMe();
      return;
    }
    setNotice({ tone: 'warning', text: r.message ?? w.t('common.somethingWrong') });
  }

  async function save() {
    setBusy(true);
    const r = await session.api.post<{ username: string }>('/v1/usernames', { username: value });
    setBusy(false);
    if (r.ok) {
      setNotice({ tone: 'success', text: w.t('username.saved', { username: r.data.username }) });
      await session.refreshMe();
      return;
    }
    setNotice({ tone: 'warning', text: r.kind === 'offline' ? w.t('signIn.needsConnection') : r.message ?? w.t('common.somethingWrong') });
  }

  return (
    <Page testID="username">
      <Padded>
        <View style={{ gap: space.lg }}>
          <HandleField
            label={w.t('username.label')}
            hint={w.t('username.hint')}
            value={value}
            onChangeText={setValue}
            status={status}
            suggestionsLabel={w.t('username.suggestions')}
            onSubmitEditing={() => status.state === 'free' && value !== current && void save()}
          />
          <Text variant="meta.footnote" tone="secondary" testID="username-rule">
            {changes?.usernameFree
              ? w.t('edits.usernameFree', { days: edits.names.newMemberFreeUsernameDays })
              : changes?.usernameNext
                ? w.t('edits.usernameNext', { date: w.date(changes.usernameNext) })
                : w.t('username.changeRule')}
          </Text>
          {changes?.usernameUndo ? (
            <Banner
              tone="info"
              icon="undo"
              message={w.t('edits.usernameUndo', { username: changes.usernameUndo.from })}
              action={{ label: w.t('edits.usernameUndoButton'), onPress: () => void undo() }}
              testID="username-undo"
            />
          ) : null}
          {notice ? <Banner tone={notice.tone} icon={notice.tone === 'success' ? 'check' : 'failed'} message={notice.text} testID="username-notice" /> : null}
          {offline ? <Banner tone="info" icon="offline" message={w.t('signIn.needsConnection')} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <Button label={w.t('username.save')} onPress={() => void save()} loading={busy} disabled={Boolean(changes?.usernameNext && !changes.usernameFree)} needs={[needOnline(w, offline ? 'offline' : 'online'), needChange(w, value !== current), value !== current && need(status.state === 'free', w.t('need.username'))]} testID="save-username" />
            <Button label={w.t('common.back')} variant="ghost" onPress={nav.back} />
          </View>
        </View>
      </Padded>
    </Page>
  );
}
