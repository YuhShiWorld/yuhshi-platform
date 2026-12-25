/**
 * The pictures of flags and stickers on a picture or video (open build list B11), ready to draw on a canvas the
 * moment they are placed: flags come from YuhShi's one flag file (rule "flags"), stickers from YuhShi's own glossy
 * sticker art, both from `@yuhshi/icons`, never another source. Each picture is made once and kept.
 */
import { flagSvg, loadFlags } from '@yuhshi/icons/src/flags/index';
import { loadStickerArt, stickerArtSvg } from '@yuhshi/icons/src/stickers/index';
import type { TextItem } from './edits';
import { dayStickerSvg, isDaySticker, readyDayStickers } from './day-studio';

const made = new Map<string, HTMLImageElement>();
const key = (t: Pick<TextItem, 'kind' | 'code'>) => `${t.kind}:${t.code ?? ''}`;

function svgOf(t: Pick<TextItem, 'kind' | 'code'>): string | null {
  if (!t.code) return null;
  if (t.kind === 'flag') return flagSvg(t.code) ?? null;
  if (t.kind === 'sticker') return isDaySticker(t.code) ? dayStickerSvg(t.code) : stickerArtSvg(t.code);
  return null;
}

/** The ready picture for a flag or sticker, or null while it is still loading (the canvas leaves it out until then). */
export function itemPicture(t: Pick<TextItem, 'kind' | 'code'>): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  const k = key(t);
  const have = made.get(k);
  if (have) return have.complete && have.naturalWidth > 0 ? have : null;
  const svg = svgOf(t);
  if (!svg) return null;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  made.set(k, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** Loads what an item needs so it can be drawn: the flag file or the sticker art, then the picture itself. */
export async function readyItem(t: Pick<TextItem, 'kind' | 'code'>): Promise<boolean> {
  if (t.kind === 'flag') await loadFlags().catch(() => undefined);
  else if (t.kind === 'sticker' && isDaySticker(t.code)) await readyDayStickers();
  else if (t.kind === 'sticker') await loadStickerArt().catch(() => undefined);
  else return true;
  if (typeof Image === 'undefined') return false;
  itemPicture(t);
  const img = made.get(key(t));
  if (!img) return false;
  if (img.complete && img.naturalWidth > 0) return true;
  return new Promise((resolve) => {
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
  });
}

/** Everything an edit needs, before it is saved: a saved picture or video never leaves out a flag or a sticker. */
export async function readyItems(items: readonly TextItem[]): Promise<void> {
  await Promise.all(items.filter((t) => t.kind === 'flag' || t.kind === 'sticker').map((t) => readyItem(t)));
}
