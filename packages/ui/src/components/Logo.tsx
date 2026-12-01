import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { logoAt, type Surface } from '@yuhshi/brand';
import * as logoLight from '@yuhshi/brand/svg/logo-light';
import * as logoDark from '@yuhshi/brand/svg/logo-dark';
import * as emblemLight from '@yuhshi/brand/svg/emblem-light';
import * as emblemDark from '@yuhshi/brand/svg/emblem-dark';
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
  /** Read aloud; "Yuhshi" by default. Empty for a logo that sits beside its name. */
  label?: string;
}

/**
 * The official Yuhshi logo or emblem, never redrawn and never mirrored in right-to-left. The light file sits on
 * light screens and the dark file on dark ones; the drawing's edges sit on the ink, so spacing comes from the layout.
 */
export function Logo({ surface, height, emblemOnly = false, label = 'Yuhshi' }: LogoProps) {
  const { scheme } = useTheme();
  const pick = logoAt(surface, scheme, height);
  const kind = emblemOnly || pick.kind !== 'logo' ? 'emblem' : 'logo';
  const name = `${kind}-${scheme}`;
  const file = FILES[name]!;
  const width = emblemOnly || kind === 'emblem' ? logoAt('social-avatar', scheme, height).width : pick.width;
  const xml = file.svg.replace(/ role="img" aria-label="[^"]*"/, '').replace(/<title>[^<]*<\/title>/, '');
  return (
    <View
      accessible={!!label}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label || undefined}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
      aria-hidden={!label}
      testID="yuhshi-logo"
      style={{ width, height }}
    >
      <SvgXml xml={xml} width={width} height={height} />
    </View>
  );
}
