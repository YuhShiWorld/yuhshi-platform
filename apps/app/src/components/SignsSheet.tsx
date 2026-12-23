/** What each message sign means, and who sees yours (registers/chat.v1.json signs). Opened by tapping any sign. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { chat as C } from '@yuhshi/registers/chat';
import { parts, space } from '@yuhshi/tokens';
import { Avatar, Bridge, Check, DoingRing, NewSpark, Skeleton, Text, threadHue } from '@yuhshi/ui';
import { useApp } from '../context';
import { doingWords, signWords, useSignChoices, type ChatDoing, type SignState } from '../chat-signs';
import { AppSheet } from './AppSheet';
import { Section } from './Chrome';

const S = parts.signs;
function Line({ left, title, detail }: { left: ReactNode; title: string; detail?: string }) {
  return (
    <View accessible accessibilityLabel={[title, detail].filter(Boolean).join('. ')} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }}>
      <View style={{ width: S.sheet, alignItems: 'center' }}>{left}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="body.primary" {...(detail ? { style: { fontWeight: '600' as const } } : {})}>{title}</Text>
        {detail ? <Text variant="body.secondary" tone="secondary">{detail}</Text> : null}
      </View>
    </View>
  );
}

export function SignsSheet({ open, onClose, name, userId }: { open: boolean; onClose: () => void; name: string; userId: string }) {
  const { w, snap } = useApp();
  const { choices, set } = useSignChoices(open);
  const [failed, setFailed] = useState(false);
  const change = async (c: Parameters<typeof set>[0]) => setFailed(!(await set(c)));
  const hue = threadHue(userId);
  return (
    <AppSheet open={open} title={w.t('sign.title')} onClose={onClose} testID="signs-sheet">
      <Section title={w.t('sign.choice')} hint={w.t('sign.choiceHint')}>
        {choices ? (
          <>
            <Check label={w.t('sign.shareRead')} hint={w.t('sign.shareReadHint')} checked={choices.read} onChange={(read) => void change({ read })} testID="sign-share-read" />
            <Check label={w.t('sign.shareDoing')} hint={w.t('sign.shareDoingHint')} checked={choices.doing} onChange={(doing) => void change({ doing })} testID="sign-share-doing" />
          </>
        ) : snap.connection === 'offline' ? <Line left={null} title={w.t('video.needsConnection')} /> : <Skeleton shape="list" rows={2} />}
        {failed ? <View style={{ padding: space.md }}><Text variant="body.secondary" accessibilityLiveRegion="polite" testID="sign-failed">{w.t('video.needsConnection')}</Text></View> : null}
      </Section>
      <Section title={w.t('sign.youAndThem')} hint={w.t('sign.youAndThemHint')}>
        {(C.signs.states as SignState[]).map((s) => <Line key={s} left={<Bridge state={s} size={S.sheet} hue={hue} />} title={signWords(w, s)} detail={w.t(`sign.${s}Hint` as WordKey)} />)}
        <Line left={<NewSpark size={S.sheet / 2} />} title={w.t('chat.new')} detail={w.t('sign.newHint')} />
      </Section>
      <Section title={w.t('sign.rightNow')}>
        {(C.signs.doing as ChatDoing[]).map((d) => <Line key={d} left={<DoingRing hue={hue} recording={d === 'video'}><Avatar name={name} size={S.face as never} hue={hue} /></DoingRing>} title={doingWords(w, d, name)} />)}
      </Section>
    </AppSheet>
  );
}
