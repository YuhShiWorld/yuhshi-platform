/**
 * A country's flag (owner, 2026-12-08: YuhShi's own flag set, never emoji flags). Round, every country the same size
 * and shape. Decorative: the country's name is always written beside it. All flags are one flag file (owner,
 * 2026-12-11: "It should be in real time that it not noticeable"): the app loads it quietly once after its first
 * screen (`startFlags` in the app) and keeps it, so every flag is drawn in the same frame as the screen. If a screen
 * needs a flag before the file has arrived (data saver waiting for Wi-Fi, offline), this starts the one load and the
 * circle stays a quiet placeholder of the same size until then, so nothing jumps.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { borderWidth, iconSize } from '@yuhshi/tokens';
import { flagSvg, flagsReady, loadFlags, onFlagsReady } from '@yuhshi/icons/src/flags/index';
import { useTheme } from '../theme';

/** True once every flag can be drawn straight away; screens re-draw once when the flag file arrives. */
export function useFlagsReady(): boolean {
  return useSyncExternalStore(onFlagsReady, flagsReady, flagsReady);
}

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
  const ready = useFlagsReady();
  const svg = ready ? flagSvg(code) : undefined;
  useEffect(() => {
    // Only when this screen came before the flag file: start the one shared load (a failed load is tried again later).
    if (!ready) void loadFlags().catch(() => undefined);
  }, [ready]);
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
