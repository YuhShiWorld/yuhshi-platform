// YuhShi's glossy, colourful stickers (owner, 2026-12-17: "stylish, glossy and looking good like the gifts design",
// "colorful too"). One file of every sticker's art (all.ts, about 470 KB), loaded once when stickers are first shown,
// so the app's start never waits for it. The plain line versions (`sticker-*` UI icons) stay for small UI places.
let all: Readonly<Record<string, string>> | null = null;
let pending: Promise<Readonly<Record<string, string>>> | null = null;

/** Loads every sticker's glossy art, once; a failed load (offline) can be tried again. */
export function loadStickerArt(): Promise<Readonly<Record<string, string>>> {
  if (all) return Promise.resolve(all);
  pending ??= import('./all').then(
    (m) => (all = m.stickerArt),
    (e: unknown) => {
      pending = null;
      throw e;
    },
  );
  return pending;
}

/** A sticker's glossy art once loaded, else null (draw the plain line version meanwhile). */
export function stickerArtSvg(id: string): string | null {
  return all?.[id] ?? null;
}
