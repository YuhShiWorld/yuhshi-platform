import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Avatar, Row, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page, Padded, Section } from '../components/Chrome';
import type { Navigate } from './Shell';

export function Profile({ nav }: { nav: Navigate }) {
  const { w, snap } = useApp();
  const me = snap.me;
  const name = me?.displayName ?? null;
  return (
    <Page testID="profile">
      <Padded>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
          <Avatar name={name ?? me?.username ?? '?'} size={72} />
          <View style={{ flex: 1, gap: space.xxs }}>
            <Text variant="heading.section">{name ?? w.t('profile.noName')}</Text>
            <Text variant="body.secondary" tone="secondary">{me?.username ? w.t('profile.username', { username: me.username }) : w.t('profile.noUsername')}</Text>
          </View>
        </View>
      </Padded>
      <Section>
        <Row icon="settings" title={w.t('profile.settings')} detail={w.t('profile.settingsHint')} onPress={() => nav.open('settings')} testID="open-settings" />
      </Section>
    </Page>
  );
}
