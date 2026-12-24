/**
 * Sending an item's files and pictures (registers/market.v1.json files): files go in pieces, each tried again on its own
 * and only the missing ones sent again after a break; pictures are made small on the device first, as a fresh JPEG with no
 * location or device data. YuhShi's server decides what a file really is.
 */
import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { photos } from '@yuhshi/registers';
import { market } from '@yuhshi/registers/market';
import type { Api, ApiResult } from './api';
import type { MyListing } from './market';
import { pickFileWeb } from './pick-file';

const F = market.files;
const P = photos.kinds['listing-preview'];
export type ChosenFile = { blob: Blob; name: string; size: number };

/** The person's own file picker, with this category's kinds of file. Null when they close it. */
export async function pickItemFile(endings: readonly string[]): Promise<ChosenFile | null> {
  if (Platform.OS === 'web') {
    const f = await pickFileWeb(endings.map((e) => `.${e}`).join(','));
    return f ? { blob: f, name: f.name, size: f.size } : null;
  }
  const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? null : r.assets?.[0];
  if (!a) return null;
  const blob = await (await fetch(a.uri)).blob();
  return { blob, name: a.name ?? 'file', size: a.size ?? blob.size };
}

type Sent = { listing: MyListing };
const TRIES = 3;
export const sendItemFile = (api: Api, listingId: string, file: ChosenFile, role: 'item' | 'clip', onProgress: (share: number) => void): Promise<ApiResult<Sent>> => sendInPieces<Sent>(api, `/v1/market/listings/${listingId}`, file, { role }, onProgress);
/** Sends a file in pieces to `${base}/pieces`, then has it put together at `${base}/files` (YuhWork uses it too). */
export async function sendInPieces<T>(api: Api, base: string, file: ChosenFile, more: Record<string, unknown>, onProgress: (share: number) => void): Promise<ApiResult<T>> {
  const total = Math.max(1, Math.ceil(file.size / F.pieceBytes));
  const set = `set-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
  const send = async (have: ReadonlySet<number>): Promise<ApiResult<{ n: number }> | null> => {
    let done = have.size;
    for (let n = 0; n < total; n++) {
      if (have.has(n)) continue;
      const part = file.blob.slice(n * F.pieceBytes, Math.min(file.size, (n + 1) * F.pieceBytes));
      let r: ApiResult<{ n: number }> | null = null;
      for (let i = 0; i < TRIES && !(r?.ok || r?.kind === 'refused' || r?.kind === 'signed-out'); i++) r = await api.upload<{ n: number }>(`${base}/pieces?set=${set}&n=${n}`, part, 'application/x-yuhshi-piece');
      if (!r!.ok) return r;
      onProgress(++done / total);
    }
    return null;
  };
  const failed = await send(new Set());
  if (failed && !failed.ok) return failed;
  const finish = () => api.post<T>(`${base}/files`, { set, count: total, name: file.name, ...more });
  const r = await finish();
  if (r.ok || r.field !== 'pieces') return r;
  const again = await send(new Set());
  return again && !again.ok ? again : finish();
}

/** Chooses a picture and makes it ready to send: at most 1280 on its longer side and under the size the server takes. */
export async function pickPreviewPicture(): Promise<{ data: string } | 'small' | 'unreadable' | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  const a = picked.canceled ? null : picked.assets[0];
  if (!a) return null;
  if (Math.min(a.width, a.height) < P.minSidePx) return 'small';
  const long = Math.max(a.width, a.height);
  const actions = long > P.maxSidePx ? [{ resize: a.width >= a.height ? { width: P.maxSidePx } : { height: P.maxSidePx } }] : [];
  try {
    for (const compress of [0.86, 0.72, 0.55, 0.4]) {
      const out = await manipulateAsync(a.uri, actions, { compress, format: SaveFormat.JPEG, base64: true });
      if (out.base64 && (out.base64.length * 3) / 4 <= P.maxBytes) return { data: out.base64 };
    }
  } catch {
    // Not a picture this device can read.
  }
  return 'unreadable';
}
