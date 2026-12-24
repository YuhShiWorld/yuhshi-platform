/**
 * YuhAssist's profile picture (owner, 2026-12-24: "A approved"): "Little world", a friendly planet with the Orbit and
 * its spark. Never the emblem or its wings: those are YuhShi's own, and YuhSupport's (a person). The same drawing on
 * light and dark pages; an artwork, so its colours are its own.
 */
import { useId } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { SPARK_PATH } from '@yuhshi/ui';

/** Each picture on a page names its own colour runs, so hiding one never blanks another. */
const art = (id: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5141D7"/><stop offset="1" stop-color="#2B2380"/></linearGradient><linearGradient id="${id}r" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#7860E8"/><stop offset="1" stop-color="#20C6B2"/></linearGradient><radialGradient id="${id}h" cx="0.35" cy="0.28" r="0.9"><stop offset="0" stop-color="#FFFFFF"/><stop offset="0.55" stop-color="#E9E5FF"/><stop offset="1" stop-color="#B9AEFF"/></radialGradient></defs><circle cx="48" cy="48" r="48" fill="url(#${id}g)"/><path d="M14 58 A37 12.5 -20 0 1 82 36" fill="none" stroke="url(#${id}r)" stroke-width="5" stroke-linecap="round"/><circle cx="48" cy="46" r="25" fill="url(#${id}h)"/><ellipse cx="39" cy="41" rx="4.2" ry="5.4" fill="#25224F"/><ellipse cx="57" cy="41" rx="4.2" ry="5.4" fill="#25224F"/><circle cx="40.4" cy="39" r="1.3" fill="#FFFFFF"/><circle cx="58.4" cy="39" r="1.3" fill="#FFFFFF"/><path d="M42 50 Q48 55.5 54 50" fill="none" stroke="#25224F" stroke-width="2.6" stroke-linecap="round"/><path d="M14 58 A37 12.5 -20 0 0 82 36" fill="none" stroke="#5CE0CF" stroke-width="5" stroke-linecap="round"/><path d="${SPARK_PATH}" fill="#FFFFFF" transform="translate(70.5 21.5) scale(1.7)"/></svg>`;

export function AssistFace({ size = 40 }: { size?: number }) {
  const id = `af${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={{ width: size, height: size }} testID="assist-face">
      <SvgXml xml={art(id)} width={size} height={size} />
    </View>
  );
}
