/**
 * A video's still or chosen thumbnail as a picture behind a card (YuhVids, YuhHome). Shared so YuhHome, the first
 * screen, draws its cards without loading the video viewer.
 */
import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { useApp } from '../context';

export function StillImage({ id, cover = false, blur, thumb = false, full = false }: { id: string; cover?: boolean; blur?: number; thumb?: boolean; /** As bright as the video it stands in for. */ full?: boolean }) {
  const { platform } = useApp();
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  if (failed) return null;
  return (
    <Image
      source={{ uri: `${platform.apiBase}/v1/videos/${id}/${thumb ? 'thumbnail' : 'still'}`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }}
      resizeMode={cover ? 'cover' : 'contain'}
      blurRadius={blur}
      onError={() => setFailed(true)}
      accessible={false}
      aria-hidden
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: full ? 1 : 0.85 }}
      testID={`still-image-${id}`}
    />
  );
}

/**
 * A checked picture from YuhShi's server behind a card: a YuhPub's or YuhEvent's live picture, or a YuhEvent's cover
 * (owner, 2026-12-19). Nothing is drawn if it can't be fetched, so the card keeps its colour and initials.
 */
export function PictureImage({ path, testID, onFail }: { path: string; testID?: string; onFail?: () => void }) {
  const { platform } = useApp();
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  useEffect(() => setFailed(false), [path]);
  if (failed) return null;
  return (
    <Image
      source={{ uri: `${platform.apiBase}${path}`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }}
      resizeMode="cover"
      onError={() => {
        setFailed(true);
        onFail?.();
      }}
      accessible={false}
      aria-hidden
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      testID={testID}
    />
  );
}
