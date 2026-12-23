/**
 * A YuhShi sticker, drawn from `@yuhshi/icons` (`sticker-<id>`), moving in its own short loop (owner, 2026-12-17,
 * improvement 17: YuhShi's own animated stickers, no GIF partner). The move follows the sticker's group: greetings wave,
 * love beats, celebrations pop, feelings and play bounce, travel floats, nature and support sway, faith glows, food and
 * work wobble. Plays once and stops with reduced motion; still on Lite, Data Saver, or where `still` is asked (the
 * picker's grid, so a panel of 134 stickers stays calm).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { loadStickerArt, stickerArtSvg } from '@yuhshi/icons/src/stickers/index';
import { Animated, Easing, Platform } from 'react-native';
import { parts } from '@yuhshi/tokens';
import { video } from '@yuhshi/registers/video';
import { Icon, useReducedMotion, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';

const L = parts.stickerLoop;
const GROUPS = video.comments.attachments.stickerGroups as Record<string, readonly string[]>;
type Kind = 'wave' | 'beat' | 'pop' | 'bounce' | 'float' | 'sway' | 'glow' | 'wobble';
const KIND: Record<string, Kind> = { yuhshi: 'float', animals: 'bounce', weather: 'sway', sport: 'bounce', music: 'beat', study: 'wobble', seasons: 'pop', answers: 'pop', greetings: 'wave', feelings: 'bounce', love: 'beat', celebrations: 'pop', support: 'sway', food: 'wobble', faith: 'glow', play: 'bounce', travel: 'float', nature: 'sway', work: 'wobble' };

/** How a sticker moves (its group's loop). */
export function stickerMove(id: string): Kind {
  const g = Object.keys(GROUPS).find((k) => GROUPS[k]!.includes(id));
  return (g && KIND[g]) || 'bounce';
}

/**
 * The drawing with its colour names made its own (`tag`). Stickers share colour names (a yellow face, the shadow), and a
 * browser takes the first one on the page: when that first sticker sits on a hidden screen, every other one drew empty.
 */
export function ownColours(svg: string, tag: string): string {
  return svg.replace(/ id="([^"]+)"/g, ` id="$1-${tag}"`).replace(/url\(#([^)]+)\)/g, `url(#$1-${tag})`).replace(/href="#([^"]+)"/g, `href="#$1-${tag}"`);
}

export function StickerArt({ id, size, color, still = false, label, plain = false }: { id: string; size: number; color: string; still?: boolean; label?: string; plain?: boolean }) {
  const { lite, prefs } = useApp();
  // The glossy, colourful art (owner, 2026-12-17), loaded once; the plain line drawing shows until then and where a
  // plain icon is wanted (`plain`: the picker's tabs).
  const [art, setArt] = useState<string | null>(() => (plain ? null : stickerArtSvg(id)));
  useEffect(() => {
    if (plain || art) return;
    let live = true;
    void loadStickerArt().then((all) => live && setArt(all[id] ?? null)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, plain, art]);
  const tag = useId().replace(/[^a-zA-Z0-9]/g, '');
  const own = useMemo(() => (art ? ownColours(art, tag) : null), [art, tag]);
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(0)).current;
  const quiet = still || lite || prefs.videoQuality === 'data-saver';
  useEffect(() => {
    if (quiet) return;
    const native = Platform.OS !== 'web';
    const once = Animated.sequence([
      Animated.timing(t, { toValue: 1, duration: L.cycleMs / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
      Animated.timing(t, { toValue: 0, duration: L.cycleMs / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
    ]);
    const run = reduced ? once : Animated.loop(Animated.sequence([once, Animated.delay(L.restMs)]));
    run.start();
    return () => run.stop();
  }, [quiet, reduced, t]);
  const kind = stickerMove(id);
  const turn = (k: number) => t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${L.turn * k}deg`] });
  const style =
    quiet ? null
    : kind === 'wave' ? { transform: [{ rotate: turn(1) }] }
    : kind === 'sway' ? { transform: [{ rotate: turn(0.5) }] }
    : kind === 'beat' ? { transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + L.swell] }) }] }
    : kind === 'pop' ? { transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + L.swell] }) }, { rotate: turn(-0.4) }] }
    : kind === 'bounce' ? { transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -L.lift] }) }] }
    : kind === 'float' ? { transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -L.lift / 2] }) }, { rotate: turn(0.25) }] }
    : kind === 'glow' ? { opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }), transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + L.swell / 2] }) }] }
    : { transform: [{ scaleY: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1 - L.swell / 2] }) }] };
  return (
    <Animated.View style={style} {...({ dataSet: { part: 'sticker-art', move: quiet ? 'still' : kind } } as object)}>
      {own ? (
        <View accessible={!!label} accessibilityRole="image" accessibilityLabel={label} style={{ width: size, height: size }}>
          <SvgXml xml={own} width={size} height={size} />
        </View>
      ) : (
        <Icon name={`sticker-${id}` as IconName} size={size} color={color} label={label} />
      )}
    </Animated.View>
  );
}
