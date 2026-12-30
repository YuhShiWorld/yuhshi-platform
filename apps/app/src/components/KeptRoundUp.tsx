/** The round-up kept on this device, to watch with no connection (build session M1; ../round-up-offline.ts). */
import { useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { radius, space } from '@yuhshi/tokens';
import { Banner, Row, Skeleton, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { readDownload, type Download } from '../downloads';
import { useEvenVolume } from '../even-volume';
import { keptRoundUp } from '../round-up-offline';
import { Padded, Section } from './Chrome';

export function useKeptRoundUp(): Download[] {
  const { snap } = useApp();
  const me = snap.me?.userId ?? '';
  const [kept, setKept] = useState<Download[]>([]);
  useEffect(() => {
    let on = true;
    void keptRoundUp(me).then((l) => on && setKept(l)).catch(() => undefined);
    return () => void (on = false);
  }, [me]);
  return kept;
}

export function KeptRoundUp({ items }: { items: Download[] }) {
  const { w } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <Padded><Banner tone="info" icon="offline" message={w.t('news.keptHere')} testID="news-kept" /></Padded>
      <Section>
        {items.map((d) => (
          <View key={d.id}>
            <Row icon={open === d.id ? 'collapse' : 'video'} title={d.title ?? w.t('video.untitled', { name: d.creator })} detail={d.creator} action onPress={() => setOpen(open === d.id ? null : d.id)} testID={`news-kept-${d.id}`} />
            {open === d.id ? <Padded><View style={{ paddingVertical: space.md }}><Player d={d} /></View></Padded> : null}
          </View>
        ))}
      </Section>
    </>
  );
}

/** Opened from its sealed copy, in memory only for as long as it is open. */
function Player({ d }: { d: Download }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    void (async () => {
      const sealer = await session.fileSealer();
      const sealed = await readDownload(d.id);
      const plain = sealer && sealed ? await sealer.openBytes(sealed) : null;
      if (gone) return;
      if (!plain) return setFailed(true);
      url = URL.createObjectURL(new Blob([plain as BlobPart], { type: 'video/mp4' }));
      setUri(url);
    })().catch(() => setFailed(true));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [d.id, session]);
  if (failed) return <Text variant="body.secondary" tone="secondary">{w.t('video.downloadLocked')}</Text>;
  if (!uri) return <Skeleton shape="list" rows={1} />;
  const style = { width: '100%' as const, maxWidth: Math.round(Math.min(480, height * 0.6) * d.aspect), aspectRatio: d.aspect, alignSelf: 'center' as const, borderRadius: radius.md, backgroundColor: colors.background.secondary, overflow: 'hidden' as const };
  return <Film uri={uri} label={d.title ?? w.t('video.untitled', { name: d.creator })} style={style} d={d} />;
}
/** Starts with its sound when the person presses play. */
function Film({ uri, label, style, d }: { uri: string; label: string; style: object; d: Download }) {
  const { prefs } = useApp();
  const player = useVideoPlayer({ uri }, (p) => {
    p.loop = false;
    p.muted = prefs.videoMuted === true;
  });
  useEvenVolume(player, d.loudness ?? null);
  return <VideoView playsInline player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={style} />;
}
