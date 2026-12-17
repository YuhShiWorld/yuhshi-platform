import { Image, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { brand, radius } from '@yuhshi/tokens';
import { hueFill, initials, onHue } from '../logic';
import { avatarSvg, type AvatarSpec } from '../avatar-art';
import { Text } from './Text';

export type AvatarSize = 32 | 40 | 56 | 72 | 96 | 128 | 24 | 26 | 34 | 36;

export interface AvatarProps {
  /** The display name: what screen readers hear, and where the initials come from. */
  name: string;
  /** The person's personal hue (E2). Defaults to Spirit indigo. */
  hue?: string;
  size?: AvatarSize;
  /** What the person chose to show (L26): a photo the viewer may see, a YuhShi avatar, or initials. */
  picture?: { kind: 'photo'; uri: string; headers?: Record<string, string> } | { kind: 'avatar'; spec: AvatarSpec } | { kind: 'initials' };
  /** Lite: flat avatar, no gloss. */
  lite?: boolean;
}

const variantFor = { 32: 'meta.timestamp', 40: 'label.control', 56: 'heading.card', 72: 'heading.section', 96: 'heading.screen', 128: 'heading.screen' } as const;

/**
 * The one picture part for people (Master Blueprint L26): a photo, a YuhShi avatar or initials on the
 * person's own hue. Always read as the display name. No ranks, badges, frames or counts.
 */
export function Avatar({ name, hue = brand.spirit, size = 40, picture, lite = false }: AvatarProps) {
  const frame = { width: size, height: size, borderRadius: radius.full, overflow: 'hidden' as const };
  if (picture?.kind === 'photo') {
    return <Image accessible accessibilityRole="image" accessibilityLabel={name} source={{ uri: picture.uri, ...(picture.headers ? { headers: picture.headers } : {}) }} style={frame} resizeMode="cover" />;
  }
  if (picture?.kind === 'avatar') {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={name} style={frame}>
        <SvgXml xml={avatarSvg(picture.spec, { lite, id: `av${size}` })} width={size} height={size} />
      </View>
    );
  }
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      style={{ ...frame, backgroundColor: hueFill(hue), alignItems: 'center', justifyContent: 'center' }}
    >
      <Text variant={variantFor[size as keyof typeof variantFor] ?? (size < 36 ? 'meta.timestamp' : size < 56 ? 'label.control' : 'heading.card')} color={onHue(hue)} accessibilityElementsHidden importantForAccessibility="no" maxFontSizeMultiplier={1}>
        {initials(name)}
      </Text>
    </View>
  );
}
