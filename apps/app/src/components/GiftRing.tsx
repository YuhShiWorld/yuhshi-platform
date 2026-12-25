/** The gift a Gift Circle gives, inside a ring that fills as parts come in: in quarters only, so nobody can count (registers/gift-circles.v1.json). */
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { CircleProgress } from '@yuhshi/registers/gift-circles';
import { useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { GiftStill } from './GiftsSheet';

const SIZE = 112;
const LINE = 5;
const QUARTERS: Record<CircleProgress, number> = { none: 0, some: 1, half: 2, most: 3, full: 4 };
export function GiftRing({ gift, progress }: { gift: string; progress: CircleProgress }) {
  const { lite } = useApp();
  const { colors } = useTheme();
  const r = (SIZE - LINE) / 2;
  const round = 2 * Math.PI * r;
  const gap = 8;
  return (
    <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }} aria-hidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', top: 0, start: 0 }}>
        <Svg width={SIZE} height={SIZE}>
          {[0, 1, 2, 3].map((q) => (
            <Circle key={q} cx={SIZE / 2} cy={SIZE / 2} r={r} fill="none" stroke={q < QUARTERS[progress] ? colors.brand.text : colors.border.default} strokeWidth={LINE} strokeLinecap="round" strokeDasharray={`${round / 4 - gap} ${round - round / 4 + gap}`} strokeDashoffset={-(q * round) / 4 - gap / 2} transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} />
          ))}
        </Svg>
      </View>
      <GiftStill id={gift} lite={lite} />
    </View>
  );
}
