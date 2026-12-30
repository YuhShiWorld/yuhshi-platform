import { useState } from 'react';
import { languageInfo } from '@yuhshi/i18n';
import { isLive, ORIGIN, siteFolder } from '@yuhshi/registers';
import { Row, MenuGroup } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page, Section } from '../components/Chrome';
import { AssistFace } from '../components/AssistFace';
import { SupportFace } from '../components/SupportFace';
import { SignsSheet } from '../components/SignsSheet';
import { openInstall, useInstallWay } from '../components/InstallHost';
import { Footer } from '../components/Footer';
import type { Navigate } from './Shell';

export function Settings({ nav }: { nav: Navigate }) {
  const { w, lang, country, lite, snap, platform } = useApp();
  const themeWord = { system: 'display.themeSystem', light: 'display.themeLight', dark: 'display.themeDark' } as const;
  const { prefs } = useApp();
  const [signs, setSigns] = useState(false);
  const way = useInstallWay();
  return (
    <Page testID="settings">
      <Section>
        <MenuGroup>
        <Row icon="hue" title={w.t('settings.appearance')} detail={`${w.t(themeWord[prefs.theme])} · ${lite ? w.t('display.liteActive') : w.t('display.liteInactive')}`} onPress={() => nav.open('settings.display')} testID="open-display" />
        <Row icon="translate" title={w.t('settings.language')} detail={[languageInfo(lang).autonym, country ? w.country(country) : null].filter(Boolean).join(' · ')} onPress={() => nav.open('settings.language')} testID="open-language" />
        <Row icon="video" title={w.t('video.settings')} detail={w.t(`video.quality.${prefs.videoQuality}`)} onPress={() => nav.open('settings.video')} testID="open-video-settings" />
        <Row icon="notifications" title={w.t('notifications.settingsTitle')} detail={w.t('notifications.settingsDetail')} onPress={() => nav.open('settings.notifications')} testID="open-notification-settings" />
        <Row icon="send" title={w.t('emails.title')} detail={w.t('emails.row')} onPress={() => nav.open('settings.emails')} testID="open-emails" />
        <Row icon="settings" title={w.t('perm.title')} detail={w.t('perm.row')} onPress={() => nav.open('settings.permissions')} testID="open-permissions" />
        <Row icon="exchange" title={w.t('newPhone.title')} detail={w.t('newPhone.row')} onPress={() => nav.open('settings.new-phone')} testID="open-new-phone" />
        <Row icon="saved-locally" title={w.t('here.title')} detail={w.t('here.row')} onPress={() => nav.open('settings.this-device')} testID="open-this-device" />
        {platform.kind === 'web' ? <Row icon="download" title={w.t(way === 'here' ? 'install.rowOn' : way === 'inside' ? 'inside.title' : 'install.row')} onPress={openInstall} testID="open-install" /> : null}
        <Row icon="safety" title={w.t('safety.title')} detail={w.t('safety.report')} onPress={() => nav.open('settings.safety')} testID="open-safety" />
        <Row icon="lock" title={w.t('settings.security')} onPress={() => nav.open('settings.security')} testID="open-security" />
        <Row icon="storage" title={w.t('settings.storage')} detail={snap.outbox.waiting ? w.tn('sync.waiting', snap.outbox.waiting) : w.t('sync.allSent')} onPress={() => nav.open('settings.storage')} testID="open-storage" />
        {/* YuhBlog (B25): YuhShi's own news, shown once its address is live; opens on yuhshi.com in the person's language. */}
        {isLive('blog') ? <Row icon="yuh-blog" title="YuhBlog" detail={w.t('settings.blogDetail')} onPress={() => platform.location.open(`${ORIGIN}${siteFolder(lang)}/blog`)} testID="open-blog" /> : null}
        <Row leading={<AssistFace size={24} />} title={w.t('assist.name')} detail={w.t('assist.rowHint')} onPress={() => nav.open('profile.assist')} testID="open-assist" />
        <Row icon="link" title={w.t('store.connected')} detail={w.t('settings.appsDetail')} onPress={() => nav.open('settings.apps')} testID="open-apps" />
        <Row icon="profile" title={w.t('pmode.title')} detail={w.t('pmode.row')} onPress={() => nav.open('settings.profile-mode')} testID="open-profile-mode" />
        <Row icon="keyboard" title={w.t('basicPhone.title')} detail={w.t('basicPhone.row')} onPress={() => nav.open('settings.basic-phone')} testID="open-basic-phone" />
        <Row icon="yuh-letter" title={w.t('letter.title')} detail={w.t('settings.letterDetail')} onPress={() => nav.open('profile.letter')} testID="open-letter" />
        <Row icon="delivered" title={w.t('sign.title')} detail={w.t('settings.signsDetail')} onPress={() => setSigns(true)} testID="open-signs" />
        <Row icon="yuh-pass" title={w.t('plans.title')} detail={w.t('settings.plansDetail')} onPress={() => nav.open('profile.plans')} testID="open-plans" />
        <Row icon="yuh-feedback" title={w.t('yuhFeedback.title')} detail={w.t('yuhFeedback.settingsDetail')} onPress={() => nav.open('settings.feedback')} testID="open-feedback" />
        <Row leading={<SupportFace size={24} />} title={w.t('support.name')} detail={w.t('support.intro')} onPress={() => nav.open('profile.support')} testID="open-support" />
        <Row icon="download" title={w.t('leave.download.title')} onPress={() => nav.open('settings.my-data')} testID="open-my-data" />
        <Row icon="delete" danger title={w.t('leave.title')} onPress={() => nav.open('settings.leave')} testID="open-leave" />
        <Row icon="leave" leaving title={w.t('settings.signOut')} onPress={() => nav.open('settings.sign-out')} testID="open-sign-out" />
        </MenuGroup>
      </Section>
      {/* Message signs: what each means, and the two choices (rule "signs"). */}
      <SignsSheet open={signs} onClose={() => setSigns(false)} name={w.t('video.someone')} userId={snap.me?.userId ?? ''} />
      <Footer />
    </Page>
  );
}
