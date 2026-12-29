import { Row, handleText, MenuGroup } from '@yuhshi/ui';
import { useApp } from '../context';
import { AssistFace } from '../components/AssistFace';
import { unreadKnown, useUnread } from '../dots';
import { useMyPicture } from '../picture-state';
import { ProfileHeader } from '../components/ProfileHeader';
import { SafeReminder } from '../components/SafeReminder';
import { Page, Padded, Section } from '../components/Chrome';
import { ListsSection } from '../components/Lists';
import type { Navigate } from './Shell';

export function Profile({ nav }: { nav: Navigate }) {
  const { w, snap, prefs } = useApp();
  const me = snap.me;
  const unread = useUnread();
  const { pic } = useMyPicture();
  return (
    <Page testID="profile">
      <Padded>
        <ProfileHeader pic={pic} onCover={() => nav.open('profile.cover')} onPicture={() => nav.open('profile.picture')} />
      </Padded>
      <SafeReminder where="card" onOpen={() => nav.open('settings.security')} />
      {/* All of YuhShi first (owner, 2026-12-23): the same screen as Search. */}
      <Section>
        <Row icon="discover" title={w.t('places.title')} detail={w.t('places.rowHint')} onPress={() => nav.search()} testID="open-all" />
      </Section>
      <Section>
        <MenuGroup>
        <Row icon="photo" title={w.t('picture.row')} detail={w.t('picture.hint')} onPress={() => nav.open('profile.picture')} testID="open-picture" />
        <Row icon="sunrise" title={w.t('cover.row')} detail={w.t('cover.hint')} onPress={() => nav.open('profile.cover')} testID="open-cover" />
        <Row icon="profile" title={w.t('profile.namesRow')} detail={w.t('profile.namesHint')} onPress={() => nav.open('profile.names')} testID="open-names" />
        <Row icon="lock" title={w.t('pmode.title')} detail={w.t('pmode.row')} onPress={() => nav.open('settings.profile-mode')} testID="open-profile-mode" />
        <Row icon="edit" title={w.t('profile.usernameRow')} detail={me?.username ? handleText(me.username) : w.t('profile.noUsername')} onPress={() => nav.open('profile.username')} testID="open-username" />
        {/* Light or dark is one tap from Profile (owner 2026-12-03: "I cannot find where to switch"). */}
        {/* Your videos, now that Watch is the viewer itself (owner, 2026-12-03). */}
        <Row icon="passport" title={w.t('invite.title')} detail={w.t('invite.rowHint')} onPress={() => nav.open('profile.invite')} testID="open-invite" />
        <Row icon="wallet" title={w.t('wallet.title')} detail={w.t('wallet.rowHint')} onPress={() => nav.open('profile.wallet')} testID="open-wallet" />
        <Row icon="notifications" title={w.t('notifications.title')} detail={unread ? w.tn('notifications.unread', unread) : unreadKnown() ? w.t('notifications.allRead') : undefined} onPress={() => nav.open('notifications')} testID="open-notifications-row" />
        <Row icon="video" title={w.t('video.mine')} detail={w.t('video.mineDetail')} onPress={() => nav.open('discover.mine')} testID="open-mine" />
        <Row icon="photo" title={w.t('pf.title')} detail={w.t('places.profile.portfolio')} onPress={() => nav.open('profile.portfolio')} testID="open-portfolio" />
        <Row icon="yuh-pub" title={w.t('replays.screen')} detail={w.t('replays.rowHint')} onPress={() => nav.open('profile.replays')} testID="open-pub-replays" />
        <Row icon="yuh-yarns" title={w.t('yarns.archiveScreen')} detail={w.t('yarns.archiveRowHint')} onPress={() => nav.open('profile.yarns')} testID="open-yarn-archive" />
        <Row leading={<AssistFace size={24} />} title={w.t('assist.name')} detail={w.t('assist.rowHint')} onPress={() => nav.open('profile.assist')} testID="open-assist" />
        <Row icon="hue" title={w.t('settings.appearance')} detail={w.t(({ system: 'display.themeSystem', light: 'display.themeLight', dark: 'display.themeDark' } as const)[prefs.theme])} onPress={() => nav.open('settings.display')} testID="open-appearance" />
        <Row icon="settings" title={w.t('profile.settings')} detail={w.t('profile.settingsHint')} onPress={() => nav.open('settings')} testID="open-settings" />
        </MenuGroup>
      </Section>
      {/* Your lists (owner, 2026-12-17): Watch later, Favourites and your own, each public or private. */}
      {me ? <ListsSection userId={me.userId} mine onPlay={() => nav.open('tab.discover')} testID="profile-lists" /> : null}
    </Page>
  );
}
