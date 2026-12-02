import { lazy, Suspense, useEffect, useState } from 'react';
import type { Use } from './edits';
import { PREVIEW } from '../settings';

/**
 * Opens the photo editor over the whole app from anywhere (a Yuhshi turn, the profile photo, the cover) and returns
 * the finished JPEG, or null when the person cancels. The editor loads only the first time it is opened.
 */
const Editor = lazy(() => import('./Editor').then((m) => ({ default: m.Editor })));
type Request = { uri: string; use: Use; done: (base64: string | null) => void };
let show: ((r: Request) => void) | null = null;

export function editPhoto(uri: string, use: Use): Promise<string | null> {
  return new Promise((done) => (show ? show({ uri, use, done }) : done(null)));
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
      <Editor uri={req.uri} use={req.use} onDone={(b) => close(b)} onCancel={() => close(null)} />
    </Suspense>
  );
}
