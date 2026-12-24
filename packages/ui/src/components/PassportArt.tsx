/** A closed YuhPassport (registers/invites.v1.json covers; colours in parts.passport): one picture for a screen reader. */
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import * as emblemDark from '@yuhshi/brand/svg/emblem-dark';
import { passportSvg, type CoverId } from '@yuhshi/registers/invites';
import { parts } from '@yuhshi/tokens';
import { fontFamilyFor } from '../fonts';

let made = 0;
export function PassportArt({ cover, width = parts.passport.width, label }: { cover: CoverId; width?: number; label?: string }) {
  const [id] = useState(() => `passport${(made += 1)}`);
  const xml = useMemo(() => passportSvg({ cover, colours: parts.passport.covers[cover], width, emblem: emblemDark.svg, font: `${fontFamilyFor(700)}, Figtree, system-ui, sans-serif`, id }), [cover, width, id]);
  return (
    <View style={{ width, height: Math.round(width * 1.4), direction: 'ltr' }} {...(label ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label } : ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', 'aria-hidden': true } as object))}>
      <SvgXml xml={xml} width={width} height={Math.round(width * 1.4)} />
    </View>
  );
}
