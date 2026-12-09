import { languageInfo } from '@yuhshi/i18n';
import { Row } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page, Section } from '../components/Chrome';
import { Footer } from '../components/Footer';
import type { Navigate } from './Shell';

export function Settings({ nav }: { nav: Navigate }) {
  const { w, lang, country, lite, snap } = useApp();
  const themeWord = { system: 'display.themeSystem', light: 'display.themeLight', dark: 'display.themeDark' } as const;
  const { prefs } = useApp();
  return (
    <Page testID="settings">
      <Section>
        <Row icon="hue" title={w.t('settings.appearance')} detail={`${w.t(themeWord[prefs.theme])} · ${lite ? w.t('display.liteActive') : w.t('display.liteInactive')}`} onPress={() => nav.open('settings.display')} testID="open-display" />
        <Row icon="translate" title={w.t('settings.language')} detail={[languageInfo(lang).autonym, country ? w.country(country) : null].filter(Boolean).join(' · ')} onPress={() => nav.open('settings.language')} testID="open-language" />
        <Row icon="video" title={w.t('video.settings')} detail={w.t(`video.quality.${prefs.videoQuality}`)} onPress={() => nav.open('settings.video')} testID="open-video-settings" />
        <Row icon="notifications" title={w.t('notifications.settingsTitle')} detail={w.t('notifications.settingsDetail')} onPress={() => nav.open('settings.notifications')} testID="open-notification-settings" />
        <Row icon="safety" title={w.t('safety.title')} detail={w.t('safety.report')} onPress={() => nav.open('settings.safety')} testID="open-safety" />
        <Row icon="lock" title={w.t('settings.security')} onPress={() => nav.open('settings.security')} testID="open-security" />
        <Row icon="storage" title={w.t('settings.storage')} detail={snap.outbox.waiting ? w.tn('sync.waiting', snap.outbox.waiting) : w.t('sync.allSent')} onPress={() => nav.open('settings.storage')} testID="open-storage" />
        <Row icon="leave" title={w.t('settings.signOut')} onPress={() => nav.open('settings.sign-out')} testID="open-sign-out" />
      </Section>
      <Footer />
    </Page>
  );
}
