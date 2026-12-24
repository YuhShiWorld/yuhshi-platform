/** "Paid partnership with Adom Foods" (registers/campaign.v1.json): on everything a business paid for, wherever the video is. */
import type { StyleProp, TextStyle } from 'react-native';
import { Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { isolate } from '../text-breaks';

export function PaidLabel({ brand, color, style }: { brand: string; /** Over a video: its own ink and shadow. */ color?: string; style?: StyleProp<TextStyle> }) {
  const { w } = useApp();
  return <Text variant="meta.footnote" {...(color ? { color } : {})} style={[{ fontWeight: '700' }, style]} testID="paid-label">{w.t('camp.paidLabel', { brand: isolate(brand) })}</Text>;
}
