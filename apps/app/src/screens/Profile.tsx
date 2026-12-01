import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Avatar, PersonName, Row } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page, Padded, Section } from '../components/Chrome';
import type { Navigate } from './Shell';

export function Profile({ nav }: { nav: Navigate }) {
  const { w, snap } = useApp();
  const me = snap.me;
  return (
    <Page testID="profile">
      <Padded>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
          <Avatar name={me?.displayName ?? me?.username ?? '?'} size={72} />
          <PersonName displayName={me?.displayName ?? null} username={me?.username ?? null} fallback={w.t('profile.noName')} size="section" />
        </View>
      </Padded>
      <Section>
        <Row icon="profile" title={w.t('profile.namesRow')} detail={w.t('profile.namesHint')} onPress={() => nav.open('profile.names')} testID="open-names" />
        <Row icon="edit" title={w.t('profile.usernameRow')} detail={me?.username ? `@${me.username}` : w.t('profile.noUsername')} onPress={() => nav.open('profile.username')} testID="open-username" />
        <Row icon="settings" title={w.t('profile.settings')} detail={w.t('profile.settingsHint')} onPress={() => nav.open('settings')} testID="open-settings" />
      </Section>
    </Page>
  );
}
