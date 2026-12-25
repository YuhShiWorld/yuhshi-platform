/** A closed YuhPassport (registers/invites.v1.json covers; colours in parts.passport): one picture for a screen reader. */
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import * as emblemDark from '@yuhshi/brand/svg/emblem-dark';
import { isCover, passportSvg } from '@yuhshi/registers/invites';
import { parts } from '@yuhshi/tokens';
import { fontFamilyFor } from '../fonts';

/** Every cover: the thank-yous of inviting, and the plain one in each colour (registers/passport.v1.json). */
export type AnyCover = keyof typeof parts.passport.covers;
export const anyCover = (c: string): AnyCover => (Object.hasOwn(parts.passport.covers, c) ? (c as AnyCover) : 'plain');
let made = 0;
export function PassportArt({ cover, width = parts.passport.width, label }: { cover: AnyCover; width?: number; label?: string }) {
  const [id] = useState(() => `passport${(made += 1)}`);
  const xml = useMemo(() => passportSvg({ cover: isCover(cover) ? cover : 'plain', colours: parts.passport.covers[cover], width, emblem: emblemDark.svg, font: `${fontFamilyFor(700)}, Figtree, system-ui, sans-serif`, id }), [cover, width, id]);
  return (
    <View style={{ width, height: Math.round(width * 1.4), direction: 'ltr' }} {...(label ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label } : ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', 'aria-hidden': true } as object))}>
      <SvgXml xml={xml} width={width} height={Math.round(width * 1.4)} />
    </View>
  );
}
