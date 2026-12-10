/**
 * A country's flag (owner, 2026-12-08: YuhShi's own flag set, never emoji flags). Round, every country the same size
 * and shape. Decorative: the country's name is always written beside it. Each flag loads on its own the first time
 * a screen shows it and is kept for the rest of the visit; until then the circle stays a quiet placeholder of the
 * same size, so nothing jumps.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { borderWidth, iconSize } from '@yuhshi/tokens';
import { loadFlag } from '@yuhshi/icons/src/flags/index';
import { useTheme } from '../theme';

const loaded = new Map<string, string | null>();

export interface FlagProps {
  /** ISO 3166-1 alpha-2 code of one of the 247 countries and territories. */
  code: string;
  /** Diameter in px/dp; default 24. */
  size?: number;
  /** A ring in the page colour, for a flag sitting over an avatar. */
  ring?: string;
  testID?: string;
}

export function Flag({ code, size = iconSize.md, ring, testID }: FlagProps) {
  const { colors } = useTheme();
  const key = code.toUpperCase();
  const [svg, setSvg] = useState<string | null>(loaded.get(key) ?? null);
  useEffect(() => {
    if (loaded.has(key)) {
      setSvg(loaded.get(key) ?? null);
      return;
    }
    let live = true;
    void loadFlag(key).then((s) => {
      loaded.set(key, s);
      if (live) setSvg(s);
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key]);
  return (
    <View
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={testID}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        backgroundColor: colors.background.secondary,
        borderWidth: ring ? borderWidth.focus : borderWidth.hairline,
        borderColor: ring ?? colors.border.subtle,
      }}
    >
      {svg ? <SvgXml xml={svg} width="100%" height="100%" /> : null}
    </View>
  );
}
