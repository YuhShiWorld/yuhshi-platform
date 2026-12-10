/**
 * YuhHop (owner, 2026-12-09; registers/now.v1.json): instant 1:1 video with someone in another country who also
 * tapped it. Setup (who you'd like to meet), Finding someone, the call and Report. The call goes only through YuhShi's
 * relay, so nobody sees the other's internet address; both pictures stay softened until both tap Ready; Next, Report
 * and Block are always one tap away; nothing is recorded, except the last seconds of the other picture when you Report.
 * Free on every plan with no time limit: Free at 360p with one short ad between matches (never during a call), HD on
 * Wi-Fi in Plus and above. Gender-based matching is a Plus choice that both sides must agree to (women-only is free for
 * women), off in every country until counsel clears it there.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { now as NOW, type Gender, type GenderPreference } from '@yuhshi/registers/now';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Flag, GlassButton, Icon, Row, Skeleton, Text, useCinema, useReducedMotion, useSpacing, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { PREVIEW } from '../settings';
import { takeStartNow } from '../now-intent';
import type { Navigate } from './Shell';

type CallView = {
  id: string;
  startedAt: string;
  other: { userId: string; username: string | null; displayName: string | null; country: string | null; languages: string[] } | null;
  youReady: boolean;
  theyReady: boolean;
  ended: { at: string; reason: string } | null;
  makesOffer: boolean;
};
type Status = {
  open: boolean;
  preview: boolean;
  ageChecked: boolean;
  plus: boolean;
  gender: Gender | null;
  genderMatching: { open: boolean; womenOnlyFree?: boolean };
  callsLeftToday: number | null;
  quality: { wifi: number; mobile: number };
  ads: boolean;
  call: CallView | null;
};
type Signal = { kind: 'offer' | 'answer' | 'candidate'; body: unknown };
type Stage = 'setup' | 'finding' | 'ad' | 'call' | 'ended';
type ReasonId = (typeof safety.reasons)[number]['id'];

const POLL = NOW.calls.signalPollMs;
const AD_SECONDS = NOW.ads.maxSeconds;
const EVIDENCE = NOW.safety.reportEvidenceSeconds;

/** Which wants a person may pick: Plus picks any; women may pick women for free; otherwise only Anyone. */
export function wantsChoices(s: Pick<Status, 'plus' | 'gender' | 'genderMatching'>): { value: GenderPreference; locked: boolean }[] {
  return (NOW.gender.preferences as readonly GenderPreference[]).map((value) => ({
    value,
    locked: value !== 'anyone' && !(s.genderMatching.open && (s.plus || (value === 'women' && s.gender === 'woman'))),
  }));
}

/** A language's name in the reader's language (CLDR). */
function languageName(code: string, ui: string): string {
  try {
    return new Intl.DisplayNames([ui], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The phrase list for a call: the other person's language when we have it, otherwise English. */
export function phrasesFor(languages: readonly string[]): { lang: string; lines: readonly string[] } {
  const all = NOW.phrasebook.languages as Record<string, readonly string[]>;
  const lang = languages.find((l) => all[l.split('-')[0]!]) ?? 'en';
  return { lang: lang.split('-')[0]!, lines: all[lang.split('-')[0]!] ?? all.en! };
}

export function Now({ nav }: { nav: Navigate }) {
  const { w, session, snap, prefs, setPrefs } = useApp();
  const { colors } = useTheme();
  const { edge, cardPadding } = useSpacing();
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>('setup');
  const [call, setCall] = useState<CallView | null>(null);
  // The last choices are kept, so a start from the Live sheet uses them (owner, 2026-12-10).
  const [wants, setWantsState] = useState<GenderPreference>(prefs.nowWants ?? 'anyone');
  const [learning, setLearningState] = useState<string | null>(prefs.nowLearning ?? null);
  const setWants = (v: GenderPreference) => {
    setWantsState(v);
    setPrefs({ nowWants: v });
  };
  const setLearning = (v: string | null) => {
    setLearningState(v);
    setPrefs({ nowLearning: v });
  };
  const [matches, setMatches] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const stageRef = useRef<Stage>('setup');
  stageRef.current = stage;

  const load = useCallback(async () => {
    const r = await session.api.get<Status>('/v1/now');
    if (!r.ok) return setFailed(r.kind === 'offline' ? w.t('now.offline') : r.message ?? w.t('now.failed'));
    setFailed(null);
    setStatus(r.data);
    // A kept choice that is no longer allowed (a plan ended, a country closed it) falls back to Anyone.
    if (wantsChoices(r.data).find((c) => c.value === wants)?.locked !== false) setWantsState('anyone');
    const startAsked = takeStartNow();
    if (r.data.call && !r.data.call.ended) {
      setCall(r.data.call);
      setStage('call');
    } else if (startAsked && prefs.nowIntroSeen && r.data.ageChecked && r.data.open) {
      // Live direct start (owner, 2026-12-10): straight into finding someone. The first time, the page itself is the
      // introduction, and its Start goes straight in too.
      setStage('finding');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, w]);
  useEffect(() => {
    void load();
  }, [load]);

  // Finding someone: ask again every second; the server matches whoever fits both ways, oldest first.
  useEffect(() => {
    if (stage !== 'finding') return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const r = await session.api.post<{ state: 'waiting' | 'matched'; call?: CallView }>('/v1/now/queue', { wants, learning });
      if (!live || stageRef.current !== 'finding') return;
      if (!r.ok) {
        setNotice(r.kind === 'offline' ? w.t('now.offline') : r.message ?? w.t('now.failed'));
        setStage('setup');
        return;
      }
      if (r.data.state === 'matched' && r.data.call) {
        setCall(r.data.call);
        setMatches((n) => n + 1);
        setStage('call');
        return;
      }
      timer = setTimeout(() => void tick(), POLL);
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [stage, session, wants, learning, w]);

  const find = useCallback(() => {
    setNotice(null);
    if (!prefs.nowIntroSeen) setPrefs({ nowIntroSeen: true });
    // One short ad between matches for Free (never before the first match, never in a call).
    setStage(status?.ads && matches > 0 ? 'ad' : 'finding');
  }, [status, matches, prefs.nowIntroSeen, setPrefs]);
  const cancel = useCallback(() => {
    void session.api.del('/v1/now/queue');
    setStage('setup');
  }, [session]);
  const after = useCallback(
    (how: 'next' | 'end' | 'report' | 'block' | 'they-left') => {
      setCall(null);
      if (how === 'next') find();
      else {
        setNotice(how === 'report' ? w.t('now.reported') : how === 'block' ? w.t('now.blocked') : how === 'they-left' ? w.t('now.theyLeft') : null);
        setStage('setup');
      }
    },
    [find, w],
  );

  if (failed) {
    return (
      <Page testID="now">
        <Padded>
          <Banner tone="warning" icon="weak-connection" message={failed} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="now-failed" />
        </Padded>
      </Page>
    );
  }
  if (!status) {
    return (
      <Page testID="now">
        <Padded>
          <Skeleton shape="text" rows={4} />
        </Padded>
      </Page>
    );
  }

  const choices = wantsChoices(status);
  const learnable = (NOW.phrasebook.languages ? Object.keys(NOW.phrasebook.languages) : []).filter((l) => !(snap.me?.languages ?? []).includes(l));
  const hero = { borderRadius: parts.hero.radius, padding: cardPadding ?? parts.hero.padding, gap: parts.hero.gap };

  return (
    <Page testID="now">
      <View style={{ paddingHorizontal: edge, gap: space.xxs }}>
        <Text variant="heading.screen" accessibilityRole="header">{w.t('now.title')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('now.intro')}</Text>
      </View>

      {status.preview ? <Padded><Banner tone="info" icon="lock" message={w.t('now.previewOnly')} testID="now-preview" /></Padded> : null}
      {notice ? <Padded><Banner tone="success" icon="check" message={notice} testID="now-notice" /></Padded> : null}

      {!status.ageChecked ? (
        <Padded>
          <Banner tone="warning" icon="safety" message={w.t('now.ageFirst')} action={{ label: w.t('now.checkAge'), onPress: () => nav.open('settings.age-check') }} testID="now-age" />
        </Padded>
      ) : !status.open ? (
        <Padded>
          <Banner tone="info" icon="time-capsule" message={w.t('now.notOpen')} testID="now-not-open" />
        </Padded>
      ) : (
        <>
          <View style={[{ marginHorizontal: edge, backgroundColor: colors.brand.fill, ...hero }]} {...({ dataSet: { part: 'card' } } as object)} testID="now-start-card">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Icon name="video" color={colors.brand.onFill} />
              <Text variant="heading.card" color={colors.brand.onFill} style={{ flexShrink: 1 }}>{w.t('now.meetSomeone')}</Text>
            </View>
            <Text variant="body.secondary" color={colors.brand.onFill}>
              {w.t('now.freeLine', { height: String(status.quality.mobile) })}
              {` ${status.plus ? w.t('now.hdLine', { height: String(status.quality.wifi) }) : w.t('now.hdWithPlus', { height: String(NOW.quality.plusAndAbove.height) })}`}
            </Text>
            {stage === 'finding' ? (
              <View style={{ gap: space.sm }} testID="now-finding" accessibilityLiveRegion="polite">
                <Text variant="body.primary" color={colors.brand.onFill}>{w.t('now.finding')}</Text>
                <Button variant="connection" fullWidth icon="close" label={w.t('common.cancel')} onPress={cancel} testID="now-cancel" />
              </View>
            ) : stage === 'ad' ? (
              <BetweenAd onDone={() => setStage('finding')} />
            ) : (
              <Button variant="connection" fullWidth icon="video" label={w.t('now.start')} onPress={find} testID="now-start" />
            )}
            {status.callsLeftToday !== null ? <Text variant="meta.footnote" color={colors.brand.onFill} testID="now-cap">{w.tn('now.callsLeft', status.callsLeftToday)}</Text> : null}
          </View>

          <Section title={w.t('now.whoTitle')} hint={w.t('now.whoHint')}>
            <Padded>
              <Choice
                label={w.t('now.wants')}
                value={wants}
                onChange={(v) => {
                  const c = choices.find((x) => x.value === v);
                  if (c?.locked) return setNotice(status.genderMatching.open ? w.t('now.plusOnly') : w.t('now.genderClosed'));
                  setWants(v);
                }}
                options={choices.map((c) => ({ value: c.value, label: w.t(`now.wants.${c.value}` as WordKey), hint: c.locked ? (status.genderMatching.open ? w.t('now.lockedPlus') : w.t('now.lockedCounsel')) : undefined }))}
                layout="list"
                flush
                testID="now-wants"
              />
            </Padded>
            <Text variant="meta.footnote" tone="secondary" style={{ paddingHorizontal: edge }} testID="now-wants-note">{w.t('now.bothAgree')}</Text>
          </Section>

          <Section title={w.t('now.youTitle')} hint={w.t('now.youHint')}>
            <Padded>
              <Choice
                label={w.t('now.you')}
                value={status.gender ?? 'prefer-not-to-say'}
                onChange={(g) => {
                  setStatus({ ...status, gender: g });
                  void session.api.put('/v1/me/gender', { gender: g });
                }}
                options={(NOW.gender.choices as readonly Gender[]).map((g) => ({ value: g, label: w.t(`now.gender.${g}` as WordKey) }))}
                layout="list"
                flush
                testID="now-gender"
              />
            </Padded>
          </Section>

          <Section title={w.t('now.languageTitle')} hint={w.t('now.languageHint')}>
            <Padded>
              <Choice
                label={w.t('now.learning')}
                value={learning ?? 'none'}
                onChange={(v) => setLearning(v === 'none' ? null : v)}
                options={[{ value: 'none', label: w.t('now.learning.none') }, ...learnable.map((l) => ({ value: l, label: languageName(l, w.lang) }))]}
                layout="list"
                flush
                testID="now-learning"
              />
            </Padded>
          </Section>

          <Section title={w.t('now.safetyTitle')}>
            {(['ready', 'relay', 'report', 'never'] as const).map((k) => (
              <Row key={k} icon={k === 'ready' ? 'hide' : k === 'relay' ? 'lock' : k === 'report' ? 'report' : 'safety'} title={w.t(`now.safety.${k}` as WordKey)} testID={`now-safety-${k}`} />
            ))}
          </Section>
        </>
      )}

      {call ? <CallStage call={call} plus={status.plus} onDone={after} /> : null}
    </Page>
  );
}

/** One short YuhAds ad between matches for Free (owner, 2026-12-09), then finding someone carries on by itself. */
function BetweenAd({ onDone }: { onDone: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [left, setLeft] = useState(AD_SECONDS);
  useEffect(() => {
    if (left <= 0) return onDone();
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left, onDone]);
  return (
    <View style={{ gap: space.xs, padding: space.md, borderRadius: parts.card.radius, backgroundColor: colors.background.card }} testID="now-ad" accessibilityLiveRegion="polite">
      <Text variant="meta.footnote" tone="secondary">{w.t('now.adLabel')}</Text>
      <Text variant="body.primary">{w.t('now.adSample')}</Text>
      <Text variant="meta.footnote" tone="secondary" testID="now-ad-left">{w.tn('now.adLeft', left)}</Text>
    </View>
  );
}

/** A video element placed inside a View (the web build draws Views as elements). */
function VideoTile({ stream, src, muted, mirror, soft, label, testID }: { stream?: MediaStream | null; src?: string; muted: boolean; mirror?: boolean; soft: boolean; label: string; testID: string }) {
  const host = useRef<unknown>(null);
  const el = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const h = host.current as unknown as HTMLElement | null;
    if (!h || typeof document === 'undefined') return;
    const v = document.createElement('video');
    v.muted = muted;
    v.playsInline = true;
    v.autoplay = true;
    v.loop = Boolean(src);
    v.setAttribute('aria-hidden', 'true');
    v.dataset.nowTile = testID;
    Object.assign(v.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover', transition: 'filter 300ms' });
    h.appendChild(v);
    el.current = v;
    return () => {
      v.srcObject = null;
      v.remove();
      el.current = null;
    };
  }, [muted, src, testID]);
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    if (src) v.src = src;
    else v.srcObject = stream ?? null;
    void v.play?.().catch(() => undefined);
  }, [stream, src]);
  useEffect(() => {
    if (!el.current) return;
    // Softened until both have tapped Ready: blurred enough that nothing can be made out.
    el.current.style.filter = soft ? 'blur(28px) saturate(0.6)' : 'none';
    el.current.style.transform = mirror ? 'scaleX(-1)' : 'none';
  }, [soft, mirror]);
  return <View ref={host as never} accessible accessibilityLabel={label} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, overflow: 'hidden' }} testID={testID} />;
}

/** The call: the other picture fills the screen, yours sits small in a corner; tools stay one tap away. */
function CallStage({ call, plus, onDone }: { call: CallView; plus: boolean; onDone: (how: 'next' | 'end' | 'report' | 'block' | 'they-left') => void }) {
  const { w, session } = useApp();
  const cinema = useCinema();
  const insets = useSafeAreaInsets();
  const { edge } = useSpacing();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [view, setView] = useState(call);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [camera, setCamera] = useState<'asking' | 'on' | 'off'>('asking');
  const [sheet, setSheet] = useState<null | 'report' | 'phrases'>(null);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [sending, setSending] = useState(false);
  const frames = useRef<string[]>([]);
  const pc = useRef<RTCPeerConnection | null>(null);
  const both = view.youReady && view.theyReady;
  const other = view.other;
  const name = other?.displayName ?? (other?.username ? `@${other.username}` : w.t('video.someone'));

  // Your camera, at the plan's height: HD on Wi-Fi in Plus, 360p otherwise (registers/now.v1.json quality).
  useEffect(() => {
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia) return setCamera('off');
    let live = true;
    let got: MediaStream | null = null;
    const h = plus ? NOW.quality.plusAndAbove.height : NOW.quality.free.height;
    md.getUserMedia({ video: { facingMode: 'user', height: { ideal: h } }, audio: true }).then(
      (s) => {
        if (!live) return s.getTracks().forEach((t) => t.stop());
        got = s;
        setLocal(s);
        setCamera('on');
      },
      () => live && setCamera('off'),
    );
    return () => {
      live = false;
      got?.getTracks().forEach((t) => t.stop());
    };
  }, [plus]);

  // The connection: through the relay only. The preview has nobody on the other end, so a sample picture stands in.
  useEffect(() => {
    if (PREVIEW || typeof RTCPeerConnection === 'undefined' || camera === 'asking') return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waiting: RTCIceCandidateInit[] = [];
    void (async () => {
      const relay = await session.api.get<{ iceServers: RTCIceServer[]; iceTransportPolicy: RTCIceTransportPolicy }>('/v1/now/relay');
      if (!live || !relay.ok) return;
      const p = new RTCPeerConnection({ iceServers: relay.data.iceServers, iceTransportPolicy: 'relay' });
      pc.current = p;
      local?.getTracks().forEach((t) => p.addTrack(t, local));
      p.ontrack = (e) => setRemote(e.streams[0] ?? null);
      p.onicecandidate = (e) => e.candidate && void session.api.post(`/v1/now/calls/${call.id}/signal`, { kind: 'candidate', body: e.candidate.toJSON() });
      if (call.makesOffer) {
        await p.setLocalDescription(await p.createOffer());
        await session.api.post(`/v1/now/calls/${call.id}/signal`, { kind: 'offer', body: p.localDescription?.toJSON() });
      }
      const poll = async () => {
        const r = await session.api.get<{ call: CallView | null; signals?: Signal[] }>('/v1/now/call');
        if (!live) return;
        if (r.ok && (!r.data.call || r.data.call.id !== call.id)) return onDone('they-left');
        if (r.ok && r.data.call) {
          setView(r.data.call);
          for (const s of r.data.signals ?? []) {
            if (s.kind === 'offer') {
              await p.setRemoteDescription(s.body as RTCSessionDescriptionInit);
              await p.setLocalDescription(await p.createAnswer());
              await session.api.post(`/v1/now/calls/${call.id}/signal`, { kind: 'answer', body: p.localDescription?.toJSON() });
            } else if (s.kind === 'answer') await p.setRemoteDescription(s.body as RTCSessionDescriptionInit);
            else if (p.remoteDescription) await p.addIceCandidate(s.body as RTCIceCandidateInit).catch(() => undefined);
            else waiting.push(s.body as RTCIceCandidateInit);
          }
          if (p.remoteDescription) while (waiting.length) await p.addIceCandidate(waiting.shift()!).catch(() => undefined);
        }
        timer = setTimeout(() => void poll(), POLL);
      };
      void poll();
    })();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      pc.current?.close();
      pc.current = null;
    };
  }, [call.id, call.makesOffer, camera, local, session, onDone]);

  // In the preview the other person taps Ready a moment after you.
  useEffect(() => {
    if (!PREVIEW || !view.youReady || view.theyReady) return;
    const t = setTimeout(() => setView((v) => ({ ...v, theyReady: true })), 1200);
    return () => clearTimeout(t);
  }, [view.youReady, view.theyReady]);

  // Evidence for Report: the other picture, one small frame a second, kept only in memory for the last 10 seconds.
  useEffect(() => {
    if (!both || typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    const t = setInterval(() => {
      const v = document.querySelector<HTMLVideoElement>('video[data-now-tile="now-remote"]');
      if (!v || !v.videoWidth) return;
      canvas.width = 320;
      canvas.height = Math.round((320 * v.videoHeight) / v.videoWidth);
      canvas.getContext('2d')?.drawImage(v, 0, 0, canvas.width, canvas.height);
      try {
        frames.current = [...frames.current, canvas.toDataURL('image/jpeg', 0.6)].slice(-EVIDENCE);
      } catch {
        // A picture the browser won't let us read (never in a real call): nothing is kept.
      }
    }, 1000);
    return () => clearInterval(t);
  }, [both]);

  const ready = async () => {
    setView((v) => ({ ...v, youReady: true }));
    const r = await session.api.post<{ call: CallView }>(`/v1/now/calls/${call.id}/ready`);
    if (r.ok && !PREVIEW) setView(r.data.call);
  };
  const leave = async (how: 'next' | 'end' | 'block') => {
    await session.api.post(`/v1/now/calls/${call.id}/${how}`);
    onDone(how);
  };
  const report = async () => {
    if (!reason) return;
    setSending(true);
    const r = await session.api.post(`/v1/now/calls/${call.id}/report`, { reason, alsoBlock, frames: frames.current });
    setSending(false);
    if (r.ok || r.kind === 'offline') onDone('report');
  };

  const phrases = phrasesFor(other?.languages ?? []);
  const corner = Math.round(Math.min(width, height) * 0.28);
  const sampleSrc = PREVIEW ? './demo-video.mp4' : undefined;

  return (
    <Modal visible transparent={false} animationType={reduced ? 'none' : 'fade'} onRequestClose={() => void leave('end')} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: cinema.background }} testID="now-call" accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel={w.t('now.callWith', { name })}>
        {remote || sampleSrc ? (
          <VideoTile stream={remote} src={sampleSrc} muted={Boolean(sampleSrc)} soft={!both} label={w.t('now.theirPicture', { name })} testID="now-remote" />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: edge }} testID="now-connecting">
            <Text variant="body.primary" color={cinema.ink}>{w.t('now.connecting')}</Text>
          </View>
        )}

        <View style={{ flex: 1, paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.sm, paddingHorizontal: edge, justifyContent: 'space-between' }} pointerEvents="box-none">
          {/* Who: name, country and the languages they speak. Never gender. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: cinema.glassStrong, borderRadius: parts.chip.radius, paddingHorizontal: space.md, paddingVertical: space.xs }} testID="now-who">
            {other?.country ? <Flag code={other.country} size={24} /> : null}
            <View style={{ flexShrink: 1 }}>
              <Text variant="label.control" color={cinema.ink} numberOfLines={1}>{name}</Text>
              {other?.country ? <Text variant="meta.footnote" color={cinema.inkSoft} numberOfLines={1}>{w.country(other.country)}</Text> : null}
            </View>
          </View>

          {!both ? (
            <View style={{ alignItems: 'center', gap: space.sm, backgroundColor: cinema.glassStrong, borderRadius: parts.card.radius, padding: space.lg, alignSelf: 'center', maxWidth: 420 }} testID="now-soft">
              <Icon name="hide" color={cinema.ink} />
              <Text variant="body.primary" color={cinema.ink} style={{ textAlign: 'center' }}>{view.youReady ? w.t('now.waitingForThem', { name }) : w.t('now.softStart')}</Text>
              {!view.youReady ? <Button fullWidth icon="show" label={w.t('now.ready')} onPress={() => void ready()} testID="now-ready" /> : null}
            </View>
          ) : <View />}

          <View style={{ gap: space.md }}>
            {/* Your picture, small, mirrored like a mirror. */}
            <View style={{ alignSelf: 'flex-end', width: corner, height: Math.round(corner * 1.33), borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: cinema.glassSolid, borderWidth: 1, borderColor: cinema.glassBorder }} testID="now-self">
              {camera === 'on' ? <VideoTile stream={local} muted mirror soft={false} label={w.t('now.yourPicture')} testID="now-local" /> : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xxs, padding: space.xs }}>
                  <Icon name="camera-off" color={cinema.inkSoft} />
                  <Text variant="meta.footnote" color={cinema.inkSoft} style={{ textAlign: 'center' }}>{camera === 'asking' ? w.t('now.cameraAsking') : w.t('now.cameraOff')}</Text>
                </View>
              )}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm }} testID="now-tools">
              <GlassButton icon="report" label={w.t('now.report')} accessibilityLabel={w.t('now.reportLabel', { name })} onPress={() => setSheet('report')} testID="now-report" />
              <GlassButton icon="block" label={w.t('now.block')} accessibilityLabel={w.t('now.blockLabel', { name })} onPress={() => void leave('block')} testID="now-block" />
              <GlassButton icon="phrasebook" label={w.t('now.phrases')} accessibilityLabel={w.t('now.phrases')} onPress={() => setSheet('phrases')} testID="now-phrases" />
              <GlassButton icon="close" label={w.t('now.end')} accessibilityLabel={w.t('now.end')} onPress={() => void leave('end')} testID="now-end" />
              <GlassButton icon="skip-forward" solid label={w.t('now.next')} accessibilityLabel={w.t('now.next')} onPress={() => void leave('next')} testID="now-next" />
            </View>
          </View>
        </View>

        <AppSheet open={sheet === 'report'} title={w.t('now.reportTitle', { name })} onClose={() => setSheet(null)} testID="now-report-sheet">
          <View style={{ gap: space.md }}>
            <Text variant="body.secondary" tone="secondary">{w.tn('now.evidenceNote', EVIDENCE)}</Text>
            <Choice
              layout="list"
              label={w.t('safety.why')}
              value={reason}
              onChange={setReason}
              options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))}
              testID="now-report-reason"
              flush
            />
            <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="now-report-block" flush />
            <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} disabled={!reason} loading={sending} onPress={() => void report()} testID="now-report-send" />
          </View>
        </AppSheet>

        <AppSheet open={sheet === 'phrases'} title={w.t('now.phrasesTitle', { language: languageName(phrases.lang, w.lang) })} onClose={() => setSheet(null)} testID="now-phrases-sheet">
          <ScrollView contentContainerStyle={{ gap: space.xs }}>
            {phrases.lines.map((line, i) => (
              <Phrase key={i} line={line} lang={phrases.lang} meaning={w.t(`now.phrase.${NOW.phrasebook.ids[i]}` as WordKey)} />
            ))}
            <Text variant="meta.footnote" tone="secondary">{w.t('now.subtitlesLater')}</Text>
          </ScrollView>
        </AppSheet>
      </View>
    </Modal>
  );
}

/** One phrase: tap to hear it, in the other person's language, with what it means in yours. */
function Phrase({ line, lang, meaning }: { line: string; lang: string; meaning: string }): ReactNode {
  const { colors } = useTheme();
  // The phrase keeps its own direction inside an Arabic screen (and the other way round).
  const dir = { writingDirection: lang === 'ar' ? 'rtl' : 'ltr', textAlign: lang === 'ar' ? 'right' : 'left' } as const;
  const say = () => {
    if (Platform.OS !== 'web' || typeof speechSynthesis === 'undefined') return;
    const u = new SpeechSynthesisUtterance(line);
    u.lang = lang;
    speechSynthesis.speak(u);
  };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${line}. ${meaning}`} onPress={say} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}>
      <Icon name="pronounce" color={colors.brand.text} />
      <View style={{ flex: 1 }}>
        <Text variant="label.control" style={dir} {...({ lang } as object)}>{line}</Text>
        <Text variant="meta.footnote" tone="secondary">{meaning}</Text>
      </View>
    </Pressable>
  );
}
