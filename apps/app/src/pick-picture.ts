/** Choosing one picture from the phone and cropping it in YuhShi's photo editor: an ad's picture, a business's logo. */
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { pickedOk } from '@yuhshi/registers/media';
import { editPhoto } from './create/host';
import { watchChooser } from './pick-file';

const BIG = 2048;
/** The cropped picture, null when they changed their mind, or why it can't be used. */
export async function pickPicture(shape: Parameters<typeof editPhoto>[1], onBlocked: () => void): Promise<string | null | { wrong: true }> {
  const stop = Platform.OS === 'web' ? watchChooser(onBlocked) : () => {};
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  stop();
  const a = picked.canceled ? null : picked.assets[0];
  if (!a) return null;
  const named = { type: a.mimeType ?? null, name: a.fileName ?? a.uri.split('?')[0]!.split('/').pop() ?? null };
  if ((a.mimeType || a.fileName) && !pickedOk('photo', named)) return { wrong: true };
  const big = Math.max(a.width, a.height);
  try {
    const start = big > BIG || /hei[cf]/i.test(`${named.type ?? ''} ${named.name ?? ''}`) ? await manipulateAsync(a.uri, big > BIG ? [{ resize: a.width >= a.height ? { width: BIG } : { height: BIG } }] : [], { compress: 0.92, format: SaveFormat.JPEG }) : { uri: a.uri };
    return (await editPhoto(start.uri, shape)) || null;
  } catch {
    return { wrong: true };
  }
}

/** The photo editor's crop for each shape an ad needs. */
export const shapeUse = (shape: string): Parameters<typeof editPhoto>[1] => (shape === '16:9' ? 'thumbnailWide' : shape === '9:16' ? 'thumbnailUpright' : shape === '4:5' ? 'adPortrait' : 'square');

/**
 * One photo in every shape an ad needs (registers/ads.v1.json shapes): chosen once, then cropped on this device round
 * its middle into each shape, each at most 1280 wide. A shape can be cropped again on its own with `pickPicture`.
 */
export async function pickEveryShape(shapes: readonly string[], onBlocked: () => void): Promise<Record<string, string> | null | { wrong: true }> {
  const stop = Platform.OS === 'web' ? watchChooser(onBlocked) : () => {};
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  stop();
  const a = picked.canceled ? null : picked.assets[0];
  if (!a) return null;
  const named = { type: a.mimeType ?? null, name: a.fileName ?? a.uri.split('?')[0]!.split('/').pop() ?? null };
  if ((a.mimeType || a.fileName) && !pickedOk('photo', named)) return { wrong: true };
  try {
    const out: Record<string, string> = {};
    for (const shape of shapes) {
      const [sw, sh] = shape.split(':').map(Number) as [number, number];
      const want = sw / sh;
      const width = a.width / a.height > want ? Math.round(a.height * want) : a.width;
      const height = a.width / a.height > want ? a.height : Math.round(a.width / want);
      const r = await manipulateAsync(a.uri, [{ crop: { originX: Math.round((a.width - width) / 2), originY: Math.round((a.height - height) / 2), width, height } }, ...(width > 1280 ? [{ resize: { width: 1280 } }] : [])], { compress: 0.85, format: SaveFormat.JPEG, base64: true });
      if (r.base64) out[shape] = r.base64;
    }
    return out;
  } catch {
    return { wrong: true };
  }
}
