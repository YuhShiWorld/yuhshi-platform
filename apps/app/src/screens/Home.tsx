/**
 * Home (owner, 2026-12-03): the first button of the bottom bar. YuhShi exchanges, the passport and the Phrasebook are
 * its three sections, each one tap away; they used to be tabs of their own.
 */
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Row } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import type { Navigate } from './Shell';

export function Home({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  return (
    <Page testID="home">
      <Section title={w.t('tabs.yuhshi')} hint={w.t('home.yuhshiHint')}>
        <Padded>
          <View style={{ paddingVertical: space.md }}>
            <Button fullWidth icon="exchange" label={w.t('video.startYuhshi')} onPress={() => nav.open('home.yuhshi')} testID="home-start-yuhshi" />
          </View>
        </Padded>
        <Row icon="exchange" title={w.t('tabs.yuhshi')} onPress={() => nav.open('home.yuhshi')} testID="open-yuhshi" />
      </Section>
      <Section title={w.t('home.passport')} hint={w.t('home.passportHint')}>
        <Row icon="passport" title={w.t('home.passport')} onPress={() => nav.open('home.passport')} testID="open-passport" />
      </Section>
      <Section title={w.t('tabs.phrasebook')} hint={w.t('home.phrasebookHint')}>
        <Row icon="phrasebook" title={w.t('tabs.phrasebook')} onPress={() => nav.open('home.phrasebook')} testID="open-phrasebook" />
      </Section>
    </Page>
  );
}
