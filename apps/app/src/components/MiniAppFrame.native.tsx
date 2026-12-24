/**
 * A mini app in the phone apps: a web view that keeps nothing, may go nowhere but its own page and gets no camera,
 * microphone or location. The page is its own parent here, so a small bridge carries its messages out and the answers in.
 */
import { useEffect, useRef, useState } from 'react';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { FrameProps } from './MiniAppFrame.types';

const BRIDGE = "addEventListener('message',function(e){var d=e.data;if(d&&d.yuhshi===1&&(d.here||d.close||d.use))window.ReactNativeWebView.postMessage(JSON.stringify(d));});true;";

export function MiniAppFrame({ url, headers, title, hello, onUse, onReady, onClose, onFail, shared = null }: FrameProps) {
  const view = useRef<WebView>(null);
  // Each time the page says it is there it hears the shared values from the start.
  const [up, setUp] = useState(0);
  // A line of JSON can hold characters that end a script: they are written as escapes.
  const say = (m: object) => view.current?.injectJavaScript(`window.postMessage(${JSON.stringify({ yuhshi: 1, ...m }).replace(/[\u2028\u2029<]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)},'*');true;`);
  const hear = (e: WebViewMessageEvent) => {
    let d: { yuhshi?: number; here?: number; close?: number; id?: number; use?: string; write?: unknown };
    try {
      d = JSON.parse(e.nativeEvent.data) as typeof d;
    } catch {
      return;
    }
    if (d?.yuhshi !== 1) return;
    if (d.here) {
      say({ hello });
      onReady();
      setUp((n) => n + 1);
    } else if (d.close) onClose();
    else if (typeof d.use === 'string' && typeof d.id === 'number') void onUse(d.use, d.write, 'write' in d).then((r) => say({ id: d.id, ...r }));
  };
  const said = JSON.stringify(hello);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => say({ hello }), [said]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => (up && shared ? shared.listen((together) => say({ together })) : undefined), [up, shared]);
  return (
    <WebView
      ref={view}
      source={{ uri: url, ...(headers ? { headers } : {}) }}
      accessibilityLabel={title}
      injectedJavaScriptBeforeContentLoaded={BRIDGE}
      onMessage={hear}
      onError={onFail}
      onHttpError={onFail}
      onShouldStartLoadWithRequest={(r) => r.url === url}
      incognito
      cacheEnabled={false}
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      domStorageEnabled={false}
      allowFileAccess={false}
      geolocationEnabled={false}
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      mediaCapturePermissionGrantType="deny"
      style={{ flex: 1, backgroundColor: 'transparent' }}
      testID="store-frame"
    />
  );
}
