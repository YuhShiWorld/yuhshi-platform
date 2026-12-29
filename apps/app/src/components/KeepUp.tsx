/**
 * The Keep up pill: one part wherever a person is shown over video, so it looks and works the same everywhere: on a
 * YuhGlint, and in every call (YuhHop, YuhPub, YuhGo, G-YuhGo; owner, 2026-12-10: "you can Keep up with the other user
 * or users during YuhHop, YuhPub, YuhGo, G-YuhGo call"). Keeping up is private, works offline (queued) and never tells
 * the other person; a block ends it.
 */
import { markAsked, useAsked } from '../person';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { edits } from '@yuhshi/registers/edits';
import { applyPreset, keepUp, kindsFor, newKeepUp, presetOf, presetsFor, type KeepUpPreset, type KeepUpSetting, type KeepUpTarget } from '@yuhshi/registers/keepup';
import { space } from '@yuhshi/tokens';
import { Button, Check, KeepUpAlerts, KeepUpSettings, KeepUpStop, Choice, PassThroughPill, Row, Text, useTheme, type KeepUpAlert, type KeepUpValue } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { eventStart, isPersonSound, isThing, push as P, startSetting, stoppedThing, thingStart, type AlertSound } from '@yuhshi/registers/push';
import { hearSound, stopSound } from '../alert-sounds';
import { useApp } from '../context';
import { wasUseful } from '../popups';
import { KindlyRow } from './Kindly';
import { AppSheet } from './AppSheet';
import { EventAlerts } from './EventAlerts';
import { LetterNote } from './LetterNote';
import { ThingAlerts } from './ThingAlerts';
import { UndoBar, useUndo } from './Undo';

/**
 * Keep up settings (owner, 2026-12-17, LOCKED under RATING): one sheet for everything people keep up with, opened
 * from "Keeping up" anywhere. Kept through the outbox (works offline), private both ways.
 */
declare module '../settings' {
  interface Prefs {
    /** Your own start for new Keep ups (unset: The essentials); kept with the account, and here so it works offline. */
    keepUpStart?: KeepUpPreset | undefined;
  }
}
/** `hide` shows it stopped at once; `restore` puts it back on Undo. The stop is sent only once Undo has passed. */
type Open = { target: KeepUpTarget; targetId: string; name: string; /** Just kept up: the starting setting is the one ticked until the server answers. */ fresh?: boolean; /** Filled in by YuhAssist for the person to check; nothing is kept until they choose. */ proposed?: KeepUpPreset; hide: () => void; restore: () => void; /** Where the place has its own Undo line (in a sheet), it stops there. */ stop?: () => void };
let host: ((o: Open | null) => void) | null = null;
const known = new Map<string, KeepUpSetting>();
/** What is set for someone, as last known here, and word of a change, for the list of every Keep up. */
const heard = new Set<() => void>();
export const settingOf = (target: KeepUpTarget, id: string): KeepUpSetting | undefined => known.get(`${target}:${id}`);
export function setKnown(target: KeepUpTarget, id: string, s: KeepUpSetting): void {
  known.set(`${target}:${id}`, s);
  heard.forEach((f) => f());
}
export function onKeepUpSettings(f: () => void): () => void {
  heard.add(f);
  return () => void heard.delete(f);
}
/** What is set for everything, read once for a sign-in where a button needs to know (a shop, a place). */
let read: { session: unknown; at: number } | null = null;
export async function hydrateKeepUps(session: ReturnType<typeof useApp>['session']): Promise<void> {
  if (read?.session === session && Date.now() - read.at < 60_000) return;
  read = { session, at: Date.now() };
  const r = await session.api.get<{ settings: { target: string; targetId: string; setting: KeepUpSetting }[] }>('/v1/me/keep-up-settings');
  if (!r.ok) return void (read = null);
  // What was changed here meanwhile stands: it may still be on its way.
  for (const x of r.data.settings) if (!known.has(`${x.target}:${x.targetId}`)) known.set(`${x.target}:${x.targetId}`, x.setting);
  heard.forEach((f) => f());
}
/** Settings › Notifications › Keep ups, from any place without its own way there. */
let everyone: (() => void) | null = null;
export const openEveryKeepUp = () => everyone?.();
export function onEveryKeepUp(open: () => void): () => void {
  everyone = open;
  return () => {
    if (everyone === open) everyone = null;
  };
}
/** A YuhSpace, from a sheet without its own way there. */
let spaces: ((id: string) => void) | null = null;
export const openSpaceOf = (id: string) => spaces?.(id);
export function onSpaceOf(open: (id: string) => void): () => void {
  spaces = open;
  return () => {
    if (spaces === open) spaces = null;
  };
}
export function openKeepUpSettings(o: Open) {
  host?.(o);
}


const ALERTS = keepUp.presets.order as readonly KeepUpAlert[];

/** Mounted once in the shell: the sheet, and the one quiet line after a new Keep up. */
export function KeepUpSettingsHost() {
  const { w, session, snap, prefs } = useApp();
  const { colors } = useTheme();
  const [open, setOpen] = useState<Open | null>(null);
  const [line, setLine] = useState<Open | null>(null);
  const [value, setValue] = useState<KeepUpSetting | null>(null);
  // Alerts first (owner, 2026-12-23): the short list of choices; My choice opens every detail.
  const [view, setView] = useState<'alerts' | 'details'>('alerts');
  const me = snap.me?.userId ?? '';
  const undo = useUndo(edits.deleting.undoSeconds);
  // Stopping is quiet, like Facebook's unfollow (owner, 2026-12-22: "without the white background shading ... No noise"):
  // it applies at once with no bar; the button is back to Keep up, and a tap on it keeps up again. Screen readers hear it.
  const quietStop = (name: string, creator: string) => {
    void session.queue('keep_up.stopped', me, { creator }, 'essential');
    AccessibilityInfo.announceForAccessibility(w.t('video.stoppedKeepingUp', { name }));
  };
  useEffect(() => {
    host = (o) => setOpen(o);
    return () => {
      host = null;
    };
  }, []);
  useEffect(() => {
    if (!line) return;
    const t = setTimeout(() => setLine(null), 6000);
    return () => clearTimeout(t);
  }, [line]);
  useEffect(() => {
    if (!open) return;
    setView('alerts');
    const key = `${open.target}:${open.targetId}`;
    const begin = open.target === 'person' ? startSetting(prefs.keepUpStart) : open.target === 'event' ? eventStart() : isThing(open.target) ? thingStart(open.target) : newKeepUp(open.target);
    if (open.fresh) known.set(key, begin);
    setValue(known.get(key) ?? begin);
    void session.api.get<{ settings: { target: string; targetId: string; setting: KeepUpSetting }[] }>('/v1/me/keep-up-settings').then((r) => {
      if (!r.ok) return;
      for (const x of r.data.settings) known.set(`${x.target}:${x.targetId}`, x.setting);
      heard.forEach((f) => f());
      const mine = known.get(key);
      // A choice made while the answer was on its way stands.
      if (mine) setValue((now) => (chosen.current ? now : mine));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, session]);
  const chosen = useRef(false);
  useEffect(() => { chosen.current = false; }, [open]);
  const save = (o: Open, s: KeepUpSetting) => {
    chosen.current = true;
    setKnown(o.target, o.targetId, s);
    setValue(s);
    void session.queue('keep_up.settings_set', me, { target: o.target, targetId: o.targetId, setting: s }, 'essential');
  };
  const kindWord = (k: string) => w.t(`keepUpSettings.kind.${k}` as WordKey);
  const words = {
    howMuch: w.t('keepUpSettings.howMuch'),
    levels: { everything: w.t('keepUpSettings.level.everything'), choice: w.t('keepUpSettings.level.choice'), 'live-only': w.t('keepUpSettings.level.live-only'), nothing: w.t('keepUpSettings.level.nothing') },
    levelHints: { everything: w.t('keepUpSettings.hint.everything'), choice: w.t('keepUpSettings.hint.choice'), 'live-only': w.t('keepUpSettings.hint.live-only'), nothing: w.t('keepUpSettings.hint.nothing') },
    timing: { now: w.t('keepUpSettings.timing.now'), daily: w.t('keepUpSettings.timing.daily'), weekly: w.t('keepUpSettings.timing.weekly'), off: w.t('keepUpSettings.timing.off') },
    kinds: Object.fromEntries((open ? kindsFor(open.target) : []).map((k) => [k, kindWord(k)])),
    roundUp: w.t('keepUpSettings.roundUp'),
    where: w.t('keepUpSettings.where'),
    whereNames: { phone: w.t('keepUpSettings.where.phone'), app: w.t('keepUpSettings.where.app'), letter: w.t('keepUpSettings.where.letter') },
    whereNone: w.t('keepUpSettings.whereNone'),
    liveThrough: w.t('keepUpSettings.liveThrough'),
    liveThroughHint: w.t('keepUpSettings.liveThroughHint'),
    pause: w.t('keepUpSettings.pause'),
    pauseFor: (d: number) => w.tn('keepUpSettings.pauseFor', d),
    pausedUntil: value?.pausedUntil && Date.parse(value.pausedUntil) > Date.now() ? w.t('keepUpSettings.pausedUntil', { date: w.date(value.pausedUntil, { dateStyle: 'medium' }) }) : null,
    resume: w.t('keepUpSettings.resume'),
    stop: w.t('keepUpSettings.stop'),
  };
  // Stopping acts at once, quietly.
  const stop = () => {
    const o = open;
    if (!o) return;
    setOpen(null);
    if (o.stop) return o.stop();
    o.hide();
    quietStop(o.name, o.targetId);
  };
  return (
    <>
      {/* Mounted only while open, so it lands above a sheet that is already open (details, a person's card). */}
      {open ? <AppSheet
        // A sheet that turns into another person or event, or into every detail, starts at its top.
        key={`${open.target}:${open.targetId}:${view}`}
        open
        title={w.t(open.target === 'event' ? 'eventAlerts.title' : isThing(open.target) ? 'keepUpAlerts.title' : view === 'alerts' ? 'keepUpAlerts.title' : 'keepUpSettings.title', { name: open.name })}
        onClose={() => setOpen(null)}
        // In the details, Stop keeping up is always whole on the screen, a full-width danger button in the footer
        // (owner, 2026-12-22); in the short list it is the last row.
        footer={value && view === 'details' ? <KeepUpStop label={w.t('keepUpSettings.stop')} onPress={stop} /> : value && open.target === 'person' && open.proposed ? <Button fullWidth label={w.t('assist.keep.keep')} onPress={() => { save(open, applyPreset(open.target, open.proposed!, value)); setOpen(null); }} testID="keepup-keep" /> : undefined}
        // An event and a thing have no Stop there: it is in their own short list, or on their own page.
        {...(open.target === 'person' ? {} : { footer: undefined })}
        testID="keepup-sheet"
      >
        {value && open.target === 'event' ? <EventAlerts key={open.targetId} id={open.targetId} name={open.name} value={value} onChange={(s) => save(open, s)} onClose={() => setOpen(null)} /> : null}
        {value && isThing(open.target) ? (
          <ThingAlerts
            target={open.target}
            details={view === 'details'}
            onDetails={(on) => setView(on ? 'details' : 'alerts')}
            name={open.name}
            value={value}
            onChange={(s) => save(open, s)}
            onClose={() => setOpen(null)}
            onStop={() => {
              if (!isThing(open.target)) return;
              save(open, stoppedThing(open.target));
              setOpen(null);
              open.hide();
              AccessibilityInfo.announceForAccessibility(w.t('video.stoppedKeepingUp', { name: open.name }));
            }}
          />
        ) : null}
        {value && view === 'alerts' && open.proposed ? <Text variant="body.secondary" tone="secondary" style={{ paddingBottom: space.sm }} testID="keepup-proposed">{w.t('assist.keep.check')}</Text> : null}
        {value && view === 'alerts' && open.target === 'person' ? (
          <KeepUpAlerts
            choices={presetsFor(open.target) as KeepUpAlert[]}
            value={(open.proposed ?? presetOf(open.target, value)) as KeepUpAlert}
            onChoose={(a) => {
              save(open, applyPreset(open.target, a, value));
              // One tap chooses and closes, like YouTube's; My choice opens every detail instead.
              if (a === 'choice') setView('details');
              else setOpen(null);
            }}
            words={{
              label: w.t('keepUpAlerts.title', { name: open.name }),
              names: Object.fromEntries(ALERTS.map((a) => [a, w.t(`keepUpAlerts.${a}` as WordKey)])) as Record<KeepUpAlert, string>,
              hints: Object.fromEntries(ALERTS.map((a) => [a, w.t(`keepUpAlerts.hint.${a}` as WordKey)])) as Record<KeepUpAlert, string>,
              stop: w.t('keepUpSettings.stop'),
            }}
            onStop={stop}
          />
        ) : null}
        {value && view === 'details' ? <Row icon="back" title={w.t('keepUpAlerts.back')} onPress={() => setView('alerts')} testID="keepup-back" /> : null}
        {value && view === 'details' ? (
          <KeepUpSettings
            value={value as KeepUpValue}
            onChange={(v) => save(open, v as KeepUpSetting)}
            words={words}
            onPause={(d) => save(open, { ...value, pausedUntil: new Date(Date.now() + d * 86_400_000).toISOString() })}
            onResume={() => save(open, { ...value, pausedUntil: null })}
            liveThroughAllowed
          />
        ) : null}
        {value && (view === 'details' || isThing(open.target)) && value.level !== 'nothing' && value.where.includes('letter') ? <LetterNote words={w.t('keepUpSettings.letterHint', { name: open.name })} onLeave={() => setOpen(null)} /> : null}
        {value && view === 'details' && value.level !== 'nothing' && value.liveThroughQuiet ? <PersonSound value={value as WithSound} onChange={(v) => save(open, v)} /> : null}
        {/* Their YuhYarns can be paused on their own (owner, 2026-12-23): they leave your rows; the person is never told. */}
        {value && view === 'details' && open.target === 'person' ? <YarnPause userId={open.targetId} name={open.name} /> : null}
        {value && view === 'details' && open.target === 'person' ? <KindlyRow userId={open.targetId} name={open.name.split(' ')[0] ?? open.name} onDone={() => setOpen(null)} /> : null}
      </AppSheet> : null}
      <UndoBar state={undo} testID="keepup-stop-undo" />
    </>
  );
}

/**
 * Keep up and stopping it, with Undo (owner, 2026-12-17: "Any improvements ... Apply and build all"). Keep up goes
 * through at once. Stopping shows at once but waits a few seconds (the Undo time of every change, `edits.undoSeconds`)
 * with "Stopped keeping up with Kofi · Undo", so a slip of the finger costs nothing; leaving the screen sends it.
 */
export function useKeepUpToggle() {
  const { w, session, snap, prefs } = useApp();
  const undo = useUndo(edits.deleting.undoSeconds);
  const [line, setLine] = useState<Open | null>(null);
  useEffect(() => {
    if (!line) return;
    const t = setTimeout(() => setLine(null), 6000);
    return () => clearTimeout(t);
  }, [line]);
  const me = snap.me?.userId ?? '';
  // Stopping is quiet, like Facebook's unfollow (owner, 2026-12-22: "without the white background shading ... No noise"):
  // it applies at once with no bar; the button is back to Keep up, and a tap on it keeps up again. Screen readers hear it.
  const quietStop = (name: string, creator: string) => {
    void session.queue('keep_up.stopped', me, { creator }, 'essential');
    AccessibilityInfo.announceForAccessibility(w.t('video.stoppedKeepingUp', { name }));
  };
  return {
    /** `set` shows the new state; on Undo it is called again with the old one. */
    toggle: (creator: string, name: string, on: boolean, set: (on: boolean) => void) => {
      const hide = () => set(false);
      const restore = () => set(true);
      const stop = () => {
        hide();
        quietStop(name, creator);
      };
      if (on) {
        set(true);
        void session.queue('keep_up.started', me, { creator }, 'essential');
        askedYet(session, creator);
        wasUseful('keep-up');
        // The person's own start for new Keep ups, or the starting setting (LOCKED): Live, rooms and new YuhGlints right away, the rest daily.
        void session.queue('keep_up.settings_set', me, { target: 'person', targetId: creator, setting: startSetting(prefs.keepUpStart) }, 'essential');
        // Keep up applies at once, and Alerts opens so the person chooses what to hear (owner, 2026-12-23: "when you
        // click Keep up, you should choose your alert options for that person"). Closing it keeps the starting setting.
        return openKeepUpSettings({ target: 'person', targetId: creator, name, fresh: true, hide, restore, stop });
      }
      // "Keeping up" opens Keep up settings; Stop keeping up is inside, with Undo.
      setLine(null);
      openKeepUpSettings({ target: 'person', targetId: creator, name, hide, restore, stop });
    },
    /** An explicit "Stop keeping up" (a list of the people you keep up with): stops at once in place, with Undo. */
    stop: (creator: string, name: string, set: (on: boolean) => void) => {
      set(false);
      // In a list the person leaves the list, so the row's own place keeps Undo (a page, never over a video).
      undo.offer(w.t('video.stoppedKeepingUp', { name }), () => void session.queue('keep_up.stopped', me, { creator }, 'essential'), () => set(true));
    },
    /** A private profile: asks to keep up, or takes the question back. Nothing starts before their yes. */
    ask: (creator: string, on: boolean) => {
      void session.queue(on ? 'keep_up.started' : 'keep_up.stopped', me, { creator }, 'essential');
      markAsked(creator, on);
    },
    undo,
    line,
    change: () => {
      if (!line) return;
      setLine(null);
      openKeepUpSettings(line);
    },
  };
}

/** Whether Keep up only asked (a private profile): known once YuhShi's server has it. */
function askedYet(session: ReturnType<typeof useApp>['session'], userId: string): void {
  setTimeout(() => void session.api.get<{ asked: boolean; keepsUp: boolean }>(`/v1/profiles/${userId}`).then((r) => r.ok && markAsked(userId, r.data.asked && !r.data.keepsUp)), 1500);
}

/** In place where Keep up was tapped: the starting setting once ("· Change"), and the Undo line after stopping. */
export function KeepUpUndo({ state, testID }: { state: ReturnType<typeof useKeepUpToggle>; testID: string }) {
  return (
    <>
      <UndoBar state={state.undo} testID={testID} />
    </>
  );
}

export function KeepUpPill({ userId, name, value, onChange, testID = 'keep-up' }: { userId: string; name: string; /** Given where the screen also changes it elsewhere (More). */ value?: boolean; onChange?: (on: boolean) => void; testID?: string }) {
  const { w, session, snap, prefs } = useApp();
  const [own, setOwn] = useState(false);
  const keeping = value ?? own;
  // A private profile was only asked: the pill says so (person.ts).
  const asked = useAsked(userId);
  const me = snap.me?.userId ?? '';
  const toggle = () => {
    if (keeping) {
      // Over video too, "Keeping up" opens Keep up settings; stopping is inside it.
      return openKeepUpSettings({ target: 'person', targetId: userId, name, hide: () => { setOwn(false); onChange?.(false); }, restore: () => { setOwn(true); onChange?.(true); } });
    }
    setOwn(true);
    onChange?.(true);
    void session.queue('keep_up.started', me, { creator: userId }, 'essential');
    askedYet(session, userId);
    wasUseful('keep-up');
    void session.queue('keep_up.settings_set', me, { target: 'person', targetId: userId, setting: startSetting(prefs.keepUpStart) }, 'essential');
    // Alerts opens over the video too (owner, 2026-12-23).
    openKeepUpSettings({ target: 'person', targetId: userId, name, fresh: true, hide: () => { setOwn(false); onChange?.(false); }, restore: () => { setOwn(true); onChange?.(true); } });
  };
  // The same pill as Add sound on the ＋ camera (owner, 2026-12-11), so every pass-through screen has one pill.
  return (
    <PassThroughPill
      icon={keeping && asked ? 'timer' : keeping ? 'check' : 'add'}
      label={keeping && asked ? w.t('person.asked') : keeping ? w.t('video.rail.keeping') : w.t('video.rail.keepUp')}
      accessibilityLabel={keeping && asked ? w.t('person.askedSpoken', { name }) : keeping ? w.t('video.keepingUpName', { name }) : w.t('video.keepUpWith', { name })}
      selected={keeping}
      onPress={toggle}
      bold
      testID={testID}
    />
  );
}

/** A sound of their own for someone whose Live comes through quiet hours (improvement 27); choosing one plays it. */
type WithSound = KeepUpSetting & { sound?: AlertSound };
function PersonSound({ value, onChange }: { value: WithSound; onChange: (v: WithSound) => void }) {
  const { w } = useApp();
  useEffect(() => stopSound, []);
  const same = 'live';
  return (
    <View style={{ gap: space.xs, paddingTop: space.sm }} testID="keepup-sound">
      <Text variant="label.control" aria-hidden>{w.t('push.sound.theirs')}</Text>
      <Choice
        flush
        layout="menu"
        label={w.t('push.sound.theirs')}
        first={[same]}
        options={[{ value: same, label: w.t('push.sound.same') }, ...(P.sounds.people as AlertSound[]).map((s) => ({ value: s as string, label: w.t(`push.sound.${s}` as WordKey) }))]}
        value={value.sound ?? same}
        onChange={(s) => {
          const { sound: _was, ...rest } = value;
          hearSound(s as AlertSound);
          onChange(isPersonSound(s) ? { ...rest, sound: s } : rest);
        }}
        testID="keepup-sound-choice"
      />
      <Text variant="meta.footnote" tone="secondary">{w.t('push.sound.where')}</Text>
    </View>
  );
}

/** Pause one person's YuhYarns, the same switch as the YuhYarn player's More. */
function YarnPause({ userId, name }: { userId: string; name: string }) {
  const { w, session } = useApp();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    void session.api.get<{ paused: string[] }>('/v1/yarns/paused').then((r) => setOn(r.ok ? r.data.paused.includes(userId) : false));
  }, [session, userId]);
  if (on === null) return null;
  return (
    <Check
      flush
      label={w.t('yarn.pause', { name: name.split(' ')[0] ?? name })}
      hint={w.t('yarn.pauseHint')}
      checked={on}
      onChange={(v) => {
        setOn(v);
        void session.api.post('/v1/yarns/pause', { creator: userId, on: v }).then((r) => r.ok || setOn(!v));
      }}
      testID="keepup-yarn-pause"
    />
  );
}
