/** The phone apps: Android says who made it; YuhShi itself has to stay awake. */
import { Platform } from 'react-native';
import { makerOf, type Maker } from '@yuhshi/registers/notice';

export async function phoneHere(): Promise<{ android: boolean; maker: Maker | null; app: string | null }> {
  if (Platform.OS !== 'android') return { android: false, maker: null, app: null };
  const c = Platform.constants;
  return { android: true, maker: makerOf(`${c.Manufacturer} ${c.Brand} ${c.Model}`), app: 'YuhShi' };
}
