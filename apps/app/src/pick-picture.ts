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
