import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Image, Platform, Pressable, ScrollView, Switch, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEvenVolume, type Level } from '../even-volume';
import { newId } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { countries } from '@yuhshi/registers';
import { captionTracksFor, formatsFor, video, videoFormat, type Captions, type VideoFormatId } from '@yuhshi/registers/video';
import { control, gradients, motion, parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Check, Choice, GlassButton, handleText, Icon, PersonName, Row, Skeleton, Text, TextField, useCinema, useSpacing, useTheme, type CinemaColors, type IconName } from '@yuhshi/ui';
import { useStage } from '../stage';
import { AmbientGlow, ControlsPanel, Locked, RadialMenu, radialFits, usePlayerState, type Handle, type RadialAction } from './watch-tools';
import { useReducedMotion } from '../reduced-motion';
import { CaptionEditor, CaptionLines, captionCount, useFileSource } from './captions';
import { SaveVideoButton } from '../components/TurnMedia';
import { canSaveVideo } from '../save/save-video';
import { canShareOut, shareOut } from '../save/share-out';
import { partsFor, platformsFor } from '@yuhshi/registers/platforms';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { editVideo } from '../create/video/host';
import { mbPerMinute, playPlan, type Copies, type Quality } from '../video-data';
import { secondsOf } from '../video-length';
import { addDownload, bytesUsed, downloadsSupported, listDownloads, readDownload, removeDownload, tidyDownloads, type Download } from '../downloads';
import { canMeet } from './Yuhshi';
import { TabHome } from './TabHome';
import type { Navigate } from './Shell';

/**
 * YuhGlints and YuhYarns in Discover (Master Blueprint L28; registers/video.v1.json). Videos come in sets that end:
 * never an endless feed, nothing plays next by itself, a new set only on a tap. Data Saver is the default: on mobile
 * data a video waits for a tap with its size said. Reactions and Keep up with are private and go through the outbox,
 * so they work offline; watching and posting need a connection and say so.
 */
type Format = 'glints' | 'yarns';
type Creator = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type Item = {
  id: string;
  format: Format;
  seconds: number;
  aspect: number;
  title: string | null;
  description: string | null;
  country: string | null;
  creator: Creator | null;
  copies: Copies;
  comments: 'everyone' | 'connected' | 'off';
  mine?: { reaction: string | null; keepingUp: boolean };
  /** Even volume: how loud it is and the turn-down every player applies. */
  loudness?: Level | null;
  /** Captions in up to two languages (registers/video.v1.json captions). */
  captions?: Captions | null;
  /** Save to phone: whether the creator lets people save it (off by default). */
  saveable?: boolean;
  /** A small still from the video, shown under Data Saver before it plays. */
  still?: { bytes: number } | null;
};
type SetView = { format: Format; kind: string; size: number; items: Item[]; countries: number; complete: boolean };
type SetKind = 'fresh' | 'country' | 'different' | 'keep-up';
const FORMATS: Format[] = ['glints', 'yarns'];
const REACTIONS = video.reactions.kinds as readonly string[];

/** "YuhGlints (Short Videos)": the name never translated, the plain word in the person's language (L1). */
export function formatName(w: ReturnType<typeof useApp>['w'], f: Format, plain = true): string {
  const name = videoFormat(f).name;
  return plain ? `${name} (${w.t(`video.plain.${f}` as WordKey)})` : name;
}

function nameOf(c: Creator | null | undefined, fallback: string): string {
  return c?.displayName ?? c?.username ?? fallback;
}

export function DiscoverHome({ nav }: { nav: Navigate }) {
  const { w, session, snap, country, prefs } = useApp();
  const [format, setFormat] = useState<Format>('glints');
  const [set, setSet] = useState<SetView | null>(null);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const offline = snap.connection === 'offline';

  async function load(kind: SetKind, where?: string) {
    setBusy(true);
    setProblem(null);
    const q = `format=${format}&kind=${kind}${where ? `&country=${where}` : ''}`;
    const r = await session.api.get<{ set: SetView }>(`/v1/videos/sets?${q}`);
    setBusy(false);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    setSet(r.data.set);
    setAt(0);
  }
  // Watched once moved past: recorded only for making sets (history can be paused in Video settings).
  const next = () => {
    const item = set?.items[at];
    if (item) void session.api.post(`/v1/videos/${item.id}/seen`);
    setAt((n) => n + 1);
  };
  const item = set?.items[at] ?? null;
  const ended = set !== null && at >= set.items.length;
  const others = Object.keys((countries as { countries: Record<string, unknown> }).countries).filter((c) => c !== country);
  // Premium Fusion: a set plays on the stage, over the whole app, until the person leaves it.
  useStage(
    set !== null && set.items.length > 0 ? (
      ended ? (
        <SetEnd
          set={set}
          busy={busy}
          offline={offline}
          others={others}
          place={place}
          onAgain={() => void load('fresh')}
          onCountry={(c) => {
            setPlace(c);
            void load('country', c);
          }}
          onDifferent={() => void load('different')}
          onYuhshi={() => {
            setSet(null);
            nav.switchTo('yuhshi');
          }}
          onDone={() => setSet(null)}
        />
      ) : item ? (
        <Watch key={item.id} item={item} at={at} total={set.items.length} nav={nav} onNext={next} onPrevious={() => setAt((n) => n - 1)} onLeave={() => setSet(null)} />
      ) : null
    ) : null,
  );
  if (!canMeet(country)) return <TabHome tab="discover" />;

  return (
    <Page testID="discover">
      {set === null ? (
        <Section title={w.t('video.title')} hint={w.t('video.line')}>
          <Padded>
            <View style={{ gap: space.xl, paddingVertical: space.md }}>
              <Choice<Format>
                label={w.t('video.which')}
                flush
                value={format}
                onChange={setFormat}
                testID="video-format"
                options={FORMATS.map((f) => ({ value: f, label: formatName(w, f), hint: w.t(`video.about.${f}` as WordKey, { size: (video.sets.size as Record<string, number>)[f]! }) }))}
              />
              <DataNote nav={nav} />
              {problem ? <Banner tone="warning" icon="offline" message={problem} testID="video-problem" /> : null}
              <View style={{ gap: space.md }}>
                <Button fullWidth label={w.t('video.watch')} loading={busy} disabled={offline} onPress={() => void load('fresh')} testID="video-watch" />
                <Button fullWidth variant="secondary" label={w.t('video.keepUpSet')} disabled={offline || busy} onPress={() => void load('keep-up')} testID="video-watch-keep-up" />
                {offline ? <Text variant="meta.footnote" tone="secondary" testID="video-offline">{w.t('video.offline')}</Text> : null}
              </View>
            </View>
          </Padded>
          <Downloaded />
          <Row icon="add" title={w.t('video.post')} detail={w.t('video.postDetail')} onPress={() => nav.open('discover.post')} testID="open-post" />
          <Row icon="video" title={w.t('video.mine')} detail={w.t('video.mineDetail')} onPress={() => nav.open('discover.mine')} testID="open-mine" />
          <Row icon="settings" title={w.t('video.quality')} detail={w.t(`video.quality.${prefs.videoQuality}` as WordKey)} onPress={() => nav.open('settings.video')} testID="open-video-settings" />
        </Section>
      ) : null}
      {set !== null && set.items.length === 0 ? (
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }} testID="video-empty">
            <Text variant="body.secondary" tone="secondary">{w.t('video.empty')}</Text>
            <Button variant="secondary" label={w.t('video.post')} onPress={() => nav.open('discover.post')} />
          </View>
        </Padded>
      ) : null}
    </Page>
  );
}

/** The Data Saver line under the format choice, with the way to change it. */
function DataNote({ nav }: { nav: Navigate }) {
  const { w, prefs, platform } = useApp();
  const metered = platform.meteredData();
  return (
    <View style={{ gap: space.xs }} testID="video-data-note">
      <Text variant="body.secondary" tone="secondary">
        {w.t(`video.quality.${prefs.videoQuality}.now` as WordKey, { mb: mbPerMinute(prefs.videoQuality, true) })}
        {metered ? ` ${w.t('video.onMobileData')}` : ''}
      </Text>
      <Button size="sm" variant="secondary" label={w.t('video.change')} onPress={() => nav.open('settings.video')} testID="video-change-quality" />
    </View>
  );
}

const REACTION_ICONS: Record<string, IconName> = { 'learned-something': 'learn', 'made-me-smile': 'sunrise', 'want-to-visit': 'map', beautiful: 'sky', 'thank-you': 'stamp' };
type Sheet = 'react' | 'talk' | 'more' | null;

/** The set's place as dots: watched, this one (longer, teal) and still to come. Spoken as "Video 3 of 20". */
function SetDots({ at, total, dots = true }: { at: number; total: number; dots?: boolean }) {
  const cinema = useCinema();
  const { w } = useApp();
  const shown = Math.min(total, 7);
  const first = Math.max(0, Math.min(at - 3, total - shown));
  return (
    <View accessible accessibilityLabel={w.t('video.position', { n: Math.min(at + 1, total), of: total })} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      {!dots ? null : Array.from({ length: shown }, (_, k) => {
        const n = first + k;
        return <View key={n} style={{ width: n === at ? space.lg : space.sm - 2, height: space.sm - 2, borderRadius: radius.full, backgroundColor: n === at ? brandTeal : n < at ? cinema.ink : cinema.glassBorder }} />;
      })}
      <Text variant="label.control" color={cinema.ink} style={dots ? { marginStart: space.xs } : undefined}>{w.t('video.count', { n: Math.min(at + 1, total), of: total })}</Text>
    </View>
  );
}
const brandTeal = gradients.signature.stops[gradients.signature.stops.length - 1]!;

/**
 * One video in a set, on the stage (Premium Fusion): the video fills the screen, glass controls over it, the action
 * rail on one side (mirrored in right-to-left), and Next only on a tap (no auto-advance). Report is one tap away in
 * More, and every action is a labelled button (no gesture-only action).
 */
function Watch({ item, at, total, nav, onNext, onPrevious, onLeave }: { item: Item; at: number; total: number; nav: Navigate; onNext: () => void; onPrevious: () => void; onLeave: () => void }) {
  const cinema = useCinema();
  const { w, session, snap, prefs, platform, lite } = useApp();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [reaction, setReaction] = useState(item.mine?.reaction ?? null);
  const [keeping, setKeeping] = useState(item.mine?.keepingUp ?? false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [hidden, setHidden] = useState<string | null>(null);
  const [stamp, setStamp] = useState<string | null>(null);
  const [handle, setHandle] = useState<Handle | null>(null);
  const [tools, setTools] = useState<'controls' | 'radial' | 'locked' | null>(null);
  const playing = usePlayerState(handle);
  const plan = playPlan(item.copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite });
  const [go, setGo] = useState(!plan.tapFirst);
  const who = nameOf(item.creator, w.t('video.someone'));
  const me = snap.me?.userId ?? '';
  const solid = lite;
  const last = at + 1 >= total;
  const react = (k: string) => {
    const kind = k === reaction ? null : k;
    setReaction(kind);
    void session.queue('video.reacted', me, { video: item.id, kind }, 'essential');
    setSheet(null);
    if (kind) setStamp(kind);
  };
  const { height } = useWindowDimensions();
  const short = height < 640;
  const { width } = useWindowDimensions();
  const narrow = width < 300;
  const { rtl } = useTheme();
  // The rail on the side of the holding hand: "auto" is the end side (mirrored in right-to-left).
  const railFirst = (prefs.playerHand === 'left' && !rtl) || (prefs.playerHand === 'right' && rtl);
  const radial: RadialAction[] = [
    { key: 'react', icon: 'stamp', label: w.t('video.rail.react'), onPress: () => setSheet('react') },
    ...(item.comments === 'off' ? [] : [{ key: 'talk', icon: 'text' as const, label: w.t('video.rail.talk'), onPress: () => setSheet('talk') }]),
    { key: 'controls', icon: 'speed', label: w.t('video.controls.short'), onPress: () => setTools('controls') },
    { key: 'download', icon: 'download', label: w.t('video.radial.save'), onPress: () => setSheet('more') },
    { key: 'hide', icon: 'hide', label: w.t('video.radial.notThis'), onPress: () => setSheet('more') },
    { key: 'report', icon: 'report', label: w.t('video.report'), onPress: () => { onLeave(); nav.open('settings.safety.report'); } },
  ];
  const rail = (
    <>
      <GlassButton icon="stamp" solid={solid} size={parts.rail.button} selected={reaction !== null} label={w.t('video.rail.react')} accessibilityLabel={w.t('video.react')} onPress={() => setSheet('react')} testID="video-react" />
      {item.comments === 'off' ? null : <GlassButton icon="text" solid={solid} size={parts.rail.button} label={w.t('video.rail.talk')} accessibilityLabel={w.t('video.comments')} onPress={() => setSheet('talk')} testID="video-comments" />}
      {item.creator ? (
        <GlassButton
          icon="friends"
          solid={solid}
          size={parts.rail.button}
          selected={keeping}
          label={keeping ? w.t('video.rail.keeping') : w.t('video.rail.keepUp')}
          accessibilityLabel={keeping ? w.t('video.keepingUp') : w.t('video.keepUp')}
          onPress={() => {
            const on = !keeping;
            setKeeping(on);
            void session.queue(on ? 'keep_up.started' : 'keep_up.stopped', me, { creator: item.creator!.userId }, 'essential');
          }}
          testID="keep-up"
        />
      ) : null}
      <GlassButton icon="more" solid={solid} size={parts.rail.button} label={w.t('video.rail.more')} accessibilityLabel={w.t('video.more')} onPress={() => setSheet('more')} testID="video-more" />
    </>
  );
  return (
    <View style={{ flex: 1, backgroundColor: cinema.background }} testID={`watch-${item.id}`}>
      <AmbientGlow id={item.id} on={!lite} />
      <StagePlayer item={item} plan={plan} go={go} label={item.title ?? w.t('video.untitled', { name: who })} onHandle={setHandle} />
      <View pointerEvents="none" style={[fill, scrim(cinema, 'top')]} />
      <View pointerEvents="none" style={[fill, scrim(cinema, 'bottom')]} />

      {/* Over the video: one scrolling column, so nothing is ever cut off at large text or on short screens. */}
      {tools ? null : <ScrollView pointerEvents="box-none" style={fill} contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.lg, paddingHorizontal: space.md, gap: space.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <GlassButton icon="back" solid={solid} accessibilityLabel={w.t('video.leave')} onPress={onLeave} testID="video-leave" />
          <View style={{ flex: 1, alignItems: 'center' }}>
            {narrow ? null : (
              <View style={[glassPill(cinema, solid), { paddingHorizontal: space.md, minHeight: space.xxxl, justifyContent: 'center', maxWidth: '100%' }]}>
                <SetDots at={at} total={total} />
              </View>
            )}
          </View>
          {handle ? (
            <>
              <GlassButton icon={playing.muted ? 'sound-off' : 'sound'} solid={solid} selected={!playing.muted} accessibilityLabel={playing.muted ? w.t('video.controls.turnSoundOn') : w.t('video.controls.turnSoundOff')} onPress={() => { handle.player.muted = !playing.muted; }} testID="video-sound-top" />
              <GlassButton icon="speed" solid={solid} accessibilityLabel={w.t('video.controls.open')} onPress={() => setTools('controls')} testID="video-open-controls" />
            </>
          ) : null}
        </View>
        {narrow ? (
          <View style={{ alignItems: 'center' }}>
            <View style={[glassPill(cinema, solid), { paddingHorizontal: space.md, minHeight: space.xxxl, justifyContent: 'center', maxWidth: '100%' }]}>
              <SetDots at={at} total={total} dots={false} />
            </View>
          </View>
        ) : null}
        {/* The open video between the top and bottom controls: tap for the controls, press and hold for quick actions
            (both are also buttons). */}
        {/* Data Saver: the length and Play sit in the open middle of this layer, which covers the whole screen, so the
            tap always reaches them (underneath it, the layer swallowed it and the video never started). */}
        {go ? (
          <Pressable
            accessible={false}
            disabled={!handle}
            onPress={() => setTools('controls')}
            onLongPress={() => (radialFits(width, height) ? setTools('radial') : setSheet('more'))}
            style={{ flexGrow: 1, minHeight: space.xxxl * 2 }}
            testID="video-surface"
          />
        ) : (
          <View style={{ flexGrow: 1, minHeight: space.xxxl * 2, alignItems: 'center', justifyContent: 'center', gap: space.md }} testID="video-waiting">
            <Chip text={w.t('video.length', { seconds: item.seconds })} />
            <View style={{ alignSelf: 'center' }}>
              <Button icon="video" label={w.t('video.play', { size: w.size(plan.bytes) })} onPress={() => setGo(true)} testID={`play-${item.id}`} />
            </View>
          </View>
        )}
        {/* Before a Data Saver tap there is nothing playing yet: no captions over the still, its length and Play. */}
        {handle ? <CaptionLines captions={item.captions} time={playing.time} /> : null}
        <View style={{ gap: space.lg }}>
          <View style={{ flexDirection: short ? 'column' : railFirst ? 'row-reverse' : 'row', alignItems: short ? 'stretch' : 'flex-end', gap: space.lg }}>
            <View style={{ flex: short ? undefined : 1, gap: space.sm, paddingStart: space.xs }}>
              <PersonName displayName={item.creator?.displayName ?? null} username={item.creator?.username ?? null} fallback={w.t('video.someone')} color={cinema.ink} colorSoft={cinema.inkSoft} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                <Chip text={formatName(w, item.format, false)} />
                {item.country ? <Chip text={w.country(item.country)} tint /> : null}
              </View>
              {item.title ? <Text variant="body.primary" color={cinema.ink} >{item.title}</Text> : null}
            </View>
            {/* The action rail: on the side of the holding hand (mirrored in right-to-left); a row on short screens. */}
            <View style={{ flexDirection: short ? 'row' : 'column', flexWrap: 'wrap', justifyContent: short ? 'space-around' : 'flex-start', alignItems: 'center', gap: parts.rail.gap }} testID="video-rail">
              {rail}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', width: '100%', maxWidth: parts.page.readingWidth, alignSelf: 'center' }}>
            {at > 0 ? <GlassButton icon="back" solid={solid} accessibilityLabel={w.t('video.previous')} onPress={onPrevious} testID="video-previous" /> : null}
            <View style={{ flex: 1 }}>
              <Button fullWidth label={last ? w.t('video.finish') : w.t('video.next')} onPress={onNext} testID="video-next" />
            </View>
          </View>
        </View>
      </ScrollView>}

      {tools === 'controls' && handle ? <ControlsPanel handle={handle} solid={solid} onClose={() => setTools(null)} onLock={() => setTools('locked')} captions={!item.captions ? 'none' : captionTracksFor(item.captions, w.lang).second ? 'two' : 'one'} /> : null}
      {tools === 'radial' ? <RadialMenu actions={radial} solid={solid} onList={() => setSheet('more')} onClose={() => setTools(null)} /> : null}
      {tools === 'locked' ? <Locked onUnlock={() => setTools(null)} /> : null}

      {stamp ? <Stamp kind={stamp} reduced={reduced} onDone={() => setStamp(null)} /> : null}

      {sheet === 'react' ? (
        <BottomSheet title={w.t('video.reactTitle')} onClose={() => setSheet(null)} testID="sheet-react">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup">
            {REACTIONS.map((k) => (
              <ReactionTile key={k} kind={k} on={reaction === k} onPress={() => react(k)} />
            ))}
          </View>
          <Text variant="meta.footnote" tone="secondary">{w.t('video.reactPrivate', { name: who })}</Text>
        </BottomSheet>
      ) : null}
      {sheet === 'talk' ? (
        <BottomSheet title={w.t('video.comments')} onClose={() => setSheet(null)} testID="sheet-talk">
          <Comments videoId={item.id} owner={false} />
        </BottomSheet>
      ) : null}
      {sheet === 'more' ? (
        <BottomSheet title={w.t('video.more')} onClose={() => setSheet(null)} testID="sheet-more">
          {hidden ? <Banner tone="success" icon="check" message={hidden} testID="video-hidden" /> : null}
          <DownloadButton item={item} who={who} />
          {item.saveable && canSaveVideo() ? (
            <View style={{ gap: space.xs }}>
              <SaveVideoButton fullWidth uri={`${platform.apiBase}/v1/videos/${item.id}/save`} username={item.creator?.username ?? null} codes={[]} testID="video-save-phone" />
              <Text variant="meta.footnote" tone="secondary">{w.t('video.saveWithMark')}</Text>
            </View>
          ) : (
            <Text variant="meta.footnote" tone="secondary" testID="video-save-off">{item.saveable ? w.t('save.videoCant') : w.t('video.saveOff', { name: who })}</Text>
          )}
          <Row
            icon="hide"
            title={w.t('video.notThis')}
            onPress={async () => {
              const r = await session.api.post('/v1/videos/hide', { target: item.id });
              setHidden(r.ok ? w.t('video.hiddenVideo') : w.t('video.needsConnection'));
            }}
            testID="video-not-this"
          />
          {item.creator ? (
            <Row
              icon="block"
              title={w.t('video.notCreator', { name: who })}
              onPress={async () => {
                const r = await session.api.post('/v1/videos/hide', { target: item.creator!.userId });
                setHidden(r.ok ? w.t('video.hiddenCreator', { name: who }) : w.t('video.needsConnection'));
              }}
              testID="video-not-creator"
            />
          ) : null}
          <Row icon="settings" title={w.t('video.quality')} detail={w.t(`video.quality.${prefs.videoQuality}` as WordKey)} onPress={() => { onLeave(); nav.open('settings.video'); }} testID="video-settings-from-player" />
          <Row icon="report" title={w.t('video.report')} onPress={() => { onLeave(); nav.open('settings.safety.report'); }} testID="video-report" />
        </BottomSheet>
      ) : null}
    </View>
  );
}

const fill = { position: 'absolute' as const, top: 0, bottom: 0, start: 0, end: 0 };
/** Scrims keep words and controls readable over any picture (contrast guard). */
function scrim(cinema: CinemaColors, where: 'top' | 'bottom'): object {
  if (Platform.OS === 'web') return { backgroundImage: where === 'top' ? cinema.scrimTopImage : cinema.scrimBottomImage };
  return where === 'top' ? { bottom: undefined, height: 120, backgroundColor: cinema.scrimTopTint } : { top: undefined, height: 320, backgroundColor: cinema.scrimBottomTint };
}
function glassPill(cinema: CinemaColors, solid: boolean): object {
  return [{ borderRadius: radius.full, borderWidth: 1, borderColor: cinema.glassBorder, backgroundColor: solid ? cinema.glassSolid : cinema.glass }, solid ? null : { backdropFilter: `blur(${parts.glass.blur}px)` }];
}
function Chip({ text, tint = false }: { text: string; tint?: boolean }) {
  const cinema = useCinema();
  return (
    <View style={{ borderRadius: parts.chip.radius, paddingHorizontal: space.sm + 2, paddingVertical: space.xxs + 1, backgroundColor: tint ? cinema.tealGlass : cinema.glass, borderWidth: 1, borderColor: tint ? cinema.tealGlassBorder : cinema.glassBorder }}>
      <Text variant="label.control" color={cinema.ink}>{text}</Text>
    </View>
  );
}

/** The video on the stage: fills the screen in its own shape on the cinematic background; Data Saver waits for a tap. */
function StagePlayer({ item, plan, go, label, onHandle }: { item: Item; plan: ReturnType<typeof playPlan>; go: boolean; label: string; onHandle: (h: Handle | null) => void }) {
  // Data Saver: only the still until the person taps Play, which sits in the controls layer above (see Watch). The
  // tap is the go-ahead, so the video then starts at once.
  if (!go) {
    return <View pointerEvents="none" style={fill} testID={`still-${item.id}`}>{item.still ? <StillImage id={item.id} /> : null}</View>;
  }
  return <Playing id={item.id} copy={plan.copy} label={label} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }} autoPlay loudness={item.loudness ?? null} fit="contain" onHandle={onHandle} />;
}

/**
 * The video's still under Data Saver (owner 2026-12-03: a picture of the video, not a dark screen, before choosing to
 * spend the data). A few KB; decorative, since the Play button says what it is and how big.
 */
function StillImage({ id }: { id: string }) {
  const { platform } = useApp();
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  if (failed) return null;
  return (
    <Image
      source={{ uri: `${platform.apiBase}/v1/videos/${id}/still`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }}
      resizeMode="contain"
      onError={() => setFailed(true)}
      accessible={false}
      aria-hidden
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.85 }}
      testID={`still-image-${id}`}
    />
  );
}

/** A reaction as a tile with its own colour and icon; the chosen one is marked, and tapping it again takes it back. */
function ReactionTile({ kind, on, onPress }: { kind: string; on: boolean; onPress: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <Button size="sm" variant={on ? 'primary' : 'secondary'} selected={on} icon={REACTION_ICONS[kind] ?? 'stamp'} label={w.t(`video.reaction.${kind}` as WordKey)} onPress={onPress} testID={`react-${kind}`} accessibilityLabel={w.t(`video.reaction.${kind}` as WordKey)} />
  );
}

/** The stamp a reaction lands with: Yuhshi's passport-stamp motion (scale and settle), a still stamp with reduced motion. */
function Stamp({ kind, reduced, onDone }: { kind: string; reduced: boolean; onDone: () => void }) {
  const cinema = useCinema();
  const { w } = useApp();
  const [scale] = useState(() => new Animated.Value(reduced ? 1 : 1.6));
  useEffect(() => {
    if (!reduced) Animated.spring(scale, { toValue: 1, useNativeDriver: Platform.OS !== 'web', friction: 6, tension: 140 }).start();
    const t = setTimeout(onDone, reduced ? 1200 : motion.expressive + 900);
    return () => clearTimeout(t);
  }, [reduced, scale, onDone]);
  return (
    <View pointerEvents="none" style={[fill, { alignItems: 'center', justifyContent: 'center' }]} accessibilityLiveRegion="polite" testID="video-stamp">
      <Animated.View style={{ transform: [{ scale }, { rotate: '-7deg' }], borderWidth: 3, borderStyle: 'dashed', borderColor: cinema.ink, borderRadius: radius.xl, paddingHorizontal: parts.card.padding, paddingVertical: space.lg, backgroundColor: cinema.glassStrong, alignItems: 'center', gap: space.xs }}>
        <Icon name={REACTION_ICONS[kind] ?? 'stamp'} color={cinema.ink} />
        <Text variant="heading.card" color={cinema.ink} align="center">{w.t(`video.reaction.${kind}` as WordKey)}</Text>
      </Animated.View>
    </View>
  );
}

/** A sheet from the bottom over the stage: the page's own colours, rounded top, a Close button, scrolls when long. */
function BottomSheet({ title, onClose, children, testID }: { title: string; onClose: () => void; children: ReactNode; testID?: string }) {
  const cinema = useCinema();
  const { w } = useApp();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { edge } = useSpacing();
  return (
    <View style={fill} testID={testID}>
      <View onTouchEnd={onClose} style={[fill, { backgroundColor: cinema.veil }]} />
      <View accessibilityViewIsModal style={{ position: 'absolute', start: 0, end: 0, bottom: 0, maxHeight: height * 0.78, borderTopLeftRadius: parts.cinema.sheetRadius, borderTopRightRadius: parts.cinema.sheetRadius, backgroundColor: colors.background.card, paddingBottom: insets.bottom }}>
        <View style={{ alignItems: 'center', paddingTop: space.sm }}>
          <View style={{ width: space.xxxl + space.sm, height: space.xs + 1, borderRadius: radius.full, backgroundColor: colors.border.default }} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingTop: space.sm }}>
          <Text variant="heading.card" style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }} accessibilityRole="header">{title}</Text>
          <Button size="sm" variant="secondary" label={w.t('common.close')} onPress={onClose} testID="sheet-close" />
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: edge, paddingVertical: space.lg, gap: space.md }}>{children}</ScrollView>
      </View>
    </View>
  );
}

/** The end of a set: calm, all dots filled, the choices, and a gentle word late at night. */
function SetEnd({ set, busy, offline, others, place, onAgain, onCountry, onDifferent, onYuhshi, onDone }: { set: SetView; busy: boolean; offline: boolean; others: string[]; place: string | null; onAgain: () => void; onCountry: (c: string) => void; onDifferent: () => void; onYuhshi: () => void; onDone: () => void }) {
  const cinema = useCinema();
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  const { edge } = useSpacing();
  const hour = new Date().getHours();
  const late = hour >= 22 || hour < 5;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: cinema.background }} contentContainerStyle={{ paddingTop: insets.top + space.xxxl, paddingBottom: insets.bottom + space.xxl, paddingHorizontal: edge, gap: space.lg, maxWidth: parts.page.readingWidth, width: '100%', alignSelf: 'center' }} testID="video-end">
      <View style={{ alignItems: 'center', gap: space.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs, maxWidth: 240 }} accessible accessibilityLabel={w.t('video.position', { n: set.items.length, of: set.items.length })}>
          {set.items.map((v) => <View key={v.id} style={{ width: space.sm, height: space.sm, borderRadius: radius.full, backgroundColor: brandTeal }} />)}
        </View>
        <Text variant="heading.screen" color={cinema.ink} align="center" accessibilityRole="header">{w.t('video.end')}</Text>
        {set.items.length < set.size ? <Text variant="body.primary" color={cinema.inkSoft} align="center">{w.t('video.endShort')}</Text> : null}
        {late ? <Text variant="body.primary" color={cinema.inkSoft} align="center" testID="video-late">{w.t('video.lateNight')}</Text> : null}
      </View>
      <View style={{ gap: space.md }}>
        <Button fullWidth label={w.t('video.again')} loading={busy} disabled={offline} onPress={onAgain} testID="video-again" />
        <Button fullWidth variant="secondary" label={w.t('video.different')} disabled={offline || busy} onPress={onDifferent} testID="video-different" />
        <Button fullWidth variant="secondary" label={w.t('video.startYuhshi')} onPress={onYuhshi} testID="video-start-yuhshi" />
      </View>
      <View style={{ borderRadius: parts.card.radius, backgroundColor: cinema.glassSolid, padding: space.lg, gap: space.sm }}>
        <Text variant={control.label} color={cinema.ink}>{w.t('video.anotherCountry')}</Text>
        <ThemedChoice others={others} place={place} onCountry={onCountry} />
      </View>
      <Button fullWidth variant="secondary" label={w.t('video.done')} onPress={onDone} testID="video-done" />
    </ScrollView>
  );
}
function ThemedChoice({ others, place, onCountry }: { others: string[]; place: string | null; onCountry: (c: string) => void }) {
  const { w } = useApp();
  return <Choice<string> label={w.t('video.anotherCountry')} flush value={place} onChange={onCountry} testID="video-country" options={others.map((c) => ({ value: c, label: w.country(c) }))} />;
}

/**
 * The video itself, in its own shape. Starts muted and never plays the next one; under Data Saver on mobile data it
 * waits for a tap, with the size said first.
 */
export function Player({ id, copy, bytes, tapFirst, aspect, seconds, label, loudness = null, compact = false }: { id: string; copy: 'main' | 'small'; bytes: number; tapFirst: boolean; aspect: number; seconds: number; label: string; loudness?: Level | null; compact?: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [go, setGo] = useState(!tapFirst);
  const { height } = useWindowDimensions();
  const box = { width: '100%' as const, maxWidth: Math.round(Math.min(480, height * 0.6) * aspect), aspectRatio: aspect, alignSelf: 'flex-start' as const, borderRadius: radius.md, backgroundColor: colors.background.secondary, overflow: 'hidden' as const };
  if (!go && compact) {
    return <Button size="sm" variant="secondary" icon="video" label={w.t('video.watchOwn', { seconds, size: w.size(bytes) })} onPress={() => setGo(true)} testID={`play-${id}`} />;
  }
  if (!go) {
    return (
      <View style={[box, { justifyContent: 'center', alignItems: 'center', padding: space.md, gap: space.sm, minHeight: 160 }]} testID={`still-${id}`}>
        <Text variant="body.secondary" tone="secondary" style={{ textAlign: 'center' }}>{w.t('video.length', { seconds })}</Text>
        <View style={{ alignSelf: 'center' }}>
          <Button size="sm" icon="video" label={w.t('video.play', { size: w.size(bytes) })} onPress={() => setGo(true)} testID={`play-${id}`} />
        </View>
      </View>
    );
  }
  return <Playing id={id} copy={copy} label={label} style={box} autoPlay loudness={loudness} />;
}

function Playing({ id, copy, label, style, autoPlay, loudness, fit = 'contain', onHandle }: { id: string; copy: 'main' | 'small'; label: string; style: object; autoPlay: boolean; loudness: Level | null; fit?: 'contain' | 'cover'; onHandle?: (h: Handle | null) => void }) {
  const { platform } = useApp();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  const source = useMemo(() => ({ uri: `${platform.apiBase}/v1/videos/${id}/file?copy=${copy}`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }), [platform, id, copy, token]);
  // Muted until the person turns the sound on; never loops and never moves on by itself.
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    p.muted = true;
    if (autoPlay) p.play();
  });
  useEvenVolume(player, loudness);
  const view = useRef<VideoView>(null);
  // Start again once the view is on screen: on the web the player drops a play() that comes before its video
  // element exists (the setup above runs first), so videos never started there. Calling it twice is harmless.
  useEffect(() => {
    if (autoPlay) player.play();
  }, [player, autoPlay]);
  useEffect(() => {
    onHandle?.({ player, view: view.current });
    return () => onHandle?.(null);
  }, [player, onHandle]);
  // On the stage Yuhshi's own controls take over (onHandle); elsewhere the platform's controls.
  return <VideoView ref={view} player={player} nativeControls={!onHandle} allowsPictureInPicture contentFit={fit} accessibilityLabel={label} testID={`video-player-${id}`} style={style} />;
}

type Comment = { id: string; words: string; status: 'shown' | 'waiting'; at: string; person: Creator | null; mine: boolean };

/** Comments under a video: words stay with the video; the creator approves held ones; never a private message. */
export function Comments({ videoId, owner }: { videoId: string; owner: boolean }) {
  const { w, session, snap } = useApp();
  const [list, setList] = useState<Comment[] | null>(null);
  const [error, setError] = useState(false);
  const [words, setWords] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<{ comments: Comment[] }>(`/v1/videos/${videoId}/comments`);
    if (r.ok) setList(r.data.comments);
    else setError(true);
  }, [session, videoId]);
  useEffect(() => {
    void load();
  }, [load, snap.outbox.waiting]);
  const act = async (id: string, action: 'approve' | 'remove') => {
    const r = await session.api.post(`/v1/videos/${videoId}/comments/${id}`, { action });
    if (r.ok) void load();
    else setNote(w.t('video.needsConnection'));
  };
  return (
    <View style={{ gap: space.md }} testID={`comments-${videoId}`}>
      {list === null ? (
        error ? <Text variant="body.secondary" tone="secondary">{w.t('video.needsConnection')}</Text> : <Skeleton shape="list" />
      ) : list.length === 0 ? (
        <Text variant="body.secondary" tone="secondary">{w.t('video.noComments')}</Text>
      ) : (
        list.map((c) => (
          <View key={c.id} style={{ gap: space.xxs }}>
            <Text variant={control.label}>{c.person?.displayName ?? c.person?.username ?? w.t('video.someone')}</Text>
            {c.person?.username ? <Text variant="meta.footnote" tone="secondary">{handleText(c.person.username)}</Text> : null}
            <Text variant="body.primary">{c.words}</Text>
            {c.status === 'waiting' ? <Text variant="meta.footnote" tone="secondary">{owner ? w.t('video.waitingYou') : w.t('video.waitingCreator')}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {owner && c.status === 'waiting' ? <Button size="sm" label={w.t('video.approve')} onPress={() => void act(c.id, 'approve')} testID={`approve-${c.id}`} /> : null}
              {owner || c.mine ? <Button size="sm" variant="secondary" label={w.t('video.removeComment')} onPress={() => void act(c.id, 'remove')} testID={`remove-${c.id}`} /> : null}
            </View>
          </View>
        ))
      )}
      <TextField label={w.t('video.writeComment')} hint={w.t('video.commentHint')} value={words} onChangeText={setWords} multiline maxLength={video.posting.commentMaxChars} testID={`comment-words-${videoId}`} />
      {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
      <Button
        size="sm"
        label={w.t('video.send')}
        onPress={async () => {
          if (!words.trim()) return setNote(w.t('video.writeFirst'));
          const ok = await session.queue('video.commented', newId('comment'), { video: videoId, words: words.trim() }, 'essential');
          setNote(ok ? w.t('video.commentSent') : w.t('yuhshi.full'));
          if (ok) setWords('');
        }}
        testID={`comment-send-${videoId}`}
      />
    </View>
  );
}

type Chosen = { blob: Blob; type: string; seconds: number; uri: string | null };

/** Post a Glint or a Yarn: choose and edit on the phone, pick who sees it (no default), then send and post. */
export function PostVideo({ nav }: { nav: Navigate }) {
  const { w, session, snap, lite } = useApp();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [format, setFormat] = useState<Format | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'everyone' | 'connected' | 'only-me' | null>(null);
  const [comments, setComments] = useState<'everyone' | 'connected' | 'off'>('everyone');
  const [hold, setHold] = useState(false);
  const [music, setMusic] = useState(false);
  const [captions, setCaptions] = useState<Captions | null>(null);
  const [saveable, setSaveable] = useState(video.saveToPhone.saveableByDefault);
  const [writing, setWriting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [posted, setPosted] = useState(false);
  const offline = snap.connection === 'offline';
  const fileSource = useFileSource(chosen?.blob ?? null, chosen?.uri ?? null);
  const fits = chosen ? (formatsFor(chosen.seconds).filter((f) => FORMATS.includes(f as Format)) as Format[]) : [];

  async function choose() {
    setProblem(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      videoMaxDuration: videoFormat('yarns').maxSeconds,
      videoExportPreset: lite ? ImagePicker.VideoExportPreset.H264_1280x720 : ImagePicker.VideoExportPreset.H264_1920x1080,
      videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const a = picked.assets[0];
    const original = await (await fetch(a.uri)).blob();
    const edited = await editVideo(original);
    if (!edited) return;
    const blob = edited === 'as-chosen' ? original : edited.blob;
    const seconds = edited === 'as-chosen' ? (Platform.OS === 'web' || !a.duration ? await secondsOf(blob) : a.duration / 1000) : edited.seconds;
    const type = edited === 'as-chosen' ? ([a.mimeType, blob.type].find((t) => t === 'video/mp4' || t === 'video/webm') ?? 'application/octet-stream') : 'video/mp4';
    const can = formatsFor(seconds).filter((f) => FORMATS.includes(f as Format)) as Format[];
    setChosen({ blob, type, seconds, uri: edited === 'as-chosen' ? a.uri : null });
    setCaptions(null);
    setFormat(can[0] ?? null);
    if (!can.length) setProblem(seconds < videoFormat('glints').minSeconds ? w.t('video.tooShortAll', { seconds: videoFormat('glints').minSeconds }) : w.t('video.tooLongAll', { seconds: videoFormat('yarns').maxSeconds }));
  }

  async function post() {
    if (!chosen || !format) return setProblem(w.t('video.chooseFirst'));
    if (!visibility) return setMissing(true);
    const f = videoFormat(format as VideoFormatId);
    if (chosen.blob.size > f.uploadMaxBytes) return setProblem(w.t('video.tooBig', { size: w.size(f.uploadMaxBytes) }));
    setBusy(true);
    setProblem(null);
    const up = await session.api.upload<{ id: string }>(`/v1/videos/uploads?format=${format}&copy=main`, chosen.blob, chosen.type);
    if (!up.ok) {
      setBusy(false);
      return setProblem(up.kind === 'offline' ? w.t('video.needsConnection') : (up.message ?? w.t('common.somethingWrong')));
    }
    const ok = await session.queue(
      'video.submitted',
      newId('video'),
      { format, upload: up.data.id, visibility, comments, holdComments: hold, ...(music ? { music: true } : {}), ...(captions ? { captions } : {}), ...(saveable ? { saveable: true } : {}), ...(title.trim() ? { title: title.trim() } : {}), ...(description.trim() ? { description: description.trim() } : {}), language: w.lang },
      'essential',
    );
    setBusy(false);
    if (!ok) return setProblem(w.t('yuhshi.full'));
    setPosted(true);
  }

  if (posted) {
    return (
      <Page testID="post-video">
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <Banner tone="success" icon="check" message={visibility === 'everyone' ? w.t('video.postedEveryone') : w.t('video.posted')} testID="video-posted" />
            <Button fullWidth label={w.t('video.mine')} onPress={() => nav.open('discover.mine')} testID="posted-mine" />
          </View>
        </Padded>
      </Page>
    );
  }
  return (
    <Page
      testID="post-video"
      footer={
        <>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="post-problem" /> : null}
          {offline ? <Text variant="meta.footnote" tone="secondary" testID="post-offline">{w.t('video.postOffline')}</Text> : null}
          <Button fullWidth label={w.t('video.postButton')} loading={busy} disabled={offline || !chosen || !fits.length} onPress={() => void post()} testID="post-send" />
        </>
      }
    >
      {snap.me && !snap.me.ageChecked ? (
        <Padded>
          <Banner tone="info" icon="safety" message={w.t('video.ageFirst')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="post-age" />
        </Padded>
      ) : null}
      <Section title={w.t('video.chooseTitle')} hint={w.t('video.chooseHint')}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <Button fullWidth variant={chosen ? 'secondary' : 'primary'} icon="video" label={chosen ? w.t('video.chooseAnother') : w.t('video.choose')} onPress={() => void choose()} testID="post-choose" />
            {chosen ? <Text variant="body.secondary" tone="secondary" testID="post-chosen">{w.t('video.chosen', { seconds: Math.round(chosen.seconds), size: w.size(chosen.blob.size) })}</Text> : null}
          </View>
        </Padded>
      </Section>
      {chosen && fits.length ? (
        <>
          <Section title={w.t('video.format')}>
            <Padded>
              <View style={{ gap: space.xs, paddingVertical: space.md }}>
                <Choice<Format>
                  label={w.t('video.format')}
                  flush
                  value={format}
                  onChange={setFormat}
                  testID="post-format"
                  options={fits.map((f) => {
                    const [a, b] = videoFormat(f).suggestedSeconds;
                    return { value: f, label: formatName(w, f), hint: w.t('video.suggested', { from: a!, to: b! }) };
                  })}
                />
                <Text variant="meta.footnote" tone="secondary">{w.t('video.suggestedNote')}</Text>
              </View>
            </Padded>
          </Section>
          <Section title={w.t('video.words')}>
            <Padded>
              <View style={{ gap: space.lg, paddingVertical: space.md }}>
                <TextField label={w.t('video.titleField')} hint={w.t('video.titleHint')} value={title} onChangeText={setTitle} maxLength={video.posting.titleMaxChars} testID="post-title" />
                <TextField label={w.t('video.description')} hint={w.t('video.descriptionHint')} value={description} onChangeText={setDescription} multiline maxLength={video.posting.descriptionMaxChars} testID="post-description" />
              </View>
            </Padded>
          </Section>
          <Section title={w.t('video.whoSees')} hint={w.t('video.whoSeesHint')}>
            <Padded>
              <View style={{ gap: space.xs, paddingVertical: space.md }}>
                <Choice<'everyone' | 'connected' | 'only-me'>
                  label={w.t('video.whoSees')}
                  flush
                  value={visibility}
                  onChange={(v) => {
                    setVisibility(v);
                    setMissing(false);
                  }}
                  testID="post-visibility"
                  options={(['everyone', 'connected', 'only-me'] as const).map((v) => ({ value: v, label: w.t(`video.visibility.${v}` as WordKey), hint: w.t(`video.visibility.${v}Hint` as WordKey) }))}
                />
                {missing ? <Banner tone="error" icon="failed" message={w.t('video.chooseWho')} testID="post-visibility-missing" /> : null}
              </View>
            </Padded>
          </Section>
          <Section title={w.t('video.commentsTitle')}>
            <Padded>
              <View style={{ gap: space.md, paddingVertical: space.md }}>
                <Choice<'everyone' | 'connected' | 'off'>
                  label={w.t('video.commentsTitle')}
                  flush
                  value={comments}
                  onChange={setComments}
                  testID="post-comments"
                  options={(['everyone', 'connected', 'off'] as const).map((v) => ({ value: v, label: w.t(`video.commentsSetting.${v}` as WordKey) }))}
                />
                {comments !== 'off' ? <Check flush label={w.t('video.hold')} hint={w.t('video.holdHint')} checked={hold} onChange={setHold} testID="post-hold" /> : null}
              </View>
            </Padded>
          </Section>
          <Section title={w.t('captions.title')} hint={w.t('captions.hint')}>
            <Padded>
              <View style={{ gap: space.md, paddingVertical: space.md }}>
                {writing && fileSource ? (
                  <CaptionEditor
                    source={fileSource}
                    seconds={chosen.seconds}
                    lang={w.lang}
                    value={captions}
                    onSave={(c) => {
                      setCaptions(c);
                      setWriting(false);
                    }}
                    onCancel={() => setWriting(false)}
                  />
                ) : (
                  <>
                    <Text variant="body.secondary" tone="secondary" testID="post-captions-state">{captions ? w.tn('captions.lines', captionCount(captions)) : w.t('captions.noneYet')}</Text>
                    <Button variant="secondary" icon="captions" label={captions ? w.t('captions.change') : w.t('captions.write')} disabled={!fileSource} onPress={() => setWriting(true)} testID="post-captions" />
                  </>
                )}
              </View>
            </Padded>
          </Section>
          <Section title={w.t('video.saveTitle')}>
            <Padded>
              <View style={{ paddingVertical: space.md }}>
                <Check flush label={w.t('video.letSave')} hint={w.t('video.letSaveHint')} checked={saveable} onChange={setSaveable} testID="post-saveable" />
              </View>
            </Padded>
          </Section>
          <Section title={w.t('video.soundTitle')}>
            <Padded>
              <View style={{ paddingVertical: space.md }}>
                <Check flush label={w.t('video.music')} hint={w.t('video.musicHint')} checked={music} onChange={setMusic} testID="post-music" />
              </View>
            </Padded>
          </Section>
        </>
      ) : null}
      <Padded>
        <View style={{ gap: space.md, paddingVertical: space.md }}>
          <Text variant="meta.footnote" tone="secondary">{w.t('video.checksNote')}</Text>
        </View>
      </Padded>
    </Page>
  );
}

type Mine = Item & { saveable?: boolean; visibility: 'everyone' | 'connected' | 'only-me'; status: 'submitted' | 'posted' | 'requires-attention'; stage: 'checking' | 'person' | 'removed' | 'stays' | null; mayAskAgain: boolean; commentsWaiting: number; reactions: { total: number; kinds: Record<string, number> } | null };

/** The creator's own videos: honest statuses, who sees each, comments to approve and private totals from 5. */
export function MyVideos({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [list, setList] = useState<Mine[] | null>(null);
  const [error, setError] = useState(false);
  const [keepUp, setKeepUp] = useState<number | null | undefined>(undefined);
  const load = useCallback(async () => {
    const [r, k] = await Promise.all([session.api.get<{ items: Mine[] }>('/v1/me/videos'), session.api.get<{ withYou: number | null }>('/v1/me/keep-up')]);
    if (r.ok) {
      setList(r.data.items);
      setError(false);
    } else setError(true);
    if (k.ok) setKeepUp(k.data.withYou);
  }, [session]);
  useEffect(() => {
    void load();
  }, [load, snap.outbox.waiting]);
  return (
    <Page testID="my-videos">
      <Padded>
        <View style={{ paddingVertical: space.md, gap: space.xs }}>
          <Text variant="body.primary" testID="keep-up-total">{keepUp === undefined ? '' : keepUp === null ? w.t('video.keepUpFew', { n: video.keepUp.privateTotalFrom }) : w.tn('video.keepUpTotal', keepUp)}</Text>
          <Text variant="meta.footnote" tone="secondary">{w.t('video.totalsPrivate')}</Text>
        </View>
      </Padded>
      {list === null ? (
        error ? (
          <Padded>
            <Banner tone="warning" icon="offline" message={w.t('video.needsConnection')} action={{ label: w.t('storage.retry'), onPress: () => void load() }} />
          </Padded>
        ) : (
          <Skeleton shape="list" />
        )
      ) : list.length === 0 ? (
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <Text variant="body.secondary" tone="secondary">{w.t('video.mineNone')}</Text>
            <Button label={w.t('video.post')} onPress={() => nav.open('discover.post')} testID="mine-post" />
          </View>
        </Padded>
      ) : (
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            {list.map((v) => (
              <MineCard key={v.id} v={v} reload={() => void load()} />
            ))}
          </View>
        </Padded>
      )}
    </Page>
  );
}

function MineCard({ v, reload }: { v: Mine; reload: () => void }) {
  const { w, session } = useApp();
  const [visibility, setVisibility] = useState(v.visibility);
  const [comments, setComments] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // One sheet at a time (owner 2026-12-03): Manage holds the settings; captions and Share out open their own.
  const [sheet, setSheet] = useState<'manage' | 'captions' | 'share' | null>(null);
  const statusWord = w.t(`video.status.${v.status}` as WordKey);
  const live = v.status === 'posted' || v.status === 'submitted';
  const switchTo = (next: 'captions' | 'share') => {
    setSheet(null);
    setTimeout(() => setSheet(next), 0);
  };
  return (
    <Card testID={`mine-${v.id}`}>
      <View style={{ gap: parts.card.gap }}>
        <Text variant="heading.card">{v.title ?? w.t('video.untitledMine', { format: formatName(w, v.format, false) })}</Text>
        <Text variant="body.secondary" tone="secondary">{[formatName(w, v.format, false), w.t('video.length', { seconds: v.seconds }), statusWord, w.t(`video.visibility.${visibility}` as WordKey)].join(' · ')}</Text>
        {v.stage ? <Text variant="body.secondary" tone="secondary" testID={`stage-${v.id}`}>{w.t(`video.note.${v.stage}` as WordKey)}</Text> : null}
        {live ? <Player compact id={v.id} copy="main" bytes={v.copies.main.bytes} tapFirst aspect={v.aspect} seconds={v.seconds} label={v.title ?? statusWord} loudness={v.loudness ?? null} /> : null}
        {v.mayAskAgain ? (
          <Button
            size="sm"
            label={w.t('video.lookAgain')}
            onPress={async () => {
              const r = await session.api.post(`/v1/me/videos/${v.id}/look-again`);
              if (r.ok) reload();
              else setNote(w.t('video.needsConnection'));
            }}
            testID={`look-again-${v.id}`}
          />
        ) : null}
        <Text variant="body.secondary" tone="secondary" testID={`reactions-${v.id}`}>
          {v.reactions
            ? [w.tn('video.reactionsTotal', v.reactions.total), ...Object.entries(v.reactions.kinds).map(([k, n]) => `${w.t(`video.reaction.${k}` as WordKey)}: ${w.number(n)}`)].join(' · ')
            : w.t('video.reactionsFew', { n: video.reactions.creatorTotalsFrom })}
        </Text>
        {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {v.status === 'posted' ? (
            <Button size="sm" variant="secondary" label={v.commentsWaiting ? w.tn('video.commentsWaiting', v.commentsWaiting) : comments ? w.t('video.hideComments') : w.t('video.comments')} onPress={() => setComments((c) => !c)} testID={`mine-comments-${v.id}`} />
          ) : null}
          <Button size="sm" variant="secondary" icon="settings" label={w.t('video.manage')} onPress={() => setSheet('manage')} testID={`mine-manage-${v.id}`} />
        </View>
        {comments ? <Comments videoId={v.id} owner /> : null}
      </View>
      <AppSheet
        open={sheet === 'manage'}
        title={w.t('video.manageTitle')}
        onClose={() => {
          setSheet(null);
          setDeleting(false);
        }}
        testID={`mine-sheet-${v.id}`}
      >
        {v.status !== 'requires-attention' ? <Text variant={control.label}>{w.t('video.whoSees')}</Text> : null}
        {v.status !== 'requires-attention' ? (
          <Choice<'everyone' | 'connected' | 'only-me'>
            label={w.t('video.whoSees')}
            flush
            value={visibility}
            onChange={(x) => {
              setVisibility(x);
              void session.queue('video.visibility_changed', v.id, { visibility: x }, 'essential');
            }}
            testID={`mine-visibility-${v.id}`}
            options={(['everyone', 'connected', 'only-me'] as const).map((x) => ({ value: x, label: w.t(`video.visibility.${x}` as WordKey) }))}
          />
        ) : null}
        {live ? <Row icon="captions" title={v.captions ? w.tn('captions.linesButton', captionCount(v.captions)) : w.t('captions.write')} onPress={() => switchTo('captions')} testID={`mine-captions-${v.id}`} /> : null}
        {v.status === 'posted' && canShareOut() ? <Row icon="share" title={w.t('share.button')} onPress={() => switchTo('share')} testID={`mine-share-${v.id}`} /> : null}
        {live ? <MineSave v={v} /> : null}
        {deleting ? (
          <View style={{ gap: space.sm }}>
            <Text variant="body.primary">{w.t('video.deleteSure')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button
                size="sm"
                variant="destructive"
                label={w.t('video.delete')}
                onPress={async () => {
                  await session.queue('video.deleted', v.id, {}, 'essential');
                  setDeleting(false);
                  setSheet(null);
                  reload();
                }}
                testID={`delete-yes-${v.id}`}
              />
              <Button size="sm" variant="secondary" label={w.t('common.cancel')} onPress={() => setDeleting(false)} />
            </View>
          </View>
        ) : (
          <Button size="sm" variant="destructive" icon="delete" label={w.t('video.delete')} onPress={() => setDeleting(true)} testID={`delete-${v.id}`} />
        )}
      </AppSheet>
      {sheet === 'captions' ? <MineCaptions v={v} reload={reload} onClose={() => setSheet(null)} /> : null}
      <MineShare v={v} open={sheet === 'share'} onClose={() => setSheet(null)} />
    </Card>
  );
}

/**
 * Share Out (L22) from Your videos: the creator's own posted video, made in the chosen platform's shape and length
 * with the Yuhshi mark and the closing, then handed to the phone's share sheet. Nothing is posted by Yuhshi.
 */
function MineShare({ v, open, onClose }: { v: Mine; open: boolean; onClose: () => void }) {
  const { w, session, snap, platform, lite } = useApp();
  const list = platformsFor(snap.me?.country ?? null);
  const [chosen, setChosen] = useState<string>(list[0]?.id ?? 'anywhere');
  const [username, setUsername] = useState(true);
  const [burn, setBurn] = useState(true);
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  const name = (p: (typeof list)[number]) => (p.id === 'anywhere' ? w.t('share.anywhere') : p.id === 'whatsapp-chat' ? w.t('share.whatsappChats') : p.name);
  const p = list.find((x) => x.id === chosen) ?? list[0]!;
  const go = (
    <Button
      fullWidth
      icon="share"
      label={w.t('share.go', { platform: name(p) })}
      loading={busy !== null}
      onPress={async () => {
        setBusy(0);
        setNote(null);
        const r = await shareOut({
          uri: `${platform.apiBase}/v1/videos/${v.id}/save`,
          ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
          platform: p,
          username: username ? (snap.me?.username ?? null) : null,
          captions: v.captions ?? null,
          burnCaptions: burn,
          viewerLang: w.lang,
          rtl: w.dir === 'rtl',
          lite,
          onProgress: (k) => setBusy(Math.round(k * 100)),
        });
        setBusy(null);
        if (r.state === 'shared' || r.state === 'saved') {
          void session.queue('video.shared_out', v.id, { platform: p.id, parts: r.parts }, 'essential');
          setNote({ tone: 'success', text: r.state === 'shared' ? w.tn('share.shared', r.parts) : w.tn('share.saved', r.parts, { platform: name(p) }) });
        } else if (r.state === 'cancelled') setNote(null);
        else setNote({ tone: 'warning', text: r.state === 'unsupported' ? w.t('save.videoCant') : w.t('save.videoFailed') });
      }}
      testID={`share-go-${v.id}`}
    />
  );
  // Its own sheet: the platforms scroll, Make it stays at the bottom (owner 2026-12-03).
  return (
    <AppSheet open={open} title={w.t('share.button')} onClose={onClose} footer={go} testID={`share-sheet-${v.id}`}>
    <View style={{ gap: space.md }} testID={`share-panel-${v.id}`}>
      <Text variant="label.control">{w.t('share.where')}</Text>
      <Text variant="meta.footnote" tone="secondary">{w.t('share.whereHint')}</Text>
      <Choice<string>
        label={w.t('share.where')}
        flush
        value={chosen}
        onChange={(x) => {
          setChosen(x);
          setNote(null);
        }}
        testID={`share-platform-${v.id}`}
        options={list.map((x) => {
          const n = partsFor(v.seconds, x.maxSeconds).length;
          return { value: x.id, label: name(x), hint: [w.t(`share.shape.${x.shape}` as WordKey), n > 1 ? w.tn('share.parts', n) : null].filter(Boolean).join(' · ') };
        })}
      />
      <Check flush label={w.t('share.username')} hint={w.t('share.usernameHint')} checked={username} onChange={setUsername} testID={`share-username-${v.id}`} />
      {v.captions ? <Check flush label={w.t('share.captions')} hint={w.t('share.captionsHint')} checked={burn} onChange={setBurn} testID={`share-captions-${v.id}`} /> : null}
      <Text variant="meta.footnote" tone="secondary">{w.t('share.markNote')}</Text>
      {note ? <Banner tone={note.tone} icon={note.tone === 'success' ? 'check' : 'failed'} message={note.text} testID={`share-note-${v.id}`} /> : null}
      {busy !== null ? <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID={`share-making-${v.id}`}>{w.t('share.making', { percent: busy })}</Text> : null}
    </View>
    </AppSheet>
  );
}

/** Save to phone from Your videos: the creator's own copy with the Yuhshi mark, and whether others may save it. */
function MineSave({ v }: { v: Mine }) {
  const { w, session, snap, platform } = useApp();
  const [saveable, setSaveable] = useState(v.saveable === true);
  const [note, setNote] = useState<string | null>(null);
  return (
    <View style={{ gap: space.sm }}>
      {canSaveVideo() ? <SaveVideoButton uri={`${platform.apiBase}/v1/videos/${v.id}/save`} username={snap.me?.username ?? null} codes={[]} testID={`mine-save-${v.id}`} /> : null}
      <Check
        flush
        label={w.t('video.letSave')}
        hint={w.t('video.letSaveHint')}
        checked={saveable}
        onChange={async (on) => {
          setSaveable(on);
          setNote(null);
          const r = await session.api.post(`/v1/me/videos/${v.id}/settings`, { saveable: on });
          if (!r.ok) {
            setSaveable(!on);
            setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
          }
        }}
        testID={`mine-saveable-${v.id}`}
      />
      {note ? <Text variant="meta.footnote" tone="secondary">{note}</Text> : null}
    </View>
  );
}

/** The creator writes or changes captions on a posted video, timed against the posted copy. */
function MineCaptions({ v, reload, onClose }: { v: Mine; reload: () => void; onClose: () => void }) {
  const { w, session, platform } = useApp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  const source = useMemo(() => ({ uri: `${platform.apiBase}/v1/videos/${v.id}/file?copy=main`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }), [platform, v.id, token]);
  return (
    <CaptionEditor
      source={source}
      seconds={v.seconds}
      lang={v.captions?.tracks[0]?.lang ?? w.lang}
      value={v.captions ?? null}
      busy={busy}
      problem={problem}
      onCancel={onClose}
      onSave={async (c) => {
        setBusy(true);
        setProblem(null);
        const r = await session.api.post(`/v1/me/videos/${v.id}/captions`, { captions: c });
        setBusy(false);
        if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
        onClose();
        reload();
      }}
    />
  );
}

/** Video settings: Data Saver, Balanced or High; viewing history (see, pause, clear); people you keep up with. */
export function VideoSettings() {
  const { w, prefs, setPrefs, session, snap, lite } = useApp();
  const [used, setUsed] = useState(0);
  useEffect(() => {
    if (downloadsSupported() && snap.me) void bytesUsed(snap.me.userId).then(setUsed);
  }, [snap.me]);
  const { colors } = useTheme();
  const [paused, setPaused] = useState<boolean | null>(null);
  const [seen, setSeen] = useState<Item[] | null>(null);
  const [keeping, setKeeping] = useState<Creator[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [h, k] = await Promise.all([session.api.get<{ paused: boolean; items: Item[] }>('/v1/me/video-history'), session.api.get<{ keepingUpWith: Creator[] }>('/v1/me/keep-up')]);
    if (h.ok) {
      setPaused(h.data.paused);
      setSeen(h.data.items);
    }
    if (k.ok) setKeeping(k.data.keepingUpWith);
  }, [session]);
  useEffect(() => {
    void load();
  }, [load]);
  const me = snap.me?.userId ?? '';
  return (
    <Page testID="video-settings">
      <Section title={w.t('video.quality')} hint={w.t('video.qualityHint')}>
        <Choice<Quality>
          label={w.t('video.quality')}
          value={prefs.videoQuality}
          onChange={(videoQuality) => setPrefs({ videoQuality })}
          testID="video-quality"
          options={video.quality.settings.map((s) => ({ value: s.id as Quality, label: w.t(`video.quality.${s.id}` as WordKey), hint: w.t(`video.quality.${s.id}.hint` as WordKey, { mb: mbPerMinute(s.id as Quality, true), wifi: mbPerMinute(s.id as Quality, false) }) }))}
        />
      </Section>
      <Section title={w.t('video.evenVolume')} hint={w.t('video.evenVolumeHint')}>
        <Padded>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md }}>
            <Text variant="body.primary" style={{ flex: 1 }}>{w.t('video.evenVolumeSwitch')}</Text>
            <Switch
              value={prefs.evenVolume}
              onValueChange={(evenVolume) => setPrefs({ evenVolume })}
              accessibilityLabel={w.t('video.evenVolumeSwitch')}
              accessibilityRole="switch"
              trackColor={{ false: colors.border.control, true: colors.brand.fill }}
              thumbColor={colors.background.card}
              testID="even-volume"
            />
          </View>
        </Padded>
      </Section>
      <Section title={w.t('captions.title')} hint={w.t('captions.settingsHint')}>
        <Padded>
          <View style={{ paddingVertical: space.md }}>
            <Check flush label={w.t('captions.show')} hint={w.t('captions.showHint')} checked={prefs.captions} onChange={(captions) => setPrefs({ captions })} testID="captions-on" />
            {prefs.captions ? <Check flush label={w.t('captions.dual')} hint={w.t('captions.dualHint')} checked={prefs.dualCaptions} onChange={(dualCaptions) => setPrefs({ dualCaptions })} testID="captions-dual" /> : null}
          </View>
        </Padded>
      </Section>
      <Section title={w.t('video.hand')} hint={w.t('video.handHint')}>
        <Padded>
          <Choice<'auto' | 'left' | 'right'>
            label={w.t('video.hand')}
            flush
            value={prefs.playerHand}
            onChange={(playerHand) => setPrefs({ playerHand })}
            options={[
              { value: 'auto', label: w.t('video.hand.auto') },
              { value: 'left', label: w.t('video.hand.left') },
              { value: 'right', label: w.t('video.hand.right') },
            ]}
            testID="player-hand"
          />
        </Padded>
      </Section>
      {downloadsSupported() ? (
        <Section title={w.t('video.downloads')} hint={w.t('video.downloadsHint', { days: video.downloads.expiresAfterDaysUnopened })}>
          <Padded>
            <View style={{ gap: space.md, paddingVertical: space.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <Text variant="body.primary" style={{ flex: 1 }}>{w.t('video.downloadsMobile')}</Text>
                <Switch
                  value={prefs.downloadsOnMobileData}
                  onValueChange={(downloadsOnMobileData) => setPrefs({ downloadsOnMobileData })}
                  accessibilityLabel={w.t('video.downloadsMobile')}
                  accessibilityRole="switch"
                  trackColor={{ false: colors.border.control, true: colors.brand.fill }}
                  thumbColor={colors.background.card}
                  testID="downloads-mobile"
                />
              </View>
              <Text variant="body.secondary" tone="secondary" testID="downloads-used">{w.t('video.downloadsUsed', { used: w.size(used), limit: w.size((lite ? video.downloads.spaceMb.lite : video.downloads.spaceMb.free) * 1024 * 1024) })}</Text>
            </View>
          </Padded>
        </Section>
      ) : null}
      <Section title={w.t('video.history')} hint={w.t('video.historyHint', { days: video.history.days })}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Text variant="body.primary" style={{ flex: 1 }}>{w.t('video.historyPause')}</Text>
              <Switch
                value={paused === true}
                disabled={paused === null}
                onValueChange={async (on) => {
                  const r = await session.api.post('/v1/me/video-history', { paused: on });
                  if (r.ok) setPaused(on);
                  else setNote(w.t('video.needsConnection'));
                }}
                accessibilityLabel={w.t('video.historyPause')}
                accessibilityRole="switch"
                trackColor={{ false: colors.border.control, true: colors.brand.fill }}
                thumbColor={colors.background.card}
                testID="history-pause"
              />
            </View>
            <Text variant="body.secondary" tone="secondary" testID="history-count">{seen === null ? w.t('video.needsConnection') : seen.length ? w.tn('video.historyCount', seen.length) : w.t('video.historyNone')}</Text>
            {seen?.slice(0, 10).map((s) => (
              <Text key={s.id} variant="body.secondary">{`${s.title ?? formatName(w, s.format, false)} · ${nameOf(s.creator, w.t('video.someone'))}`}</Text>
            ))}
            <Button
              size="sm"
              variant="secondary"
              icon="delete"
              label={w.t('video.historyClear')}
              disabled={!seen?.length}
              onPress={async () => {
                const r = await session.api.del('/v1/me/video-history');
                if (r.ok) {
                  setSeen([]);
                  setNote(w.t('video.historyCleared'));
                } else setNote(w.t('video.needsConnection'));
              }}
              testID="history-clear"
            />
            {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
          </View>
        </Padded>
      </Section>
      <Section title={w.t('video.keepingUpWith')} hint={w.t('video.keepingUpWithHint')}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            {keeping === null ? (
              <Text variant="body.secondary" tone="secondary">{w.t('video.needsConnection')}</Text>
            ) : keeping.length === 0 ? (
              <Text variant="body.secondary" tone="secondary">{w.t('video.keepingNone')}</Text>
            ) : (
              keeping.map((c) => (
                <View key={c.userId} style={{ gap: space.xs }}>
                  <PersonName displayName={c.displayName} username={c.username} fallback={w.t('video.someone')} />
                  <Button
                    size="sm"
                    variant="secondary"
                    label={w.t('video.stopKeepingUp')}
                    onPress={async () => {
                      await session.queue('keep_up.stopped', me, { creator: c.userId }, 'essential');
                      setKeeping((l) => (l ?? []).filter((x) => x.userId !== c.userId));
                    }}
                    testID={`stop-${c.userId}`}
                  />
                </View>
              ))
            )}
          </View>
        </Padded>
      </Section>
    </Page>
  );
}

const DL = video.downloads;

/** The copy a download keeps: at most 720p on the free plans (1080p downloads are a Plus extra). */
function downloadCopy(c: Copies): { copy: 'main' | 'small'; bytes: number } | null {
  if (c.main.height <= DL.freeMaxHeight) return { copy: 'main', bytes: c.main.bytes };
  if (c.small && c.small.height <= DL.freeMaxHeight) return { copy: 'small', bytes: c.small.bytes };
  return null;
}

/** Download for later: size first, Wi-Fi only unless the person allows mobile data, sealed for this account. */
function DownloadButton({ item, who }: { item: Item; who: string }) {
  const { w, session, snap, platform, prefs, lite } = useApp();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [note, setNote] = useState<string | null>(null);
  const me = snap.me?.userId ?? '';
  useEffect(() => {
    if (downloadsSupported() && me) void listDownloads(me).then((l) => l.some((d) => d.id === item.id) && setState('done'));
  }, [item.id, me]);
  if (!downloadsSupported()) return null;
  const pick = downloadCopy(item.copies);
  if (!pick) return null;
  const waitWifi = platform.meteredData() && !prefs.downloadsOnMobileData;
  if (state === 'done') {
    return (
      <View style={{ gap: space.xs }}>
        <Text variant="body.secondary" tone="secondary" testID="downloaded">{w.t('video.downloaded')}</Text>
        <Button size="sm" variant="secondary" icon="delete" label={w.t('video.removeDownload')} onPress={async () => { await removeDownload(item.id); setState('idle'); setNote(null); }} testID="download-remove" />
      </View>
    );
  }
  return (
    <View style={{ gap: space.xs }}>
      <Button
        size="sm"
        variant="secondary"
        icon="download"
        label={w.t('video.download', { size: w.size(pick.bytes) })}
        loading={state === 'busy'}
        disabled={waitWifi || snap.connection === 'offline'}
        onPress={async () => {
          const limit = (lite ? DL.spaceMb.lite : DL.spaceMb.free) * 1024 * 1024;
          if ((await bytesUsed(me)) + pick.bytes > limit) return setNote(w.t('video.downloadFull', { size: w.size(limit) }));
          setState('busy');
          setNote(null);
          const sealer = await session.fileSealer();
          const res = sealer ? await fetch(`${platform.apiBase}/v1/videos/${item.id}/file?copy=${pick.copy}`, { credentials: 'same-origin' }).catch(() => null) : null;
          if (!sealer || !res?.ok) {
            setState('idle');
            return setNote(w.t('video.needsConnection'));
          }
          const sealed = await sealer.sealBytes(new Uint8Array(await res.arrayBuffer()));
          const now = new Date().toISOString();
          await addDownload({ id: item.id, ownerId: me, format: item.format, title: item.title, creator: who, seconds: item.seconds, aspect: item.aspect, bytes: sealed.length, savedAt: now, openedAt: now, loudness: item.loudness ?? null }, sealed);
          setState('done');
        }}
        testID="download"
      />
      <Text variant="meta.footnote" tone="secondary">{waitWifi ? w.t('video.downloadWifi') : w.t('video.downloadHint', { days: DL.expiresAfterDaysUnopened })}</Text>
      {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
    </View>
  );
}

/** Downloaded for later, on Discover: watch offline, remove; tidied by the 30-day rule and against Yuhshi when online. */
function Downloaded() {
  const { w, session, snap } = useApp();
  const [list, setList] = useState<Download[]>([]);
  const [watching, setWatching] = useState<string | null>(null);
  const me = snap.me?.userId ?? '';
  const online = snap.connection !== 'offline';
  const load = useCallback(async () => {
    if (!downloadsSupported() || !me) return;
    const now = new Date();
    let available: string[] | undefined;
    const ids = (await listDownloads(me)).map((d) => d.id);
    if (online && ids.length) {
      const r = await session.api.post<{ available: string[] }>('/v1/videos/available', { ids });
      if (r.ok) available = r.data.available;
    }
    await tidyDownloads(me, now, available);
    setList(await listDownloads(me));
  }, [me, online, session]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!list.length) return null;
  return (
    <View testID="downloads">
      <Padded>
        <Text variant={control.label} style={{ paddingTop: space.md }}>{w.t('video.downloads')}</Text>
      </Padded>
      {list.map((d) => (
        <Padded key={d.id}>
          <View style={{ gap: space.xs, paddingVertical: space.sm }}>
            <Text variant="body.primary">{d.title ?? w.t('video.untitled', { name: d.creator })}</Text>
            <Text variant="meta.footnote" tone="secondary">{`${formatName(w, d.format, false)} · ${w.t('video.length', { seconds: d.seconds })} · ${w.size(d.bytes)}`}</Text>
            {watching === d.id ? <LocalPlayer d={d} /> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {watching !== d.id ? <Button size="sm" icon="video" label={w.t('video.watchDownload')} onPress={() => setWatching(d.id)} testID={`watch-download-${d.id}`} /> : null}
              <Button size="sm" variant="secondary" icon="delete" label={w.t('video.removeDownload')} onPress={async () => { await removeDownload(d.id); void load(); }} testID={`remove-download-${d.id}`} />
            </View>
          </View>
        </Padded>
      ))}
    </View>
  );
}

/** A download opened from its sealed copy, in memory only for as long as it plays. */
function LocalPlayer({ d }: { d: Download }) {
  const { w, session } = useApp();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    void (async () => {
      const sealer = await session.fileSealer();
      const sealed = await readDownload(d.id);
      const plain = sealer && sealed ? await sealer.openBytes(sealed) : null;
      if (!plain) return setFailed(true);
      url = URL.createObjectURL(new Blob([plain as BlobPart], { type: 'video/mp4' }));
      setUri(url);
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [d.id, session]);
  if (failed) return <Text variant="body.secondary" tone="secondary">{w.t('video.downloadLocked')}</Text>;
  if (!uri) return <Skeleton shape="list" />;
  const style = { width: '100%' as const, maxWidth: Math.round(Math.min(480, height * 0.6) * d.aspect), aspectRatio: d.aspect, alignSelf: 'flex-start' as const, borderRadius: radius.md, backgroundColor: colors.background.secondary, overflow: 'hidden' as const };
  return <LocalVideo uri={uri} label={d.title ?? w.t('video.untitled', { name: d.creator })} style={style} loudness={d.loudness ?? null} />;
}

function LocalVideo({ uri, label, style, loudness }: { uri: string; label: string; style: object; loudness: Level | null }) {
  const player = useVideoPlayer({ uri }, (p) => {
    p.loop = false;
    p.muted = true;
  });
  useEvenVolume(player, loudness);
  return <VideoView player={player} nativeControls contentFit="contain" accessibilityLabel={label} style={style} />;
}
