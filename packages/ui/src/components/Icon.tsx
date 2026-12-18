import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { iconSize, parts } from '@yuhshi/tokens';
import { icons, iconSvg, type IconName } from '@yuhshi/icons';
import { useTheme } from '../theme';

export type { IconName };

export interface IconProps {
  name: IconName;
  /** Size in px/dp; default 24. */
  size?: number;
  color?: string;
  /** Tab-bar selected state: the tinted version. */
  selected?: boolean;
  /**
   * Give a label only when the icon carries meaning on its own.
   * Without a label the icon is decorative and hidden from screen readers.
   */
  label?: string;
  /** Drawn bolder: over a video, where icons are plain white with no background (NEW UPDATE, owner 2026-12-18). */
  bold?: boolean;
}

/** Bolder strokes for icons over a video (parts.rail.boldStroke). */
function boldXml(xml: string, bold: boolean): string {
  return bold ? xml.replace(/stroke-width="1\.75"/g, `stroke-width="${parts.rail.boldStroke}"`) : xml;
}

/** The wrapper View carries accessibility, so the inner SVG's own title and role are removed. */
function plainXml(xml: string): string {
  return xml.replace(/ role="img" aria-label="[^"]*"/, '').replace(/<title>[^<]*<\/title>/, '');
}

export function Icon({ name, size = iconSize.md, color, selected = false, label, bold = false }: IconProps) {
  const { colors, rtl } = useTheme();
  const mirror = icons[name].mirrorInRtl && rtl;
  const decorative = !label;
  return (
    <View
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : 'image'}
      accessibilityLabel={label}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'yes'}
      accessibilityElementsHidden={decorative}
      aria-hidden={decorative}
      style={{ width: size, height: size, transform: mirror ? [{ scaleX: -1 }] : undefined }}
      testID={`icon-${name}`}
    >
      <SvgXml xml={boldXml(plainXml(iconSvg(name, selected)), bold)} width={size} height={size} color={color ?? colors.text.primary} />
    </View>
  );
}
