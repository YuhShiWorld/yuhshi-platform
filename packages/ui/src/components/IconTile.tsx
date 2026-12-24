/** An icon in a rounded tile in the Fusion colours (Permissions boards, L40): 52 in a sheet, 36 in a row. */
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { fusion, parts } from '@yuhshi/tokens';
import { Icon, type IconName } from './Icon';

const P = parts.permission;
export function IconTile({ icon, row = false }: { icon: IconName; row?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const size = row ? P.tileRow : P.tile;
  const r = row ? P.radiusRow : P.radius;
  return (
    <View aria-hidden style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={fusion.indigo} />
            <Stop offset="0.55" stopColor={fusion.violet} />
            <Stop offset="1" stopColor={fusion.teal} />
          </LinearGradient>
        </Defs>
        <Rect width={size} height={size} rx={r} fill={`url(#${id})`} />
      </Svg>
      <Icon name={icon} size={row ? P.iconRow : P.icon} color="#FFFFFF" />
    </View>
  );
}
