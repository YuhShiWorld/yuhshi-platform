/**
 * Permissions, shown (Master Blueprint L40, the approved boards; build session M1): why YuhShi needs the camera or
 * microphone, before the phone or browser asks; a word beside a browser's own question on computers; and, when it is
 * blocked, that the call goes on and how to turn it back on. Also Quick hide: camera, microphone and sound go off at once.
 * Mounted once with the app; screens reach it through permissions.ts.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WordKey } from '@yuhshi/i18n';
import { permission, type Said } from '@yuhshi/registers/permissions';
import { brand, cinemaDark, parts, radius, space } from '@yuhshi/tokens';
import { Button, Icon, IconTile, KeyboardRoom, KeyboardScroll, OnVideo, Text, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { canOpenSettings, hush, onSystemChange, openSettings, pretendSaid, systemSays, where, type Kind } from '../media-door';
import { NEEDS, setPermissionsHost, tellAllowed, type Answer, type Need } from '../permissions';
import { setPermissionCard } from '../permission-card';
import { AppSheet } from './AppSheet';

const P = parts.permission;
type Kept = Partial<Record<Kind | 'keep', Said>>;
declare module '../settings' {
  interface Prefs {
    /** What this person answered about the camera, microphone and keeping offline data here (device only; L40). */
    permissions?: { for: string; said: Kept };
  }
}
type Asking = { need: Need; kinds: Kind[]; name?: string; done: (a: Answer) => void };

/** Steps for the browser or phone in use, naming its real buttons. */
export function useSteps(): (what: string) => string[] {
  const { w } = useApp();
  return (what) => {
    const { browser, computer } = where();
    const id = browser === 'phone' ? (Platform.OS === 'ios' ? 'iphone' : 'phone') : browser;
    return [w.t(`perm.steps.${id}` as WordKey, { what }), ...(computer ? [w.t(`perm.steps.${computer}`, { what })] : [])];
  };
}

export function PermissionsHost() {
  const { w, prefs, setPrefs, snap, hidden } = useApp();
  const me = snap.me?.userId ?? '';
  const [asking, setAsking] = useState<Asking | null>(null);
  const [blocked, setBlocked] = useState<{ kind: Kind; need: Need } | null>(null);
  const [beside, setBeside] = useState<{ need: Need; name?: string; sound: () => void } | null>(null);
  const now = useRef({ prefs, setPrefs, me });
  now.current = { prefs, setPrefs, me };
  // Read and written together, so two answers in a row never lose one.
  const kept = useRef<{ for: string; said: Kept }>({ for: '', said: {} });
  const mine = () => {
    const p = now.current.prefs.permissions;
    // Someone else used this device last: they were asked, this person was not.
    if (kept.current.for !== now.current.me) kept.current = p?.for === now.current.me ? p : { for: now.current.me, said: {} };
    return kept.current;
  };
  /** Said to be blocked: allowed in the settings since, it opens without asking a second time. */
  const shut = useRef(new Set<Kind>());
  useEffect(() => {
    setPermissionsHost({
      explain: (need, kinds, name) => new Promise((done) => setAsking({ need, kinds, done, ...(name ? { name } : {}) })),
      said: (id) => mine().said[id] ?? (pretendSaid() ? { answer: 'yes', at: 0 } : null),
      remember: (ids, answer) => {
        kept.current = { for: now.current.me, said: { ...mine().said, ...Object.fromEntries(ids.map((id) => [id, { answer, at: Date.now() }])) } };
        now.current.setPrefs({ permissions: kept.current });
      },
      blocked: (kind, need) => {
        shut.current.add(kind);
        setBlocked({ kind, need });
      },
      waiting: (need, name) => {
        let sound = () => undefined as void;
        const chosen = new Promise<'sound'>((r) => (sound = () => r('sound')));
        setBeside({ need, sound, ...(name ? { name } : {}) });
        return { sound: chosen, done: () => setBeside(null) };
      },
    });
    return () => setPermissionsHost(null);
  }, []);
  useEffect(
    () =>
      onSystemChange(() => {
        for (const kind of [...shut.current])
          void systemSays(kind).then((says) => {
            if (says !== 'granted' || !shut.current.delete(kind)) return;
            kept.current = { for: now.current.me, said: { ...mine().said, [kind]: { answer: 'yes', at: Date.now() } } };
            now.current.setPrefs({ permissions: kept.current });
            setBlocked(null);
            tellAllowed();
          });
      }),
    [],
  );
  useEffect(() => (hidden ? hush() : undefined), [hidden]);
  const cardOpen = !hidden && Boolean(asking || blocked);
  useEffect(() => {
    setPermissionCard(cardOpen);
    return () => setPermissionCard(false);
  }, [cardOpen]);
  const answer = (a: Answer) => {
    asking?.done(a);
    setAsking(null);
  };
  if (hidden) return null;
  return (
    <>
      <Explain asking={asking} answer={answer} />
      {beside && !asking ? <Beside need={beside.need} name={beside.name} onSound={beside.sound} /> : null}
      {blocked && !asking ? <Blocked {...blocked} onClose={() => setBlocked(null)} /> : null}
    </>
  );
}

function Explain({ asking, answer }: { asking: Asking | null; answer: (a: Answer) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  // Its last words stay while the sheet moves down.
  const last = useRef<Asking | null>(null);
  if (asking) last.current = asking;
  const a = last.current;
  if (!a) return null;
  const { need, kinds, name } = a;
  const one = NEEDS[need].kinds.length > 1 && kinds.length === 1 ? (kinds[0] === 'camera' ? 'askCamera' : 'askMicrophone') : 'ask';
  const calls = need === 'call' || need === 'talk' || need === 'stage';
  return (
    <AppSheet open={asking !== null} title={w.t(`perm.${one}.${need}` as WordKey)} onClose={() => answer('no')} testID="permission-ask">
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {(kinds.length ? kinds : (['keep-offline'] as const)).map((k) => <IconTile key={k} icon={permission(k).icon as IconName} />)}
        </View>
        <Text variant="body.secondary" tone="secondary">{`${need === 'call' && name ? w.t('perm.why.callWith', { name }) : w.t(`perm.why.${need}` as WordKey)} ${w.t(canOpenSettings ? 'perm.next.phone' : 'perm.next.browser')}`}</Text>
        <View style={{ gap: space.xs }}>
          {(need === 'keep' ? (['change'] as const) : (['use', 'record', 'change'] as const)).map((p) => (
            <View key={p} style={{ flexDirection: 'row', gap: space.sm }}>
              <Icon name="check" size={P.iconRow} color={colors.state.success.text} />
              <Text variant="body.secondary" style={{ flex: 1 }}>{w.t(`perm.point.${p}`)}</Text>
            </View>
          ))}
        </View>
        <Button fullWidth label={w.t('perm.continue')} onPress={() => answer('yes')} testID="permission-continue" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {calls && kinds.includes('camera') ? <Way><Button fullWidth variant="secondary" icon="audio" label={w.t('perm.soundOnly')} onPress={() => answer('sound')} testID="permission-sound" /></Way> : null}
          <Way><Button fullWidth variant="secondary" {...(calls ? { icon: 'text' as const } : {})} label={w.t(calls ? 'perm.textOnly' : need === 'film' ? 'perm.upload' : 'perm.notNow')} onPress={() => answer('no')} testID="permission-no" /></Way>
        </View>
      </View>
    </AppSheet>
  );
}
/** Side by side where both fit, under each other where they don't. */
const Way = ({ children }: { children: React.ReactNode }) => <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 150, minWidth: 0 }}>{children}</View>;

/** Beside the browser's own question, on computers and tablets; phones put theirs over the page, so there the sheet said it. */
function Beside({ need, name, onSound }: { need: Need; name?: string | undefined; onSound: () => void }) {
  const { w } = useApp();
  const { colors, rtl } = useTheme();
  const { width } = useWindowDimensions();
  if (Platform.OS !== 'web' || width < P.beside.from) return null;
  const film = need === 'film';
  return (
    <Modal visible transparent animationType="none">
      <KeyboardRoom pointerEvents="box-none">
        {/* The browser's own box is at the left in every language. */}
        <View accessibilityLiveRegion="polite" testID="permission-beside" style={{ position: 'absolute', left: Math.min(P.beside.start, width - P.beside.width - space.lg), top: P.beside.top, width: P.beside.width, gap: space.sm, padding: space.lg, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.brand.fill, backgroundColor: colors.background.card }} {...{ dir: rtl ? 'rtl' : 'ltr' }}>
          {/* The arrow towards the browser's box. */}
          <View aria-hidden style={{ position: 'absolute', left: -P.beside.arrow - 2, top: space.xl, width: 0, height: 0, borderTopWidth: P.beside.arrow, borderBottomWidth: P.beside.arrow, borderRightWidth: P.beside.arrow, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: colors.brand.fill }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <IconTile row icon="video" />
            <Text variant="heading.card" style={{ flex: 1 }}>{w.t('perm.beside.title')}</Text>
          </View>
          <Text variant="body.secondary" tone="secondary">{film ? w.t('perm.beside.film') : need === 'call' && name ? w.t('perm.beside.callWith', { name }) : w.t('perm.beside.call')}</Text>
          {film ? null : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" label={w.t('perm.beside.sound')} onPress={onSound} testID="permission-beside-sound" /></View>}
        </View>
      </KeyboardRoom>
    </Modal>
  );
}

/** The camera or microphone is blocked: what goes on without it, and the steps for this phone or browser. Dark glass, over any stage. */
function Blocked({ kind, need, onClose }: { kind: Kind; need: Need; onClose: () => void }) {
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const steps = useSteps();
  const call = need === 'call' || need === 'stage';
  const goesOn = call ? w.t(kind === 'camera' ? 'perm.blocked.callCamera' : 'perm.blocked.callMicrophone') : need === 'film' && kind === 'camera' ? w.t('perm.blocked.filmCamera') : null;
  // On short screens it sits lower and scrolls inside itself.
  const foot = height < 560 ? space.md : P.card.bottom;
  const mic: IconName = 'mic-off';
  const title = w.t(`perm.blocked.${kind}`);
  const retry = useMemo(() => () => { onClose(); tellAllowed(); }, [onClose]);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardRoom>
      <Pressable accessible={false} onPress={onClose} style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: space.md, paddingBottom: foot + insets.bottom, paddingTop: insets.top + space.md }}>
        <OnVideo>
          <View onStartShouldSetResponder={() => true} role="dialog" aria-modal accessibilityViewIsModal accessibilityLabel={title} testID="permission-blocked" style={{ width: '100%', maxWidth: P.card.maxWidth, flexShrink: 1, borderRadius: parts.card.radius, borderWidth: 1, borderColor: cinemaDark.glassBorder, backgroundColor: cinemaDark.glassSolid, overflow: 'hidden' }}>
            <KeyboardScroll style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Icon name={kind === 'camera' ? 'camera-off' : mic} color={cinemaDark.ink} />
                <Text variant="heading.card" color={cinemaDark.ink} style={{ flex: 1 }}>{title}</Text>
              </View>
              <Text variant="body.secondary" color={cinemaDark.inkSoft}>{[goesOn, w.t('perm.howOn')].filter(Boolean).join(' ')}</Text>
              {steps(w.t(`perm.${kind}`)).map((s) => <Text key={s} variant="body.secondary" color={cinemaDark.ink} style={{ fontWeight: '600' }}>{s}</Text>)}
              <Button fullWidth {...(canOpenSettings ? { icon: 'settings' as const } : {})} label={w.t(canOpenSettings ? 'perm.settings' : 'perm.tryAgain')} onPress={canOpenSettings ? openSettings : retry} testID="permission-blocked-do" />
              <Button fullWidth variant="secondary" label={w.t('perm.notNow')} onPress={onClose} testID="permission-blocked-close" />
              {call ? <Text variant="meta.footnote" color={cinemaDark.inkSoft}>{w.t('perm.blocked.once')}</Text> : null}
            </KeyboardScroll>
          </View>
        </OnVideo>
      </Pressable>
      </KeyboardRoom>
    </Modal>
  );
}

/** The dot on your own picture: your camera or microphone is on (board "Only while in use"). */
export function MediaDot() {
  const { w } = useApp();
  return <View accessible accessibilityLabel={w.t('perm.dot')} testID="media-dot" pointerEvents="none" style={{ position: 'absolute', top: space.xs, end: space.xs, width: P.dot, height: P.dot, borderRadius: radius.full, backgroundColor: brand.human, borderWidth: 1, borderColor: cinemaDark.glassStrong }} />;
}
