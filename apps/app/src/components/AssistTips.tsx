/**
 * Tips from YuhAssist in a new YuhChat: three ideas for a first message, made on the phone. A tap puts the words in the
 * box, ready to change; nothing is ever sent by itself. One tap turns the tips off.
 */
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { chatStarters } from '@yuhshi/registers/assist';
import { space } from '@yuhshi/tokens';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { useAssistTips } from '../assist';

export function ChatStarters({ userId, onUse, onOff }: { userId: string; onUse: (words: string) => void; onOff: () => void }) {
  const { w } = useApp();
  const tips = useAssistTips();
  if (!tips.on) return null;
  return (
    <View style={{ gap: space.sm, alignItems: 'center' }} testID="chat-tips">
      <Text variant="meta.footnote" tone="secondary" align="center">{w.t('assist.tipsMade')}</Text>
      {chatStarters(userId).map((id) => {
        const words = w.t(`assist.start.${id}` as WordKey);
        return <View key={id} style={{ alignItems: 'center' }}><Button size="sm" variant="secondary" label={words} accessibilityHint={w.t('assist.use')} onPress={() => onUse(words)} testID={`chat-tip-${id}`} /></View>;
      })}
      <View style={{ alignItems: 'center' }}><Button size="sm" variant="ghost" label={w.t('assist.tipsOff')} onPress={() => { tips.set(false); onOff(); }} testID="chat-tips-off" /></View>
    </View>
  );
}
