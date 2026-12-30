/**
 * Your YuhPub replays (registers/pub.v1.json replay; rule 48): the YuhPubs you recorded with Keep a replay, for you
 * alone. Each is checked like any upload first (the image scan and the copyright check), then kept 30 days unless you
 * keep it; parts whose sound matched a registered song are named so you can deal with them before using it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Row, Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { EarlierOutside } from '../components/LiveElsewhere';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';

type Replay = { id: string; title: string | null; startedAt: string; status: 'recording' | 'checking' | 'ready' | 'removed' | 'escalated' | 'failed' | 'expired'; seconds: number | null; until: string | null; rule: string | null; sound: { from: number; to: number; title?: string }[] };

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function PubReplays() {
  const { w, session } = useApp();
  const [items, setItems] = useState<Replay[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Replay | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<{ replays: Replay[] }>('/v1/pub/replays');
    if (!r.ok) return setFailed(true);
    setFailed(false);
    setItems(r.data.replays.filter((x) => x.status !== 'expired'));
  }, [session]);
  useEffect(() => {
    void load();
  }, [load]);
  // Checking finishes on its own: look again every few seconds while any is recording or being checked.
  useEffect(() => {
    if (!items?.some((x) => x.status === 'recording' || x.status === 'checking')) return;
    const t = setTimeout(() => void load(), 5000);
    return () => clearTimeout(t);
  }, [items, load]);
  const detail = (x: Replay) => {
    const when = w.date(x.startedAt);
    if (x.status === 'recording') return `${when} · ${w.t('replays.recording')}`;
    if (x.status === 'checking') return `${when} · ${w.t('replays.checking')}`;
    if (x.status === 'failed') return `${when} · ${w.t('replays.failed')}`;
    if (x.status === 'removed' || x.status === 'escalated') return `${when} · ${w.t('replays.removed')}`;
    // Replays run up to 4 hours: minutes read better than seconds once past a minute.
    const length = x.seconds ? (x.seconds < 60 ? w.t('video.length', { seconds: x.seconds }) : w.tn('replays.minutes', Math.round(x.seconds / 60))) : null;
    return [when, length, x.until ? w.t('replays.until', { date: w.date(x.until) }) : w.t('replays.kept')].filter(Boolean).join(' · ');
  };
  return (
    <Page testID="pub-replays">
      <Padded>
        <Text variant="body.secondary" tone="secondary">{w.t('replays.intro')}</Text>
      </Padded>
      {failed ? <Padded><Banner tone="warning" icon="weak-connection" message={w.t('video.needsConnection')} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="pub-replays-failed" /></Padded> : null}
      <Section>
        {items === null ? (
          failed ? null : <Padded><Skeleton shape="list" /></Padded>
        ) : items.length === 0 ? (
          <Padded><Text variant="body.secondary" tone="secondary" testID="pub-replays-empty">{w.t('replays.empty')}</Text></Padded>
        ) : (
          items.map((x) => (
            <Row
              key={x.id}
              icon={x.status === 'ready' ? 'video' : x.status === 'failed' ? 'close' : x.status === 'removed' || x.status === 'escalated' ? 'safety' : 'pending'}
              title={x.title ?? w.t('replays.untitled')}
              detail={detail(x)}
              onPress={() => {
                setAsking(false);
                setNote(null);
                setOpen(x);
              }}
              testID={`pub-replay-${x.id}`}
            />
          ))
        )}
      </Section>
      <EarlierOutside />
      <AppSheet open={Boolean(open)} title={open?.title ?? w.t('replays.untitled')} onClose={() => setOpen(null)} testID="pub-replay-sheet">
        {open ? (
          <View style={{ gap: space.md }}>
            {open.status === 'ready' ? <ReplayPlayer id={open.id} label={open.title ?? w.t('replays.untitled')} /> : null}
            {open.status === 'removed' || open.status === 'escalated' ? <Banner tone="warning" icon="safety" message={w.t('replays.removedLine')} testID="pub-replay-removed" /> : null}
            {open.status === 'failed' ? <Banner tone="info" icon="close" message={w.t('replays.failedLine')} testID="pub-replay-failed" /> : null}
            {open.status === 'checking' || open.status === 'recording' ? <Text variant="body.secondary" tone="secondary">{w.t('replays.checkingLine')}</Text> : null}
            {open.sound.length ? (
              <Banner
                tone="warning"
                icon="music"
                message={w.t('replays.sound', { parts: open.sound.map((p) => w.t('replays.part', { from: clock(p.from), to: clock(Math.ceil(p.to)) })).join('; ') })}
                testID="pub-replay-sound"
              />
            ) : null}
            {note ? <Banner tone="warning" icon="storage" message={note} testID="pub-replay-note" /> : null}
            {open.status === 'ready' && open.until ? <Button fullWidth variant="secondary" icon="check" label={w.t('replays.keep')} onPress={async () => { const r = await session.api.post(`/v1/pub/replays/${open.id}/keep`); if (!r.ok) return setNote(r.kind === 'offline' ? w.t('video.needsConnection') : r.field === 'storage' ? w.t('kept.noRoom') : (r.message ?? w.t('common.somethingWrong'))); setOpen(null); void load(); }} testID="pub-replay-keep" /> : null}
            {asking ? (
              <View style={{ gap: space.sm }} testID="pub-replay-ask">
                <Text variant="body.primary">{w.t('replays.deleteSure')}</Text>
                <Button fullWidth variant="destructive" icon="delete" label={w.t('video.delete')} onPress={async () => { await session.api.del(`/v1/pub/replays/${open.id}`); setOpen(null); void load(); }} testID="pub-replay-delete-yes" />
              </View>
            ) : (
              <Button fullWidth variant="destructive" icon="delete" label={w.t('video.delete')} onPress={() => setAsking(true)} testID="pub-replay-delete" />
            )}
          </View>
        ) : null}
      </AppSheet>
    </Page>
  );
}

/** Plays the replay with sound (rule 22), signed in on every device: the cookie on the web, the token in the apps. */
function ReplayPlayer({ id, label }: { id: string; label: string }) {
  const { platform, prefs } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  const source = useMemo(() => ({ uri: `${platform.apiBase}/v1/pub/replays/${id}/file`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }), [platform, id, token]);
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    // With sound, unless the person chose to start videos muted (rule "autoplay-sound").
    p.muted = prefs.videoMuted === true;
    p.play();
  });
  return <VideoView playsInline player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={{ width: '100%', aspectRatio: 16 / 9 }} testID={`pub-replay-player-${id}`} />;
}
