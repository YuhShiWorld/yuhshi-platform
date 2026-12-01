import { Pressable, View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Avatar, PersonName, Row } from '@yuhshi/ui';
import { useApp } from '../context';
import { useMyAvatarPicture, useMyPicture } from '../picture-state';
import { Page, Padded, Section } from '../components/Chrome';
import type { Navigate } from './Shell';

export function Profile({ nav }: { nav: Navigate }) {
  const { w, snap, lite } = useApp();
  const me = snap.me;
  const { pic } = useMyPicture();
  const picture = useMyAvatarPicture(pic);
  return (
    <Page testID="profile">
      <Padded>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.lg }}>
          <Pressable accessibilityRole="button" accessibilityLabel={w.t('picture.title')} accessibilityHint={w.t('picture.hint')} onPress={() => nav.open('profile.picture')} testID="profile-avatar" style={{ borderRadius: 36 }}>
            <Avatar name={me?.displayName ?? me?.username ?? '?'} size={72} picture={picture} lite={lite} />
          </Pressable>
          {/* At large text the name moves under the picture instead of breaking mid-word. */}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, minWidth: 0 }}>
          <PersonName displayName={me?.displayName ?? null} username={me?.username ?? null} fallback={w.t('profile.noName')} size="section" />
          </View>
        </View>
      </Padded>
      <Section>
        <Row icon="photo" title={w.t('picture.row')} detail={w.t('picture.hint')} onPress={() => nav.open('profile.picture')} testID="open-picture" />
        <Row icon="profile" title={w.t('profile.namesRow')} detail={w.t('profile.namesHint')} onPress={() => nav.open('profile.names')} testID="open-names" />
        <Row icon="edit" title={w.t('profile.usernameRow')} detail={me?.username ? `@${me.username}` : w.t('profile.noUsername')} onPress={() => nav.open('profile.username')} testID="open-username" />
        <Row icon="settings" title={w.t('profile.settings')} detail={w.t('profile.settingsHint')} onPress={() => nav.open('settings')} testID="open-settings" />
      </Section>
    </Page>
  );
}
