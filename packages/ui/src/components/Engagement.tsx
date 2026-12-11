/**
 * Public engagement levels (registers/video.v1.json engagement; owner, 2026-12-11): what everyone sees in place of a
 * number. A word for YuhLike, YuhComment and YuhDate, growing stronger over five levels, and a glossy mineral for
 * YuhViews, from Stone to Diamond. Both describe one video's reach, never a person's worth. The word or the mineral's
 * name is always written out and read aloud ("YuhViews: Gold"); the mineral drawing itself is decorative.
 * Nothing moves, so reduced motion needs nothing extra.
 */
import { Platform, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { iconSize, radius, space, textSafe, type ColorTheme } from '@yuhshi/tokens';
import { isMineral, mineralSvg } from '@yuhshi/icons/src/minerals/index';
import { useTheme } from '../theme';
import { Text } from './Text';

export interface MineralProps {
  /** A mineral id from the register: stone, iron ... diamond. */
  id: string;
  /** Width and height in px/dp; default 24. */
  size?: number;
  testID?: string;
}

/** A YuhViews mineral, full colour. Decorative: say its name beside it. */
export function Mineral({ id, size = iconSize.md, testID }: MineralProps) {
  const svg = isMineral(id) ? mineralSvg(id) : null;
  if (!svg) return null;
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }} testID={testID}>
      <SvgXml xml={svg} width="100%" height="100%" />
    </View>
  );
}

/** A system's colours: `bright` for tints and glows, `text` for its words, `solid` for the strongest level's fill. */
export type EngagementTint = { bright: string; text: string; solid: string };
export type EngagementRole = 'pulse' | 'human' | 'horizon' | 'orbit';

/**
 * pulse for YuhLike, human for YuhComment, horizon for YuhDate, orbit for YuhViews. The strongest level is a solid
 * pill in the text-safe shade (white words on it at 4.5:1 in both themes, so no word is ever hard to read).
 */
export function engagementTint(colors: ColorTheme, role: EngagementRole): EngagementTint {
  const fill = role === 'human' ? colors.connection : colors[role];
  return { bright: fill.bright, text: fill.text, solid: textSafe.light[role] };
}

export interface EngagementWordProps {
  /** The word, already in the reader's language. */
  word: string;
  /** 1 to 5: how strong the word is. */
  level: number;
  /** The system's colour: pulse for YuhLike, human for YuhComment, horizon for YuhDate. */
  tint: EngagementTint;
  /** Over the video's dark glass (the reaction panel). */
  onDark?: boolean;
  testID?: string;
}

/** Hex colour with an alpha, for the tinted pills (13% at level 3, 22% at level 4). */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return hex;
  return `#${h}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`;
}

/** The style each level gets: grey, then tinted words, then a pill that fills in, and at 5 a solid glowing pill. */
export function wordStyle(level: number, tint: EngagementTint, grey: string, onDark = false) {
  const text = onDark ? '#FFFFFF' : tint.text;
  if (level >= 5) return { color: '#FFFFFF', weight: '700' as const, background: tint.solid, border: tint.solid, glow: tint.bright, pill: true };
  if (level === 4) return { color: text, weight: '700' as const, background: withAlpha(tint.bright, 0.22), border: onDark ? withAlpha('#FFFFFF', 0.55) : tint.text, glow: null, pill: true };
  if (level === 3) return { color: text, weight: '700' as const, background: withAlpha(tint.bright, 0.13), border: 'transparent', glow: null, pill: true };
  if (level === 2) return { color: text, weight: '600' as const, background: 'transparent', border: 'transparent', glow: null, pill: false };
  return { color: onDark ? withAlpha('#FFFFFF', 0.8) : grey, weight: '500' as const, background: 'transparent', border: 'transparent', glow: null, pill: false };
}

/** One engagement word, styled by its level. The level is never said aloud as a number. */
export function EngagementWord({ word, level, tint, onDark, testID }: EngagementWordProps) {
  const { colors } = useTheme();
  const s = wordStyle(level, tint, colors.text.secondary, onDark);
  const glow = s.glow
    ? Platform.OS === 'web'
      ? ({ boxShadow: `0px 0px 10px ${withAlpha(s.glow, 0.55)}` } as object)
      : { shadowColor: s.glow, shadowOpacity: 0.55, shadowRadius: 8, shadowOffset: { width: 0, height: 0 }, elevation: 3 }
    : null;
  return (
    <View
      style={[
        { alignSelf: 'center', maxWidth: '100%', borderRadius: radius.full, borderWidth: s.pill ? 1 : 0, borderColor: s.border, backgroundColor: s.background, paddingHorizontal: s.pill ? space.sm : 0, paddingVertical: s.pill ? space.xxs : 0 },
        glow,
      ]}
      testID={testID}
    >
      <Text variant="meta.footnote" align="center" color={s.color} style={{ fontWeight: s.weight }}>{word}</Text>
    </View>
  );
}
