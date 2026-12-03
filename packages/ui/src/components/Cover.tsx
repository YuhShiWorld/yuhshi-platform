import { Image, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { parts } from '@yuhshi/tokens';
import { coverSvg, type CoverSpec } from '../avatar-art';

export interface CoverProps {
  /** What the person chose and the viewer may see (L26): a cover photo, a YuhShi cover, or none. */
  picture: { kind: 'photo'; uri: string; headers?: Record<string, string> } | { kind: 'yuhshi'; spec: CoverSpec } | { kind: 'none' };
  /** The person's colour, for the "none" cover. */
  hue?: string;
  lite?: boolean;
  /** What screen readers hear; decorative covers stay silent. */
  label?: string;
}

/** The one cover part (L26): 3:1, card corners, the same everywhere a cover shows. */
export function Cover({ picture, hue, lite = false, label }: CoverProps) {
  const frame = { width: '100%' as const, aspectRatio: 3, borderRadius: parts.card.radius, overflow: 'hidden' as const };
  const a11y = label ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
  if (picture.kind === 'photo') {
    return <Image {...a11y} source={{ uri: picture.uri, ...(picture.headers ? { headers: picture.headers } : {}) }} style={frame} resizeMode="cover" />;
  }
  return (
    <View {...a11y} style={frame}>
      <SvgXml xml={coverSvg(picture.kind === 'yuhshi' ? picture.spec : null, { lite, ...(hue ? { hue } : {}), id: 'cv' })} width="100%" height="100%" preserveAspectRatio="xMidYMid slice" />
    </View>
  );
}
