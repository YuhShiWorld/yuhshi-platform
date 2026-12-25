/**
 * After someone joins from an invitation: who invited them, their note, and one question asked once, "Tell them I
 * joined". Without that yes the person who invited them learns nothing. Mounted once in the shell.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Flag, PassportArt, Text } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import { forgetInvite, readInvite, type InviteFrom } from '../invite';
import { usePopUp } from '../popups';
import { AppSheet } from './AppSheet';
import { useKeepUpToggle } from './KeepUp';

type Person = { userId: string; displayName: string | null };

export function InviteHost() {
  const { w, session, snap, platform } = useApp();
  const [from, setFrom] = useState<{ code: string; invite: InviteFrom } | null>(null);
  const [person, setPerson] = useState<Person | null>(null);
  const [keeping, setKeeping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const keep = useKeepUpToggle();
  useEffect(() => {
    const code = readInvite(platform.prefs, Date.now());
    if (!code || snap.connection === 'offline') return;
    let live = true;
    void session.api.get<{ invite: InviteFrom }>(`/v1/invites/from/${code}`).then((r) => {
      if (!live) return;
      if (r.ok) setFrom({ code, invite: r.data.invite });
      // Closed, their own, or an older member: nothing to ask. With no connection it is asked again later.
      else if (r.kind !== 'offline' && r.status === 404) forgetInvite(platform.prefs);
    });
    return () => { live = false; };
  }, [platform, session, snap.connection]);
  const mine = usePopUp('invite', from !== null);
  if (!from || !mine) return null;
  const name = from.invite.name ?? w.t('invite.someone');
  const close = () => {
    forgetInvite(platform.prefs);
    setFrom(null);
  };
  const tell = async () => {
    setBusy(true);
    setProblem(null);
    const r = await session.api.post<{ person: Person | null }>(`/v1/invites/from/${from.code}`, {});
    setBusy(false);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('invite.offline') : (r.message ?? w.t('common.somethingWrong')));
    forgetInvite(platform.prefs);
    if (r.data.person) setPerson(r.data.person);
    else close();
  };
  return (
    <AppSheet open title={w.t('invite.from', { name })} onClose={close} testID="invite-sheet">
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
          <PassportArt cover={from.invite.cover} width={96} label={w.t('invite.coverSaid', { cover: w.t(`invite.cover.${from.invite.cover}` as WordKey) })} />
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, gap: space.xs }}>
            {from.invite.note ? <Text variant="body.primary" {...({ dir: 'auto' } as object)} testID="invite-from-note">{from.invite.note}</Text> : null}
            {from.invite.country ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}><Flag code={from.invite.country} size={20} /><Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{w.country(from.invite.country)}</Text></View> : null}
          </View>
        </View>
        {person ? (
          <>
            <Text variant="body.primary" testID="invite-told">{w.t('invite.told', { name })}</Text>
            <Button fullWidth variant="secondary" selected={keeping} icon={keeping ? 'check' : 'add'} label={w.t(keeping ? 'video.rail.keeping' : 'video.rail.keepUp')} accessibilityLabel={w.t(keeping ? 'video.keepingUpName' : 'video.keepUpWith', { name })} onPress={() => { keep.toggle(person.userId, name, !keeping, setKeeping); }} testID="invite-keep" />
            <Button fullWidth label={w.t('invite.done')} onPress={close} testID="invite-start" />
          </>
        ) : (
          <>
            <Text variant="body.secondary" tone="secondary">{w.t('invite.tellHint', { name })}</Text>
            {problem ? <Text variant="body.secondary" accessibilityRole="alert" testID="invite-tell-problem">{problem}</Text> : null}
            <Button fullWidth label={w.t('invite.tell', { name })} loading={busy} onPress={() => void tell()} testID="invite-tell" />
            <Button fullWidth variant="secondary" label={w.t('invite.notNow')} onPress={close} testID="invite-not-now" />
          </>
        )}
      </View>
    </AppSheet>
  );
}
