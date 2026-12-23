/**
 * Pass-through screens (owner, 2026-12-11: "Use same clean pass through menu format as that of the YuhGlint screen ...
 * This clean pass through design should be the standard for YuhHop, YuhPub, YuhGo and G-YuhGo etc."): one set of parts
 * for every full-screen picture, so the ＋ camera and every call look and work the same.
 *
 * - The picture fills the screen and the menus sit straight on it, inside `OnVideo` (white ink, dark glass, in both
 *   themes), with soft scrims top and bottom (`PassThroughScrims`) instead of boxes or bars.
 * - Top: a bare close at the start (`RailButton`), then `PassThroughBar`'s pills: the dark glass pill with an icon and a
 *   word (`PassThroughPill`: Add sound, the person you are with, Keep up).
 * - Bottom: glass tiles with the word under them (`PassThroughTile`: Upload, Drafts, Report, Phrases, Next), never
 *   light circles with words on chips. Every tile is the same plain glass; the main one (Next) only has its word bold
 *   and a step larger (`parts.mainAction`), never a colour or another shape.
 *
 * Values only from `parts.passThrough` (one styling rule).
 */
import { floatClearFor } from './FloatingPlayer';
import type { ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { iconSize, parts, space, touchTarget, typography } from '@yuhshi/tokens';
import { useCinema } from '../theme';
import { useSpacing } from '../spacing';
import { pressStyle, useReducedMotion } from '../motion';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

const P = parts.passThrough;

/** The dark glass pill itself (Add sound's shape): words always readable over any picture. Holds anything. */
export function GlassPill({ children, style, testID }: { children: ReactNode; style?: object; testID?: string }) {
  const cinema = useCinema();
  return (
    <View
      testID={testID}
      style={[
        { borderRadius: P.pillRadius, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder, paddingHorizontal: P.pillPaddingInline, paddingVertical: P.pillPaddingBlock, flexDirection: 'row', alignItems: 'center', gap: P.pillGap, maxWidth: '100%' },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export type PassThroughPillProps = {
  /** The symbol before the word (Add sound's note, Keep up's plus or tick). */
  icon?: IconName;
  /** Drawn before the word instead of an icon (the person's flag). */
  leading?: ReactNode;
  label: string;
  /** A softer second part on the same line (the person's country). Dropped where there is little room. */
  detail?: string;
  /** Read out instead of the words shown. */
  accessibilityLabel?: string;
  /** Without it the pill only shows something (no button). */
  onPress?: () => void;
  selected?: boolean;
  /** Little room (small phones, large text): the icon alone, with no glass; the word is still read out. */
  compactIcon?: boolean;
  /** Bold words: Keep up, the one thing over a video that keeps its pill (NEW UPDATE, owner 2026-12-18). */
  bold?: boolean;
  testID?: string;
};

/** A pill on the picture: Add sound, the person you are with, Keep up. A full touch target round it. */
export function PassThroughPill({ icon, leading, label, detail, accessibilityLabel, onPress, selected = false, compactIcon = false, bold = false, testID }: PassThroughPillProps) {
  const cinema = useCinema();
  const reduced = useReducedMotion();
  const { compact } = useSpacing();
  const iconOnly = compact && compactIcon && Boolean(icon);
  const words = (
    <Text variant="label.control" color={cinema.ink} style={{ flexShrink: 1, fontWeight: bold ? '700' : undefined }}>
      {label}
      {detail && !compact ? <Text variant="label.control" color={cinema.inkSoft}>{`  ${detail}`}</Text> : null}
    </Text>
  );
  const body = iconOnly ? (
    <View style={Platform.OS === 'web' ? ({ filter: parts.rail.iconShadow } as object) : null}>
      <Icon name={icon!} color={cinema.ink} />
    </View>
  ) : (
    <GlassPill>
      {leading ?? (icon ? <Icon name={icon} size={iconSize.sm} color={cinema.ink} /> : null)}
      {words}
    </GlassPill>
  );
  const said = accessibilityLabel ?? (detail ? `${label}, ${detail}` : label);
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={said} style={{ minHeight: P.barMinHeight, justifyContent: 'center', maxWidth: '100%', flexShrink: 1 }} testID={testID}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said}
      accessibilityState={{ selected }}
      aria-selected={selected}
      onPress={onPress}
      testID={testID}
      {...(Platform.OS === 'web' && iconOnly ? ({ title: said } as object) : {})}
      style={({ pressed }) => ({ minHeight: P.barMinHeight, minWidth: touchTarget.min, justifyContent: 'center', alignItems: 'center', maxWidth: '100%', flexShrink: 1, opacity: pressed ? 0.8 : 1, ...pressStyle(pressed, reduced) })}
    >
      {body}
    </Pressable>
  );
}

/**
 * A glass tile with its word under it (Upload, Drafts, Report, Phrases, Next). Every tile is the same plain glass, Next
 * included (owner, 2026-12-11: "Why that botton at bottom right colored? It should be same like the others"). The
 * screen's one main action (`main`: Next) keeps that glass and only has its word bold and a step larger, like YuhShi in
 * the ＋ camera's mode row (owner, 2026-12-11: "since it is the main botton, make it bold like the YuhShi button under
 * +"; values in `parts.mainAction`). Every word keeps room for the larger line, so the glass squares stay level.
 */
/**
 * A glass tile with its word under it. With `compactIcon`, where there is little room (below the compact width: small
 * phones, browser zoom, very large text) the tile shows its icon alone, like PassThroughPill's; the word is still read out.
 */
export function PassThroughTile({ icon, label, onPress, main = false, accessibilityLabel, compactIcon = false, testID }: { icon: IconName; label: string; onPress: () => void; main?: boolean; accessibilityLabel?: string; compactIcon?: boolean; testID?: string }) {
  const cinema = useCinema();
  const reduced = useReducedMotion();
  const { compact } = useSpacing();
  const iconOnly = compactIcon && compact;
  const word = main ? MAIN_WORD : 'meta.footnote';
  return (
    <Pressable
      {...floatClearFor(icon)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      testID={testID}
      {...(Platform.OS === 'web' && iconOnly ? ({ title: accessibilityLabel ?? label } as object) : {})}
      style={({ pressed }) => ({ alignItems: 'center', gap: space.xxs, minWidth: touchTarget.min, maxWidth: '100%', opacity: pressed ? 0.8 : 1, ...pressStyle(pressed, reduced) })}
    >
      <View style={{ width: P.tile, height: P.tile, borderRadius: P.tileRadius, alignItems: 'center', justifyContent: 'center', backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder }}>
        <Icon name={icon} color={cinema.ink} />
      </View>
      {iconOnly ? null : <Text variant={word} color={cinema.ink} align="center" style={[{ fontWeight: main ? parts.mainAction.weight : '600', minHeight: MAIN_LINE }, parts.rail.textShadow]}>{label}</Text>}
    </Pressable>
  );
}

/** The main tile's word style, and the height of its line, which every tile's word keeps. */
const MAIN_WORD = parts.mainAction.label['meta.footnote'];
const MAIN_LINE = Math.ceil(typography[MAIN_WORD].fontSize * typography[MAIN_WORD].lineHeight);

/**
 * The top row of a pass-through screen (the screen gives the page edge): the close at the start, then the pills. Pills after it share the row and move to
 * a second line only when there is no room (large text), so a name is never cut; `end` keeps to the far end.
 */
export function PassThroughBar({ start, children, end, testID }: { start?: ReactNode; children?: ReactNode; end?: ReactNode; testID?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: P.gap, minHeight: P.barMinHeight }} testID={testID}>
      {start}
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: P.gap }}>
        {children}
        {end ? <View style={{ marginStart: 'auto', maxWidth: '100%' }}>{end}</View> : null}
      </View>
    </View>
  );
}

/** The bottom of a pass-through screen: tiles spread across, wrapping onto a second line only when they must. */
export function PassThroughTools({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: P.gap }} testID={testID}>
      {children}
    </View>
  );
}

/** Soft scrims over the top and bottom of the picture, so the menus read over any picture without boxes. */
export function PassThroughScrims() {
  const cinema = useCinema();
  const web = Platform.OS === 'web';
  const fill = { position: 'absolute' as const, left: 0, right: 0 };
  return (
    <>
      <View pointerEvents="none" style={[fill, { top: 0, height: '30%' }, web ? ({ backgroundImage: cinema.scrimTopImage } as object) : { backgroundColor: cinema.scrimTopTint }]} testID="pass-through-scrim-top" />
      <View pointerEvents="none" style={[fill, { bottom: 0, height: '45%' }, web ? ({ backgroundImage: cinema.scrimBottomImage } as object) : { backgroundColor: cinema.scrimBottomTint }]} testID="pass-through-scrim-bottom" />
    </>
  );
}

