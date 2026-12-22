/**
 * The Keep up pill: one part wherever a person is shown over video, so it looks and works the same everywhere: on a
 * YuhGlint, and in every call (YuhHop, YuhPub, YuhGo, G-YuhGo; owner, 2026-12-10: "you can Keep up with the other user
 * or users during YuhHop, YuhPub, YuhGo, G-YuhGo call"). Keeping up is private, works offline (queued) and never tells
 * the other person; a block ends it.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { edits } from '@yuhshi/registers/edits';
import { kindsFor, newKeepUp, type KeepUpSetting, type KeepUpTarget } from '@yuhshi/registers/keepup';
import { space } from '@yuhshi/tokens';
import { Button, KeepUpSettings, KeepUpStop, PassThroughPill, Text, useTheme, type KeepUpValue } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { UndoBar, useUndo } from './Undo';

/**
 * Keep up settings (owner, 2026-12-17, LOCKED under RATING): one sheet for everything people keep up with, opened
 * from "Keeping up" anywhere. Kept through the outbox (works offline), private both ways.
 */
/** `hide` shows it stopped at once; `restore` puts it back on Undo. The stop is sent only once Undo has passed. */
type Open = { target: KeepUpTarget; targetId: string; name: string; hide: () => void; restore: () => void; /** Where the place has its own Undo line (in a sheet), it stops there. */ stop?: () => void };
let host: ((o: Open | null) => void) | null = null;
let firstLine: ((o: Open | null) => void) | null = null;
const known = new Map<string, KeepUpSetting>();
export function openKeepUpSettings(o: Open) {
  host?.(o);
}

/** "Live and new YuhGlints right away, the rest in a daily round-up · Change", once, where Keep up was tapped. */
function FirstLine({ onChange, floating = false, testID = 'keepup-first-line' }: { onChange: () => void; floating?: boolean; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={[{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, padding: space.sm, borderRadius: space.md, backgroundColor: colors.background.secondary }, floating ? { position: 'absolute', bottom: space.xxl * 2, start: space.md, end: space.md } : null]} testID={testID}>
      <Text variant="body.secondary" style={{ flex: 1, minWidth: 120 }}>{w.t('keepUpSettings.firstLine')}</Text>
      <Button size="sm" variant="secondary" label={w.t('keepUpSettings.change')} onPress={onChange} testID={`${testID}-change`} />
    </View>
  );
}

/** Mounted once in the shell: the sheet, and the one quiet line after a new Keep up. */
export function KeepUpSettingsHost() {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const [open, setOpen] = useState<Open | null>(null);
  const [line, setLine] = useState<Open | null>(null);
  const [value, setValue] = useState<KeepUpSetting | null>(null);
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
    firstLine = (o) => setLine(o);
    return () => {
      host = null;
      firstLine = null;
    };
  }, []);
  useEffect(() => {
    if (!line) return;
    const t = setTimeout(() => setLine(null), 6000);
    return () => clearTimeout(t);
  }, [line]);
  useEffect(() => {
    if (!open) return;
    const key = `${open.target}:${open.targetId}`;
    setValue(known.get(key) ?? newKeepUp(open.target));
    void session.api.get<{ settings: { target: string; targetId: string; setting: KeepUpSetting }[] }>('/v1/me/keep-up-settings').then((r) => {
      if (!r.ok) return;
      for (const x of r.data.settings) known.set(`${x.target}:${x.targetId}`, x.setting);
      const mine = known.get(key);
      if (mine) setValue(mine);
    });
  }, [open, session]);
  const save = (o: Open, s: KeepUpSetting) => {
    known.set(`${o.target}:${o.targetId}`, s);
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
        open
        title={w.t('keepUpSettings.title', { name: open.name })}
        onClose={() => setOpen(null)}
        // Stop keeping up is always whole on the screen, a full-width danger button in the footer (owner, 2026-12-22).
        footer={value ? <KeepUpStop label={w.t('keepUpSettings.stop')} onPress={stop} /> : undefined}
        testID="keepup-sheet"
      >
        {value ? (
          <KeepUpSettings
            value={value as KeepUpValue}
            onChange={(v) => save(open, v as KeepUpSetting)}
            words={words}
            onPause={(d) => save(open, { ...value, pausedUntil: new Date(Date.now() + d * 86_400_000).toISOString() })}
            onResume={() => save(open, { ...value, pausedUntil: null })}
            liveThroughAllowed
          />
        ) : null}
      </AppSheet> : null}
      <UndoBar state={undo} testID="keepup-stop-undo" />
      {line ? <FirstLine onChange={() => { const o = line; setLine(null); setOpen(o); }} floating /> : null}
    </>
  );
}

/**
 * Keep up and stopping it, with Undo (owner, 2026-12-17: "Any improvements ... Apply and build all"). Keep up goes
 * through at once. Stopping shows at once but waits a few seconds (the Undo time of every change, `edits.undoSeconds`)
 * with "Stopped keeping up with Kofi · Undo", so a slip of the finger costs nothing; leaving the screen sends it.
 */
export function useKeepUpToggle() {
  const { w, session, snap } = useApp();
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
        // The starting setting (LOCKED): Live, rooms and new YuhGlints right away, the rest daily; said once in place.
        void session.queue('keep_up.settings_set', me, { target: 'person', targetId: creator, setting: newKeepUp('person') }, 'essential');
        setLine({ target: 'person', targetId: creator, name, hide, restore, stop });
        return;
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
    undo,
    line,
    change: () => {
      if (!line) return;
      setLine(null);
      openKeepUpSettings(line);
    },
  };
}

/** In place where Keep up was tapped: the starting setting once ("· Change"), and the Undo line after stopping. */
export function KeepUpUndo({ state, testID }: { state: ReturnType<typeof useKeepUpToggle>; testID: string }) {
  return (
    <>
      {state.line ? <FirstLine onChange={state.change} /> : null}
      <UndoBar state={state.undo} testID={testID} />
    </>
  );
}

export function KeepUpPill({ userId, name, value, onChange, testID = 'keep-up' }: { userId: string; name: string; /** Given where the screen also changes it elsewhere (More). */ value?: boolean; onChange?: (on: boolean) => void; testID?: string }) {
  const { w, session, snap } = useApp();
  const [own, setOwn] = useState(false);
  const keeping = value ?? own;
  const me = snap.me?.userId ?? '';
  const toggle = () => {
    if (keeping) {
      // Over video too, "Keeping up" opens Keep up settings; stopping is inside it.
      return openKeepUpSettings({ target: 'person', targetId: userId, name, hide: () => { setOwn(false); onChange?.(false); }, restore: () => { setOwn(true); onChange?.(true); } });
    }
    setOwn(true);
    onChange?.(true);
    void session.queue('keep_up.started', me, { creator: userId }, 'essential');
    void session.queue('keep_up.settings_set', me, { target: 'person', targetId: userId, setting: newKeepUp('person') }, 'essential');
    firstLine?.({ target: 'person', targetId: userId, name, hide: () => { setOwn(false); onChange?.(false); }, restore: () => { setOwn(true); onChange?.(true); } });
  };
  // The same pill as Add sound on the ＋ camera (owner, 2026-12-11), so every pass-through screen has one pill.
  return (
    <PassThroughPill
      icon={keeping ? 'check' : 'add'}
      label={keeping ? w.t('video.rail.keeping') : w.t('video.rail.keepUp')}
      accessibilityLabel={keeping ? w.t('video.keepingUpName', { name }) : w.t('video.keepUpWith', { name })}
      selected={keeping}
      onPress={toggle}
      bold
      testID={testID}
    />
  );
}
