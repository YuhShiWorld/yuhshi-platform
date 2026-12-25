/**
 * A mini app in a browser: a frame with no address, cookies, storage or network of its own (`sandbox` without
 * allow-same-origin, and the page's own rules from the server). It can only post messages, and only messages from this
 * very frame are heard.
 */
import { createElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FrameProps } from './MiniAppFrame.types';

export function MiniAppFrame({ url, title, hello, onUse, onReady, onClose, onFail, shared = null }: FrameProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  // Each time the page says it is there it hears the shared values from the start.
  const [up, setUp] = useState(0);
  const now = useRef({ hello, onUse, onReady, onClose });
  now.current = { hello, onUse, onReady, onClose };
  const say = (m: object) => frame.current?.contentWindow?.postMessage({ yuhshi: 1, ...m }, '*');
  // Listening starts in the same moment as the frame: the page says only once that it is there, and on a busy phone a
  // later effect could miss it.
  useLayoutEffect(() => {
    const hear = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const d = e.data as { yuhshi?: number; here?: number; close?: number; id?: number; use?: string; write?: unknown } | null;
      if (!d || d.yuhshi !== 1) return;
      if (d.here) {
        say({ hello: now.current.hello });
        now.current.onReady();
        setUp((n) => n + 1);
      } else if (d.close) now.current.onClose();
      else if (typeof d.use === 'string' && typeof d.id === 'number') void now.current.onUse(d.use, d.write, 'write' in d).then((r) => say({ id: d.id, ...r }));
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, []);
  const said = JSON.stringify(hello);
  useEffect(() => say({ hello: now.current.hello }), [said]);
  useEffect(() => (up && shared ? shared.listen((together) => say({ together })) : undefined), [up, shared]);
  return createElement('iframe', { ref: frame, src: url, title, sandbox: 'allow-scripts', referrerPolicy: 'no-referrer', allow: '', onError: onFail, 'data-testid': 'store-frame', style: { border: 0, width: '100%', height: '100%', flex: 1, display: 'block', background: 'transparent', colorScheme: 'normal' } });
}
