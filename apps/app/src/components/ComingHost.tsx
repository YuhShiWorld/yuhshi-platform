/**
 * Keeps coming dates ready to ring without internet (NOTICE part 2). Phones keep them themselves, so they ring with
 * YuhShi closed; a browser rings them only while YuhShi is open in some tab. Whatever the device doesn't keep, the
 * server sends, so nothing is said twice.
 */
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { holdKey, notice, type Alarm, type Coming } from '@yuhshi/registers/notice';
import { PlayPrompt, type PromptCue } from '@yuhshi/ui';
import { onChanged } from '../api';
import { allComing, CHANGES, forgetComing, here, setAlarms, setComing, stopsToTell, toldStop } from '../coming';
import { useApp } from '../context';
import { requestCreate } from '../viewer-bus';
import { openEvent } from '../event-bus';
import { openExperience } from '../explore-bus';
import { openTutorLesson } from '../tutoring';
import { openCourse } from '../learn-bus';
import { keepComing, RINGS_CLOSED, showComing } from '../push';
import { openNote } from '../push-open';
import { ringFor } from '../tones/play';
import { soundsOn } from '../tones/ring-prefs';
import { readChoices } from '../tones/store';
import type { Navigate } from '../screens/Shell';

const LATE = notice.coming.sameWithinMinutes * 60_000;

export function openComing(nav: Navigate, url: string): void {
  const [, , kind, raw] = url.split('/');
  const id = decodeURIComponent(raw ?? '');
  if (kind === 'event') openEvent(nav, id);
  else if (kind === 'experience') openExperience(nav, id);
  else if (kind === 'lesson') openTutorLesson(nav, id);
  else if (kind === 'course') openCourse(nav, id);
  else if (kind === 'day') nav.open('day.home');
  // A call you said you'd make: ＋ opens on Live with the YuhGo list.
  else if (kind === 'call') requestCreate('live', null, 'go');
  else {
    openNote(id);
    nav.open('notifications');
  }
}

export function ComingHost({ me }: { me: string }) {
  const { session, snap, lang, platform, prefs, w } = useApp();
  // Discreet mode: what a phone or a closed tab shows never says what it is about.
  const outside = (c: Coming): Coming => (prefs.discreet ? { ...c, title: w.t('notice.plain') } : c);
  const online = snap.connection !== 'offline';
  const [cue, setCue] = useState<PromptCue | null>(null);
  const shared = useRef(false);
  useEffect(() => {
    here(platform, me, !shared.current);
    // Coming back, or leaving: the time is noted, and a long absence is known on return.
    const s = AppState.addEventListener('change', () => here(platform, me, !shared.current));
    const t = setInterval(() => here(platform, me, !shared.current), 5 * 60_000);
    return () => {
      s.remove();
      clearInterval(t);
      forgetComing();
    };
  }, [platform, me]);
  useEffect(() => {
    if (!online) return;
    let on = true;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      // An alarm stopped here without internet is told first, so it doesn't come back.
      for (const s of [...stopsToTell()]) if ((await session.api.post('/v1/me/alarms/stop', { ...s, lang })).ok) toldStop(platform, me, s.id);
      const r = await session.api.get<{ coming: Coming[]; alarms?: Alarm[]; shared: boolean }>(`/v1/me/coming?lang=${lang}`);
      if (!on || !r.ok || !Array.isArray(r.data.coming)) return;
      shared.current = r.data.shared;
      setComing(platform, me, r.data.coming, !r.data.shared);
      const alarms = r.data.alarms ?? [];
      setAlarms(platform, me, alarms, !r.data.shared);
      if (r.data.shared) platform.prefs.remove('yuh_coming');
      const tone = (await readChoices(me).catch(() => ({}) as Awaited<ReturnType<typeof readChoices>>)).events?.tone;
      const kept = await keepComing(r.data.coming.map(outside), !soundsOn() || tone === 'silent' ? 'quiet' : tone === 'vibrate' ? 'vibrate' : 'device', alarms.map((a) => (prefs.discreet ? { ...a, title: w.t('notice.plain') } : a))).catch(() => ({ dates: [], alarms: [] }));
      if (on && RINGS_CLOSED) void session.api.post('/v1/me/coming/kept', { keeps: [...kept.alarms.map((a) => holdKey({ kind: `alarm-${a.kind}`, subject: a.subject, at: a.at })), ...kept.dates.map(holdKey)].slice(0, notice.coming.most) });
    };
    void look();
    const every = setInterval(() => void look(), notice.coming.lookEveryMinutes * 60_000);
    const off = onChanged((path) => {
      if (!CHANGES.test(path)) return;
      clearTimeout(soon);
      soon = setTimeout(() => void look(), 1500);
    });
    return () => {
      on = false;
      clearInterval(every);
      clearTimeout(soon);
      off();
    };
    // What was done without internet and has now been sent can change them too.
  }, [session, platform, me, lang, online, prefs.discreet, snap.outbox.waiting === 0]);
  // With no internet, an open YuhShi says it itself. The server says it otherwise.
  useEffect(() => {
    if (online) return;
    const said = new Set<string>();
    let from = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      // A device that slept through one doesn't say it late.
      const due = allComing().filter((c) => !said.has(c.id) && Date.parse(c.at) > Math.max(from, now - LATE) && Date.parse(c.at) <= now);
      from = now;
      for (const c of due) {
        said.add(c.id);
        if (AppState.currentState === 'active') setCue({ key: now, text: c.title });
        else if (!RINGS_CLOSED) void ringFor(me, 'events', { sounds: soundsOn(), kind: c.kind }).then((heard) => showComing(outside(c), heard, prefs.discreet));
      }
    }, 5000);
    return () => clearInterval(t);
  }, [online, me, platform, prefs.discreet, w]);
  return cue ? <PlayPrompt cue={cue} /> : null;
}
