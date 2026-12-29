/** Listens for YuhYarns, YuhChat and leaving, everywhere. The players themselves are parts that come when first opened. */
import { Suspense, useEffect, useState } from 'react';
import { part } from '../part';
import type { Navigate } from '../screens/Shell';
import { onYarnRequest, type YarnRequest } from '../yarns';
import { ChatHost } from './ChatHost';
import { LeaveHost } from './LeaveHost';

const YarnPlayer = part('YarnPlayer.YarnPlayer', () => import('../screens/YarnPlayer').then((m) => m.YarnPlayer), { over: true });

/** Mounted once by the app shell; any screen opens it with `openYarns()`. */
export function YarnHost({ nav }: { nav: Navigate }) {
  const [req, setReq] = useState<{ r: YarnRequest; key: number } | null>(null);
  useEffect(() => onYarnRequest((r) => setReq({ r, key: Date.now() })), []);
  return (
    <>
      {/* `openChat` from anywhere (YuhChat, build session M1) is listened to here, beside the YuhYarns. */}
      <ChatHost nav={nav} />
      <LeaveHost />
      {req ? <Suspense fallback={null}><YarnPlayer key={req.key} request={req.r} nav={nav} onClose={() => setReq(null)} /></Suspense> : null}
    </>
  );
}
