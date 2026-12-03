/**
 * A QR code drawn as plain squares (qrcode, MIT), so it works on the web and phones alike and never loads anything.
 * Always dark squares on white with a quiet zone, in both themes, so every phone camera can read it.
 */
import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import QR from 'qrcode';
import { neutral, parts } from '@yuhshi/tokens';

const SIZE = 216;
const QUIET = 4;

export function QrCode({ value, label }: { value: string; label: string }) {
  const cells = useMemo(() => {
    const q = QR.create(value, { errorCorrectionLevel: 'M' });
    const n = q.modules.size;
    const on: Array<[number, number]> = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.modules.get(x, y)) on.push([x, y]);
    return { n, on };
  }, [value]);
  const total = cells.n + QUIET * 2;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ alignSelf: 'center', backgroundColor: neutral.white, borderRadius: parts.card.radius, overflow: 'hidden' }} testID="qr-code">
      <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${total} ${total}`}>
        <Rect x={0} y={0} width={total} height={total} fill={neutral.white} />
        {cells.on.map(([x, y]) => (
          <Rect key={`${x}.${y}`} x={x + QUIET} y={y + QUIET} width={1.02} height={1.02} fill={neutral.deepUniverse} />
        ))}
      </Svg>
    </View>
  );
}
