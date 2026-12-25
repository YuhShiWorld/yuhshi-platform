import { useEffect, useState, type ReactNode } from 'react';
import { PixelRatio, Platform, View } from 'react-native';
import { previewUrl, type LinkPreview } from '@yuhshi/registers/link-previews';
import { parts, space } from '@yuhshi/tokens';
import { LinkCard, Skeleton, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { openOutside } from '../outside';

/**
 * Link previews in every writing bar and thread (owner, 2026-12-18: "allow for link pasting ... automatically make a
 * preview of what ever is in the link with preview size same as that of Facebook ... through out the YuhShi
 * ecosystem"; registers/link-previews.v1.json). The first web address in the words gets Facebook's card, made by
 * YuhShi's server; each address is asked for once while the app is open, and offline nothing is asked.
 */
const cache = new Map<string, LinkPreview | null | Promise<LinkPreview | null>>();

export function useLinkPreview(url: string | null): LinkPreview | null | 'waiting' {
  const { session, snap } = useApp();
  const offline = snap.connection === 'offline';
  const known = url ? cache.get(url) : null;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!url || offline || cache.has(url)) return;
    const p = session.api.get<{ preview: LinkPreview | null }>(`/v1/link-previews?url=${encodeURIComponent(url)}`).then((r) => {
      const v = r.ok ? r.data.preview : null;
      // A failed ask (offline, the server busy) is asked again next time; an answer is kept.
      if (r.ok) cache.set(url, v);
      else cache.delete(url);
      return v;
    });
    cache.set(url, p);
    let live = true;
    void p.then(() => live && tick((n) => n + 1));
    return () => {
      live = false;
    };
  }, [url, offline, session]);
  if (!url) return null;
  if (known instanceof Promise || (known === undefined && !offline)) return 'waiting';
  return known ?? null;
}

/** The card for the words' first web address, or nothing. `writing`: the card over the box while writing. */
export function LinkPreviewFor({ words, testID = 'link-preview', writing = false, compact = false }: { words: string | null | undefined; testID?: string; writing?: boolean; compact?: boolean }) {
  const { platform } = useApp();
  const url = previewUrl(words);
  const p = useLinkPreview(url);
  if (!url || !p) return null;
  // Its shape shows at once while the server reads the page (rule 35), only while writing (a thread never jumps).
  if (p === 'waiting') return writing ? <View style={{ maxWidth: parts.linkPreview.maxWidth }}><Skeleton shape="text" rows={2} /></View> : null;
  // The picture's width for this screen: 640 on most phones, 320 where pixels are few.
  const width = PixelRatio.get() >= 2 || Platform.OS === 'web' ? 640 : 320;
  const imageUri = p.image ? `${platform.apiBase}/v1/link-previews/${p.image.id}/image?w=${width}` : null;
  return <LinkCard preview={p} imageUri={imageUri} compact={compact} onOpen={() => openOutside(p.url, 'person')} testID={testID} />;
}

/**
 * What a writing bar passes as `link`: while there is a web address in the words, its card in Facebook's compact row
 * (the keyboard leaves little room; the sent card is the full one), else nothing.
 */
export function linkWhileWriting(words: string, testID: string): ReactNode {
  return previewUrl(words) ? <LinkPreviewFor words={words} writing compact testID={testID} /> : null;
}

/** Under a list row of people's words (YuhSpace posts, chat and replies, YuhKin posts): the card, in from the row's edges. */
export function RowLink({ words, testID }: { words: string | null | undefined; testID: string }) {
  const { rowInline } = useSpacing();
  if (!previewUrl(words)) return null;
  return (
    <View style={{ paddingHorizontal: rowInline, paddingBottom: space.sm }}>
      <LinkPreviewFor words={words} testID={testID} />
    </View>
  );
}
