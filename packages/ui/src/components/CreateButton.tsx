/**
 * The ＋ create button (NEW UPDATE, owner 2026-12-18: "more colorful just like that of TikTok but using YuhShi
 * colors"): one tile in YuhShi Spirit with a bold white ＋, a YuhShi Human edge peeking out on the start and a YuhShi
 * Pulse edge on the end (parts.createButton). A brand mark, so it is never mirrored in right-to-left languages. On a
 * press the edges slide in behind the centre for a moment (motion.fast); with reduced motion nothing moves.
 */
import { Platform, View } from 'react-native';
import { brand, neutral, parts, space } from '@yuhshi/tokens';
import { useReducedMotion } from '../motion';
import { moveCss } from '../motion';
import { Icon } from './Icon';

export function CreateMark({ pressed = false, width, height }: { pressed?: boolean; width: number; height: number }) {
  const reduced = useReducedMotion();
  const c = parts.createButton;
  const shift = pressed && !reduced ? 0 : c.edge;
  const layer = (color: string, x: number) => ({
    position: 'absolute' as const,
    top: 0,
    bottom: 0,
    left: c.edge + x,
    right: c.edge - x,
    borderRadius: c.radius,
    backgroundColor: color,
    ...(Platform.OS === 'web' && !reduced ? ({ transition: `left ${moveCss('small')}, right ${moveCss('small')}` } as object) : {}),
  });
  return (
    // Laid out left to right always: the colours stay where they are in Arabic too.
    <View style={{ width, height, direction: 'ltr' } as object} testID="create-mark">
      <View style={layer(brand.human, -shift)} />
      <View style={layer(brand.pulse, shift)} />
      <View style={[layer(brand.spirit, 0), { alignItems: 'center', justifyContent: 'center' }]}>
        <Icon name="add" size={Math.min(c.icon, width - c.edge * 2 - space.xxs)} color={neutral.white} bold />
      </View>
    </View>
  );
}
