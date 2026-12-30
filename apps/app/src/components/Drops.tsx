/**
 * The Drops side of YuhVids and the drop player (open build list B8; owner, 2026-12-23: option A; rule "yuhdrop").
 *
 * The Drops side lists the newest drops this person may watch as `DropCard`s. A drop plays everyone's own picture side
 * by side, lined up by when each phone started recording: a person is clear and heard once they said yes, and blurred
 * and muted until then; someone removed stays blurred, muted and nameless. The people in a drop find Remove me here,
 * and its starter Withdraw everywhere. Nothing is encoded anywhere: each picture is the file its own phone sent.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, Pressable, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { WordKey } from '@yuhshi/i18n';
import { cinemaFor, parts, promptMs, space } from '@yuhshi/tokens';

/** Words over a picture stay on the night glass in both themes. */
const ON_PICTURE = cinemaFor('dark');
import { Button, Choice, Flag, Icon, KeyboardRoom, KeyboardScroll, PassThroughPill, PassThroughTile, PassThroughTools, IconButton, ProgressSpark, Skeleton, Text, useCinema, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { DropCard } from './DropCard';
import { cleanCountries, type DropKind, type DropSummary } from '../drops';
import { tileLayout } from '../calls/tiles';
import { canCut, cutLengths, makeCut } from '../calls/drop-cut';
import { editVideo } from '../create/video/host';
import { preparePost, requestCreate } from '../viewer-bus';
import { shareInvite } from '../invite';
import { needChoice } from '../needs';

type Listed = DropSummary & { live?: boolean; /** Its address on yuhshi.com, once it is out for everyone. */ link?: string | null; you?: { answer: string; starter: boolean } | null };
export type PlanPerson = { userId: string | null; displayName: string | null; username: string | null; country: string | null; clear: boolean; heard: boolean; offsetMs: number; seconds: number | null; file: string };
export type Plan = { seconds: number; people: PlanPerson[] };

/** Where one person's picture is at time `t` (seconds into the drop): before it starts, playing at, or after it ends. */
export function placeIn(p: Pick<PlanPerson, 'offsetMs' | 'seconds'>, t: number): { state: 'before' } | { state: 'at'; at: number } | { state: 'after' } {
  const at = t - p.offsetMs / 1000;
  if (at < 0) return { state: 'before' };
  if (p.seconds !== null && at > p.seconds) return { state: 'after' };
  return { state: 'at', at };
}
/** A picture this far from where it should be is moved back into step. */
export const DRIFT_S = 0.4;

/** The Drops side: the newest drops, as cards; empty and problems say so in place. */
export function DropsSide({ empty }: { empty: React.ReactNode }) {
  const { w, session } = useApp();
  const { edge } = useSpacing();
  const [list, setList] = useState<Listed[] | null>(null);
  const [problem, setProblem] = useState<'offline' | 'server' | null>(null);
  const load = useCallback(async () => {
    setProblem(null);
    const r = await session.api.get<{ drops: Listed[] }>('/v1/drops');
    if (r.ok) setList(r.data.drops);
    else setProblem(r.kind === 'offline' ? 'offline' : 'server');
  }, [session]);
  useEffect(() => {
    void load();
  }, [load]);
  const cinema = useCinema();
  if (problem) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.md, padding: edge }} testID="drops-problem">
        <Icon name={problem === 'offline' ? 'offline' : 'redo'} color={cinema.ink} />
        <Text variant="body.primary" color={cinema.ink} align="center">{w.t(problem === 'offline' ? 'drops.card.offline' : 'drops.card.problem')}</Text>
        <View style={{ alignSelf: 'center' }}>
          <Button size="sm" label={w.t('common.tryAgain')} onPress={() => void load()} testID="drops-retry" />
        </View>
      </View>
    );
  }
  if (!list) {
    return (
      <View style={{ flex: 1, padding: edge, gap: space.sm }} testID="drops-loading">
        <Skeleton shape="text" rows={3} />
      </View>
    );
  }
  if (!list.length) return <>{empty}</>;
  return (
    <KeyboardScroll contentContainerStyle={{ padding: edge, gap: space.sm, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }} accessibilityLabel={w.t('drops.listLabel')} testID="drops-list">
      {list.map((d) => (
        <DropCard key={d.id} id={d.id} />
      ))}
    </KeyboardScroll>
  );
}

function Tile({ person, base, t, playing, muted, width, height, index }: { person: PlanPerson; base: string; t: number; playing: boolean; muted: boolean; width: number; height: number; index: number }) {
  const { w } = useApp();
  const cinema = useCinema();
  // Sound only from people who said yes (a blurred copy has none), and only if this person didn't choose muted.
  const chosenMute = muted || !person.heard;
  const player = useVideoPlayer({ uri: `${base}${person.file}` }, (p) => {
    p.loop = false;
    p.muted = chosenMute;
  });
  const place = placeIn(person, t);
  useEffect(() => {
    player.muted = chosenMute;
  }, [player, chosenMute]);
  useEffect(() => {
    if (place.state !== 'at') {
      player.pause();
      return;
    }
    if (Math.abs(player.currentTime - place.at) > DRIFT_S) player.currentTime = place.at;
    if (playing) player.play();
    else player.pause();
  }, [player, playing, place.state, place.state === 'at' ? Math.round(place.at) : -1]); // eslint-disable-line react-hooks/exhaustive-deps
  const who = person.displayName ?? (person.username ? `@${person.username}` : null);
  const words = !person.userId ? w.t('drops.hidden') : person.clear ? who : w.t('drops.blurred', { name: who ?? '' });
  return (
    <View style={{ width, height, borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: cinema.glassStrong }} accessibilityLabel={words ?? undefined} testID={`drop-tile-${index}`}>
      <VideoView playsInline player={player} nativeControls={false} contentFit="cover" style={{ width: '100%', height: '100%' }} />
      {/* The name sits on a small dark glass over the picture, so it reads on any picture in both themes. */}
      <View pointerEvents="none" style={{ position: 'absolute', start: space.xs, bottom: space.xs, maxWidth: width - space.xs * 2, flexDirection: 'row', alignItems: 'center', gap: space.xxs, paddingHorizontal: space.xs, paddingVertical: space.xxs, borderRadius: parts.passThrough.pillRadius, backgroundColor: ON_PICTURE.glassStrong }}>
        {person.country ? <Flag code={person.country} size={16} /> : null}
        <Text variant="meta.footnote" color={ON_PICTURE.ink} style={{ flexShrink: 1 }}>{words}</Text>
      </View>
    </View>
  );
}

/** One drop, full screen. */
export function DropPlayer({ id, onClose }: { id: string; onClose: () => void }) {
  const { w, session, platform, prefs } = useApp();
  const insets = useSafeAreaInsets();
  const { edge } = useSpacing();
  const { width, height } = useWindowDimensions();
  const cinema = useCinema();
  const [drop, setDrop] = useState<Listed | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [gone, setGone] = useState<'withdrawn' | 'unavailable' | 'offline' | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [confirm, setConfirm] = useState<null | 'withdraw' | 'remove'>(null);
  // Cutting a YuhGlint or YuhYarn (open build list B8): only for people shown clearly in it.
  const [cutting, setCutting] = useState<null | { format: 'glints' | 'yarns'; seconds: number | null; from: number; share: number | null }>(null);
  // YuhEdit is drawn in the app's page, so this window steps aside while it is open (M4, 2026-12-24), as YuhDuet's does.
  const [editing, setEditing] = useState(false);
  const stopCut = useRef<AbortController | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const [copied, setCopied] = useState(false);
  const shareIt = async () => {
    if (!drop?.link) return;
    if ((await shareInvite(drop.link, drop.title ?? w.t(`video.from.${drop.kind}` as WordKey))) !== 'copied') return;
    setCopied(true);
    AccessibilityInfo.announceForAccessibility(w.t('pub.linkCopied'));
    setTimeout(() => setCopied(false), promptMs * 2);
  };
  const load = useCallback(async () => {
    const [d, p] = await Promise.all([session.api.get<Listed>(`/v1/drops/${id}`), session.api.get<Plan>(`/v1/drops/${id}/plan`)]);
    if (!d.ok || !p.ok) {
      const r = !d.ok ? d : (p as Extract<typeof p, { ok: false }>);
      setGone(r.status === 410 ? 'withdrawn' : r.kind === 'offline' ? 'offline' : 'unavailable');
      return;
    }
    setDrop(d.data);
    setPlan(p.data);
  }, [id, session]);
  useEffect(() => {
    void load();
  }, [load]);

  // The drop's own clock; every picture follows it.
  const last = useRef(Date.now());
  useEffect(() => {
    if (!playing || !plan) return;
    last.current = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const step = (now - last.current) / 1000;
      last.current = now;
      setT((x) => {
        const next = x + step;
        if (next >= plan.seconds) {
          setPlaying(false);
          return plan.seconds;
        }
        return next;
      });
    }, 250);
    return () => clearInterval(timer);
  }, [playing, plan]);

  const people = plan?.people ?? [];
  const grid = useMemo(() => tileLayout(Math.max(1, people.length), area.w || width - 2 * edge, area.h || height * 0.6, space.xs), [people.length, area, width, height, edge]);
  const countries = cleanCountries(drop?.countries ?? []).slice(0, 3);
  const you = drop?.you ?? null;

  const withdraw = async () => {
    setConfirm(null);
    const r = await session.api.post(`/v1/drops/${id}/withdraw`);
    if (r.ok) setGone('withdrawn');
    else setNote(r.kind === 'offline' ? w.t('drops.offline') : (r.message ?? w.t('drops.sendFailed')));
  };
  const removeMe = async () => {
    setConfirm(null);
    const r = await session.api.post(`/v1/drops/${id}/remove-me`);
    if (r.ok) {
      setNote(w.t('drops.removed'));
      void load();
    } else setNote(r.kind === 'offline' ? w.t('drops.offline') : (r.message ?? w.t('drops.sendFailed')));
  };

  const share = plan && plan.seconds > 0 ? Math.min(1, t / plan.seconds) : 0;
  const mayCut = Boolean(you && (you.answer === 'starter' || you.answer === 'yes'));
  const lengths = cutting && plan ? cutLengths(cutting.format, cutting.from, plan.seconds) : [];
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const openCut = () => {
    setPlaying(false);
    setCutting({ format: 'glints', seconds: null, from: Math.floor(t), share: null });
  };
  const makeIt = async () => {
    if (!cutting || !plan) return;
    const seconds = cutting.seconds ?? lengths[0];
    if (!seconds) return;
    const stop = new AbortController();
    stopCut.current = stop;
    setCutting({ ...cutting, seconds, share: 0 });
    const made = await makeCut({ base: platform.apiBase, people: plan.people, from: cutting.from, seconds, signal: stop.signal, onProgress: (x) => setCutting((c) => (c ? { ...c, share: x } : c)) });
    stopCut.current = null;
    if (!made) return setCutting((c) => (c ? { ...c, share: null } : c));
    const format = cutting.format;
    setCutting(null);
    // Then YuhEdit and YuhStudio, like every video (rule "yuhstudio"), labelled with this drop.
    setEditing(true);
    const edited = await editVideo(made.blob).finally(() => setEditing(false));
    if (!edited) return;
    const blob = edited === 'as-chosen' ? made.blob : edited.blob;
    preparePost({ format, parts: [blob], type: edited === 'as-chosen' ? made.type : 'video/mp4', seconds: edited === 'as-chosen' ? made.seconds : edited.seconds, caption: drop?.title ?? '', topic: null, hashtags: [], clipIds: [], draftId: null, fromDrop: id, ...(edited !== 'as-chosen' && edited.music ? { music: true, ...(edited.musicTrack ? { musicTrack: edited.musicTrack } : {}) } : {}) });
    onClose();
    requestCreate(format, null, null, { post: true });
  };
  return (
    <Modal visible={!editing} animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <KeyboardRoom style={{ flex: 1, backgroundColor: cinema.background }}>
        <View style={{ flex: 1, paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.sm, paddingHorizontal: edge, gap: space.sm }} testID="drop-player">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <IconButton icon="close" color={cinema.ink} accessibilityLabel={w.t('drops.close')} onPress={onClose} testID="drop-close" />
            {drop ? (
              <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
                <Text variant="heading.card" color={cinema.ink} style={{ flexShrink: 1 }}>{w.t(`video.from.${drop.kind as DropKind}` as WordKey)}</Text>
                {countries.map((c) => (
                  <Flag key={c} code={c} size={20} />
                ))}
              </View>
            ) : null}
            {drop?.link && !gone ? <View><IconButton icon={copied ? 'check' : 'share'} color={cinema.ink} accessibilityLabel={w.t(copied ? 'pub.linkCopied' : 'drops.share')} onPress={() => void shareIt()} testID="drop-share" /></View> : null}
          </View>
          {drop?.title ? <Text variant="body.primary" color={cinema.ink} numberOfLines={2}>{drop.title}</Text> : null}

          <View style={{ flex: 1, minHeight: 0 }} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
            {gone ? (
              <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: space.md }} testID={`drop-gone-${gone}`}>
                <Icon name={gone === 'offline' ? 'offline' : 'hide'} color={cinema.ink} />
                <Text variant="body.primary" color={cinema.ink} align="center">{w.t(gone === 'withdrawn' ? 'drops.card.withdrawn' : gone === 'offline' ? 'drops.card.offline' : 'drops.card.unavailable')}</Text>
                {gone === 'offline' ? (
                  <View style={{ alignSelf: 'center' }}>
                    <Button size="sm" label={w.t('common.tryAgain')} onPress={() => (setGone(null), void load())} testID="drop-retry" />
                  </View>
                ) : null}
              </View>
            ) : !plan ? (
              <Skeleton shape="text" rows={4} />
            ) : (
              <KeyboardScroll contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, justifyContent: 'center', alignContent: 'center', flexGrow: 1 }} scrollEnabled={grid.scroll}>
                {people.map((p, i) => (
                  <Tile key={p.file} person={p} base={platform.apiBase} t={t} playing={playing} muted={prefs.videoMuted === true} width={grid.w} height={grid.h} index={i} />
                ))}
              </KeyboardScroll>
            )}
          </View>

          {plan && !gone ? (
            <View style={{ gap: space.sm }}>
              {/* The drop's line, with YuhShi's one playhead (rule 64). */}
              <Pressable
                accessibilityRole="adjustable"
                accessibilityLabel={w.t('drops.playerTitle')}
                accessibilityValue={{ min: 0, max: Math.round(plan.seconds), now: Math.round(t) }}
                onPress={(e) => {
                  const x = e.nativeEvent.locationX;
                  if (area.w) setT(Math.max(0, Math.min(plan.seconds, (x / area.w) * plan.seconds)));
                }}
                style={{ height: 44, justifyContent: 'center', direction: 'ltr' }}
                testID="drop-line"
              >
                <View style={{ height: parts.scrub.line, borderRadius: parts.scrub.line, backgroundColor: cinema.glassBorder }}>
                  <View style={{ width: `${share * 100}%`, height: parts.scrub.line, borderRadius: parts.scrub.line, backgroundColor: cinema.ink }} />
                </View>
                <ProgressSpark moving={playing} style={{ position: 'absolute', left: `${share * 100}%` }} />
              </Pressable>
              <PassThroughTools testID="drop-tools">
                <PassThroughTile icon={playing ? 'pause' : 'play'} main label={w.t(playing ? 'drops.pause' : 'drops.play')} onPress={() => (t >= plan.seconds ? (setT(0), setPlaying(true)) : setPlaying((v) => !v))} compactIcon testID="drop-play" />
                {you && !you.starter && you.answer !== 'removed' ? <PassThroughTile icon="hide" label={w.t('drops.removeMe')} onPress={() => setConfirm('remove')} compactIcon testID="drop-player-remove-me" /> : null}
                {mayCut ? <PassThroughTile icon="trim" label={w.t('drops.cut')} accessibilityLabel={w.t('drops.cutLabel')} onPress={openCut} compactIcon testID="drop-cut" /> : null}
                {you?.starter ? <PassThroughTile icon="delete" label={w.t('drops.withdraw')} onPress={() => setConfirm('withdraw')} compactIcon testID="drop-withdraw" /> : null}
              </PassThroughTools>
              {you?.answer === 'asked' ? <PassThroughPill icon="time-capsule" label={w.t('drops.waitingForYou')} testID="drop-waiting-you" /> : null}
              {note ? (
                <Text variant="meta.footnote" color={cinema.inkSoft} align="center" accessibilityLiveRegion="polite" testID="drop-player-note">
                  {note}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        <AppSheet
          open={cutting !== null}
          title={w.t('drops.cutTitle')}
          onClose={() => {
            stopCut.current?.abort();
            setCutting(null);
          }}
          testID="drop-cut-sheet"
        >
          {cutting ? (
            <View style={{ gap: space.md, paddingBottom: space.sm }}>
              <Text variant="body.secondary" tone="secondary">{w.t('drops.cutLine')}</Text>
              {!canCut() ? (
                <Text variant="body.secondary" testID="drop-cut-cant">{w.t('drops.cutCant')}</Text>
              ) : cutting.share !== null ? (
                <View style={{ gap: space.sm }} accessibilityLiveRegion="polite">
                  <Text variant="body.primary" testID="drop-cutting">{w.t('drops.cutting', { percent: Math.round(cutting.share * 100) })}</Text>
                  <Button variant="secondary" label={w.t('drops.cutStop')} onPress={() => stopCut.current?.abort()} testID="drop-cut-stop" />
                </View>
              ) : (
                <>
                  <Choice label={w.t('drops.cutKind')} value={cutting.format} onChange={(v: string) => setCutting({ ...cutting, format: v as 'glints' | 'yarns', seconds: null })} options={(['glints', 'yarns'] as const).map((f) => ({ value: f, label: w.t(`video.kind.${f}` as WordKey) }))} flush testID="drop-cut-kind" />
                  <Text variant="body.secondary" testID="drop-cut-from">{w.t('drops.cutFrom', { at: clock(cutting.from) })}</Text>
                  {lengths.length ? (
                    <Choice order={{ fixed: 'scale' }} label={w.t('drops.cutLength')} value={String(cutting.seconds ?? lengths[0])} onChange={(v: string) => setCutting({ ...cutting, seconds: Number(v) })} options={lengths.map((n) => ({ value: String(n), label: w.t('video.length', { seconds: n }) }))} flush testID="drop-cut-length" />
                  ) : (
                    <Text variant="body.secondary" testID="drop-cut-short">{w.t('drops.cutTooShort')}</Text>
                  )}
                  <Button label={w.t('drops.cutGo')} needs={[needChoice(w, lengths.length)]} onPress={() => void makeIt()} testID="drop-cut-go" />
                </>
              )}
            </View>
          ) : null}
        </AppSheet>

        <AppSheet open={confirm !== null} title={w.t(confirm === 'withdraw' ? 'drops.withdraw' : 'drops.removeMe')} onClose={() => setConfirm(null)} testID="drop-confirm">
          <View style={{ gap: space.md, paddingBottom: space.sm }}>
            <Text variant="body.secondary" tone="secondary">{w.t(confirm === 'withdraw' ? 'drops.withdrawLine' : 'drops.askLine')}</Text>
            <Button variant="destructive" fullWidth label={w.t(confirm === 'withdraw' ? 'drops.withdraw' : 'drops.removeMe')} onPress={() => void (confirm === 'withdraw' ? withdraw() : removeMe())} testID="drop-confirm-go" />
          </View>
        </AppSheet>
      </KeyboardRoom>
    </Modal>
  );
}
