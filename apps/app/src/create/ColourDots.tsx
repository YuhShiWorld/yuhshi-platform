/** The one row of colour dots for words, shapes and lines on a picture. */
import { Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { brand, parts, space } from '@yuhshi/tokens';
import { useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { COLOURS, COLOUR_IDS, type Colour } from './text-layer';

const P = parts.textOnPicture;
export function ColourDots({ value, onChange, testID }: { value: Colour; onChange: (c: Colour) => void; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={w.t('editor.colour')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID={`${testID}s`}>
      {COLOUR_IDS.map((c) => {
        const on = value === c;
        return (
          <Pressable key={c} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={w.t(`editor.colour.${c}` as WordKey)} onPress={() => onChange(c)} hitSlop={4} style={{ width: P.dotHit, height: P.dotHit, borderRadius: P.dotHit / 2, alignItems: 'center', justifyContent: 'center', borderWidth: on ? P.dotRing : 0, borderColor: brand.spirit }} testID={`${testID}-${c}`}>
            <View style={{ width: P.dot, height: P.dot, borderRadius: P.dot / 2, backgroundColor: COLOURS[c], borderWidth: 1, borderColor: colors.border.control }} />
          </Pressable>
        );
      })}
    </View>
  );
}
