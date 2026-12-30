/** Listens for a YuhPub to watch, and for a YuhDrop after a call; the stage is a part that comes when first opened. */
import { Suspense, useEffect, useState } from 'react';
import { part } from '../part';
import { onPubRequest } from './pub';
import { waitsInApp } from './here';
import { NotInAppSheet } from './NotInApp';
import { DropHost } from './DropHost';

const PubStage = part('PubStage.PubStage', () => import('./PubStage').then((m) => m.PubStage), { over: true });

/** Mounted once in the shell: opens a YuhPub when any screen asks (`watchPub`). */
export function PubHost() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => onPubRequest(setId), []);
  return (
    <>
      {id && waitsInApp('yuhpub') ? <NotInAppSheet onClose={() => setId(null)} /> : id ? <Suspense fallback={null}><PubStage key={id} pubId={id} onDone={() => setId(null)} /></Suspense> : null}
      {/* YuhDrop after a recorded call: the starter's offer and everyone else's ask (open build list B8). */}
      <DropHost />
    </>
  );
}
