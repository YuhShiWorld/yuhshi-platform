import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Text as RNText, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { logoAt, type Surface } from '@yuhshi/brand';
import * as logoLight from '@yuhshi/brand/svg/logo-light';
import * as logoDark from '@yuhshi/brand/svg/logo-dark';
import * as emblemLight from '@yuhshi/brand/svg/emblem-light';
import * as emblemDark from '@yuhshi/brand/svg/emblem-dark';
import { brand, fusion, parts } from '@yuhshi/tokens';
import { fontFamilyFor } from '../fonts';
import { useReducedMotion } from '../motion';
import { useTheme } from '../theme';

const FILES: Record<string, { svg: string }> = {
  'logo-light': logoLight,
  'logo-dark': logoDark,
  'emblem-light': emblemLight,
  'emblem-dark': emblemDark,
};

export interface LogoProps {
  /** Where the logo appears; the brand rules pick the logo or the emblem for it. */
  surface: Extract<Surface, 'app-header' | 'splash' | 'web-header' | 'footer'>;
  /** Height in px/dp. A full logo narrower than 96 px becomes the emblem (Master Blueprint 16.15). */
  height: number;
  /** Always show the emblem (for example in a narrow side rail). */
  emblemOnly?: boolean;
  /** Read aloud; "YuhShi" by default. Empty for a logo that sits beside its name. */
  label?: string;
  /** YuhShi Lite: the Lite tag sits at the wordmark's foot (beside the emblem where only the emblem fits). */
  lite?: boolean;
  /** YuhShi Day only: the slow brand ring round the emblem. The emblem's shape and colours never change (L37). */
  ring?: boolean;
}

/** A ring in the brand's colours round the emblem, turning once in 24 seconds; still with reduced motion. */
function DayRing({ height, emblemWidth }: { height: number; emblemWidth: number }) {
  const R = parts.day.ring;
  const reduced = useReducedMotion();
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return turn.setValue(0);
    const a = Animated.loop(Animated.timing(turn, { toValue: 1, duration: R.ms, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    a.start();
    return () => a.stop();
  }, [reduced, turn, R.ms]);
  const size = Math.round(height * R.size);
  const line = Math.max(1.75, height * R.line);
  const stops = R.colours.map((c, i) => `<stop offset="${i / (R.colours.length - 1)}" stop-color="${c}"/>`).join('');
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><defs><linearGradient id="yh-day-ring" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient></defs><circle cx="${size / 2}" cy="${size / 2}" r="${(size - line) / 2}" fill="none" stroke="url(#yh-day-ring)" stroke-width="${line}"/></svg>`;
  return (
    <Animated.View testID="yuhshi-day-ring" pointerEvents="none" style={{ position: 'absolute', left: (emblemWidth - size) / 2, top: (height - size) / 2, width: size, height: size, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
      <SvgXml xml={xml} width={size} height={size} />
    </Animated.View>
  );
}

/**
 * YuhShi Lite's tag (owner approved, 2026-12-23): rounded, no background, only its border in Fusion light, a bold Lite in the wordmark's colour. Its size
 * follows the logo beside it (`parts.liteTag`); it is part of the mark, so it never grows with the reader's text size
 * and is never mirrored.
 */
export function LiteTag({ logoHeight }: { logoHeight: number }) {
  const T = parts.liteTag;
  const { colors } = useTheme();
  const word = Math.max(T.minWord, logoHeight * T.word);
  const h = Math.round(word * T.height);
  const line = Math.max(T.minLine, h * T.line);
  const w = Math.round(word * (2.05 + T.padX * 2));
  const r = h * T.corner;
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="yh-lite" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${fusion.violet}"/><stop offset="0.55" stop-color="${fusion.teal}"/><stop offset="1" stop-color="${brand.horizon}"/></linearGradient></defs><rect x="${line / 2}" y="${line / 2}" width="${w - line}" height="${h - line}" rx="${r}" fill="${T.fill}" stroke="url(#yh-lite)" stroke-width="${line}"/></svg>`;
  return (
    <View testID="yuhshi-lite-tag" style={{ width: w, height: h, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', top: 0, left: 0 }}>
        <SvgXml xml={xml} width={w} height={h} />
      </View>
      <RNText allowFontScaling={false} numberOfLines={1} style={{ color: colors.text.primary, fontFamily: fontFamilyFor(700), fontWeight: '700', fontSize: word, lineHeight: h, includeFontPadding: false }}>
        {T.text}
      </RNText>
    </View>
  );
}

/**
 * The official YuhShi logo or emblem, never redrawn and never mirrored in right-to-left. The light file sits on
 * light screens and the dark file on dark ones; the drawing's edges sit on the ink, so spacing comes from the layout.
 */
export function Logo({ surface, height, emblemOnly = false, label, lite = false, ring = false }: LogoProps) {
  const said = label ?? (lite ? 'YuhShi Lite' : 'YuhShi');
  const { scheme } = useTheme();
  const pick = logoAt(surface, scheme, height);
  const kind = emblemOnly || pick.kind !== 'logo' ? 'emblem' : 'logo';
  const name = `${kind}-${scheme}`;
  const file = FILES[name]!;
  const width = emblemOnly || kind === 'emblem' ? logoAt('social-avatar', scheme, height).width : pick.width;
  const xml = file.svg.replace(/ role="img" aria-label="[^"]*"/, '').replace(/<title>[^<]*<\/title>/, '');
  const T = parts.liteTag;
  // The tag's bottom edge sits on the wordmark's baseline; beside the emblem alone it sits on the emblem's foot.
  const foot = kind === 'logo' ? Math.round(height * (1 - T.wordBottom)) : 0;
  return (
    <View
      accessible={!!said}
      accessibilityRole={said ? 'image' : undefined}
      accessibilityLabel={said || undefined}
      importantForAccessibility={said ? 'yes' : 'no-hide-descendants'}
      aria-hidden={!said}
      testID="yuhshi-logo"
      style={lite ? { flexDirection: 'row', direction: 'ltr', alignItems: 'flex-end', alignSelf: 'flex-start', height } : { width, height }}
    >
      {ring ? <DayRing height={height} emblemWidth={logoAt('social-avatar', scheme, height).width} /> : null}
      <SvgXml xml={xml} width={width} height={height} />
      {lite ? (
        <View style={{ marginLeft: Math.round(height * T.gap), marginBottom: foot }}>
          <LiteTag logoHeight={height} />
        </View>
      ) : null}
    </View>
  );
}
