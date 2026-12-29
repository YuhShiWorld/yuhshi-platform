import { part } from '../part';
import { Suspense, useEffect, useState } from 'react';
import type { Use } from './edits';
import { PREVIEW } from '../settings';

/**
 * Opens the photo editor over the whole app from anywhere (a YuhShi turn, the profile photo, the cover) and returns
 * the finished JPEG, or null when the person cancels. The editor loads only the first time it is opened.
 */
const Editor = part('Editor.Editor', () => import('./Editor').then((m) => m.Editor));
type Request = { uri: string; use: Use; paper?: boolean; done: (base64: string | null) => void };
let show: ((r: Request) => void) | null = null;

export function editPhoto(uri: string, use: Use, paper = false): Promise<string | null> {
  return new Promise((done) => (show ? show({ uri, use, paper, done }) : done(null)));
}

/** White paper as small as a picture can be; made to size on the device, so drawing works with nothing loaded. */
const WHITE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';
/** Draws on white paper with YuhEdit's own pens, words and stickers; gives the picture, or null when the person closes it. */
export async function drawPicture(use: Use): Promise<string | null> {
  const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
  const paper = await manipulateAsync(WHITE, [{ resize: { width: 1280, height: 1280 } }], { compress: 1, format: SaveFormat.JPEG });
  return editPhoto(paper.uri, use, true);
}

export function EditorHost({ onOpen }: { onOpen?: (open: boolean) => void }) {
  const [req, setReq] = useState<Request | null>(null);
  useEffect(() => onOpen?.(req !== null), [req, onOpen]);
  useEffect(() => {
    show = setReq;
    // Preview builds only: lets the screen checks open the editor without a file picker.
    if (PREVIEW && typeof window !== 'undefined') (window as unknown as { yuhshiEditPhoto?: typeof editPhoto }).yuhshiEditPhoto = editPhoto;
    return () => {
      show = null;
    };
  }, []);
  if (!req) return null;
  const close = (v: string | null) => {
    req.done(v);
    setReq(null);
  };
  return (
    <Suspense fallback={null}>
      <Editor uri={req.uri} use={req.use} paper={req.paper} onDone={(b) => close(b)} onCancel={() => close(null)} />
    </Suspense>
  );
}
