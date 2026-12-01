/**
 * Your names (L19): the real name, private to its owner and used only where law or payments require it, and the
 * name people see. Checked on the device first with the same rules as the server, then saved by Yuhshi.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { checkDisplayName, checkRealName } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Skeleton, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page } from '../components/Chrome';
import type { Navigate } from './Shell';

export function Names({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [loaded, setLoaded] = useState(false);
  const [real, setReal] = useState('');
  const [display, setDisplay] = useState('');
  const [errors, setErrors] = useState<{ real?: string; display?: string }>({});
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const offline = snap.connection === 'offline';

  useEffect(() => {
    void session.api.get<{ realName: string | null; displayName: string | null }>('/v1/me/names').then((r) => {
      if (r.ok) {
        setReal(r.data.realName ?? '');
        setDisplay(r.data.displayName ?? '');
      }
      setLoaded(true);
    });
  }, [session]);

  async function save() {
    const r = checkRealName(real);
    const d = checkDisplayName(display);
    const next = { ...(r.ok ? {} : { real: w.t(`names.reason.${r.reason}` as WordKey) }), ...(d.ok ? {} : { display: w.t(`names.reason.${d.reason}` as WordKey) }) };
    setErrors(next);
    setNotice(null);
    if (next.real || next.display) return;
    setBusy(true);
    const res = await session.api.post('/v1/me/names', { realName: real, displayName: display });
    setBusy(false);
    if (res.ok) {
      setNotice({ tone: 'success', text: w.t('names.saved') });
      await session.refreshMe();
      return;
    }
    setNotice({ tone: 'warning', text: res.kind === 'offline' ? w.t('signIn.needsConnection') : res.message ?? w.t('common.somethingWrong') });
  }

  return (
    <Page testID="names">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('names.intro')}</Text>
      </Padded>
      {!loaded ? (
        <Skeleton shape="form" rows={2} />
      ) : (
        <Padded>
          <View style={{ gap: space.lg }}>
            <TextField label={w.t('names.realName')} hint={w.t('names.realNameHint')} error={errors.real} value={real} onChangeText={setReal} autoComplete="name" testID="real-name" />
            <TextField label={w.t('names.displayName')} hint={w.t('names.displayNameHint')} error={errors.display} value={display} onChangeText={setDisplay} autoComplete="nickname" testID="display-name" />
            <Text variant="meta.footnote" tone="secondary">{w.t('names.changeRule')}</Text>
            {notice ? <Banner tone={notice.tone} icon={notice.tone === 'success' ? 'check' : 'failed'} message={notice.text} testID="names-notice" /> : null}
            {offline ? <Banner tone="info" icon="offline" message={w.t('signIn.needsConnection')} /> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              <Button label={w.t('names.save')} onPress={() => void save()} loading={busy} disabled={offline} testID="save-names" />
              <Button label={w.t('common.back')} variant="ghost" onPress={nav.back} />
            </View>
          </View>
        </Padded>
      )}
    </Page>
  );
}
