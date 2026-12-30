/**
 * What rings while YuhShi is open, also in another tab (NOTICE): the sound chosen for the group, a call until it is
 * answered. One sound at a time. It says whether it really played, so the alert keeps the device's own sound when it
 * didn't: never silence by mistake. In a browser the device's own sound is the browser's to play, so for a call on the
 * screen, where there is no alert, YuhShi's spare rings.
 */
import { notice, type NoticeGroup, type Tone, type YuhShiSound } from '@yuhshi/registers/notice';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { SOUND_FILES, stopSound } from '../alert-sounds';
import { buzzPattern } from '../haptics';
import { choiceFor, getSound, noteRang, readChoices, readPeople, type Choice } from './store';

let player: AudioPlayer | null = null;
let url: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let buzzing: ReturnType<typeof setInterval> | null = null;
/** Goes up whenever a sound begins or stops, so whoever plays several in a row knows that something came in between. */
let turn = 0;

/** Browsers let a page make a sound only after the person has touched it once in this visit. */
export const mayPlay = (): boolean => {
  const a = (globalThis.navigator as (Navigator & { userActivation?: { hasBeenActive: boolean } }) | undefined)?.userActivation;
  return a ? a.hasBeenActive : true;
};

export function stopTone(): void {
  turn += 1;
  player?.remove();
  player = null;
  if (url) URL.revokeObjectURL(url);
  url = null;
  if (timer) clearTimeout(timer);
  timer = null;
  if (buzzing) clearInterval(buzzing);
  buzzing = null;
  buzzPattern(0);
}

function start(source: number | string, o: { times: number; pattern?: number[] | undefined; most: number }): void {
  stopSound();
  stopTone();
  let left = o.times;
  player = createAudioPlayer(source);
  player.loop = o.times === 0;
  if (o.times > 1) player.addListener('playbackStatusUpdate', (s) => {
    if (!s.didJustFinish || --left <= 0) return;
    void player?.seekTo(0);
    player?.play();
  });
  player.play();
  if (o.pattern?.length) {
    const once = o.pattern.reduce((n, x) => n + x, 0);
    buzzPattern(o.pattern);
    if (o.times === 0) buzzing = setInterval(() => buzzPattern(o.pattern!), once + 600);
  }
  timer = setTimeout(stopTone, o.most * 1000);
}
const RING = [400, 200, 400, 1000];
/** An alert that YuhShi rings itself is shown without the browser's own shake, so YuhShi gives it one. */
const SHORT = [200, 100, 200];

/**
 * An alarm the person set (registers/notice.v1.json alarm) rings again and again until it is stopped, with the sound
 * chosen for events; where that is the device's own, or none, YuhShi's spare rings, because it was asked for. True when
 * it is heard. A browser that has not been touched in this visit makes no sound; then the first touch starts it.
 */
export async function ringAlarm(owner: string, kind: string): Promise<boolean> {
  const c = choiceFor(await readChoices(owner).catch(() => ({})), 'events', kind);
  const most = notice.alarm.ringMinutes * 60;
  if (!mayPlay()) return false;
  try {
    const own = c.tone === 'own' && c.own ? await getSound(owner, c.own) : null;
    const next = own ? URL.createObjectURL(own.made) : null;
    start(next ?? SOUND_FILES[spare(c.tone === 'vibrate' ? 'device' : c.tone)](), { times: 0, pattern: RING, most });
    url = next;
    return true;
  } catch {
    stopTone();
    return false;
  }
}

/**
 * Heard from the next room (registers/notice.v1.json sounds.room): a call rings on for a while, anything else a few
 * times with a pause. `over` hears true at the end, false when something else rang or it was stopped.
 */
export async function ringRoom(owner: string, c: Choice, call: boolean, over: (whole: boolean) => void): Promise<void> {
  const R = notice.sounds.room;
  const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
  stopTone();
  let mine = turn;
  try {
    const own = c.tone === 'own' && c.own ? await getSound(owner, c.own) : null;
    const once = own ? own.seconds * (own.edit.repeat || 1) : 2;
    const long = call ? R.callSeconds : Math.min(once, notice.sounds.own.ringMaxSeconds);
    const times = call || once > R.callSeconds / 3 ? 1 : R.times;
    for (let i = 0; i < times; i++) {
      if (i) await wait(R.pauseSeconds);
      if (turn !== mine) return over(false);
      const next = own ? URL.createObjectURL(own.made) : null;
      start(next ?? SOUND_FILES[spare(c.tone)](), { times: call ? 0 : own ? own.edit.repeat || 1 : 1, pattern: own ? (own.edit.vibrate ? own.beats : undefined) : call ? RING : SHORT, most: long + 1 });
      url = next;
      mine = turn;
      await wait(long);
      if (turn !== mine) return over(false);
      stopTone();
      mine = turn;
    }
    over(true);
  } catch {
    stopTone();
    over(false);
  }
}

/** Heard on a tap, as it will ring. */
export async function hearTone(owner: string, c: Choice): Promise<void> {
  if (c.tone === 'silent') return stopTone();
  if (c.tone === 'vibrate') return void (stopTone(), buzzPattern(RING));
  const own = c.tone === 'own' && c.own ? await getSound(owner, c.own) : null;
  if (own) return hearBlob(own.made, own.edit.vibrate ? own.beats : undefined);
  start(SOUND_FILES[spare(c.tone)](), { times: 1, most: 10 });
}
export function hearBlob(b: Blob, pattern?: number[]): void {
  const next = URL.createObjectURL(b);
  start(next, { times: 1, pattern, most: notice.sounds.own.ringMaxSeconds });
  url = next;
}
const spare = (t: Tone): YuhShiSound => (['device', 'own', 'vibrate', 'silent'].includes(t) ? 'live' : (t as YuhShiSound));

/**
 * A notice of this group has come while YuhShi is open. True when it was heard (or was meant to be silent), so the
 * alert itself stays quiet; false leaves the sound to the device. `onScreen`: a call shown here, with no alert.
 */
export async function ringFor(owner: string, group: NoticeGroup, o: { onScreen?: boolean; sounds: boolean; /** The kind of notice, which may have a sound of its own. */ kind?: string | undefined; /** Who calls: their own sound, where one was chosen. */ from?: string | null }): Promise<boolean> {
  if (!o.sounds) return true;
  const theirs = o.from ? (await readPeople(owner))[o.from] : undefined;
  const all = await readChoices(owner);
  const c: Choice = theirs ? { tone: theirs.tone, ...(theirs.own ? { own: theirs.own } : {}) } : choiceFor(all, group, o.kind);
  const note = () => void noteRang(owner, { group, ...(!theirs && o.kind && all[`kind:${o.kind}`] ? { kind: o.kind } : {}), ...c, at: Date.now() }).catch(() => undefined);
  if (c.tone === 'silent') return true;
  const call = group === 'calls';
  if (c.tone === 'vibrate') {
    stopTone();
    buzzPattern(RING);
    if (call) buzzing = setInterval(() => buzzPattern(RING), 2600);
    if (call) timer = setTimeout(stopTone, notice.sounds.own.ringMaxSeconds * 1000);
    note();
    return true;
  }
  if (c.tone === 'device' && !o.onScreen) return note(), false;
  if (!mayPlay()) return false;
  try {
    // The file is gone: YuhShi's spare rings.
    const own = c.tone === 'own' && c.own ? await getSound(owner, c.own) : null;
    const next = own ? URL.createObjectURL(own.made) : null;
    start(next ?? SOUND_FILES[spare(c.tone)](), { times: call ? 0 : own ? own.edit.repeat || 1 : 1, pattern: own ? (own.edit.vibrate ? own.beats : undefined) : call ? RING : SHORT, most: notice.sounds.own.ringMaxSeconds });
    url = next;
    note();
    return true;
  } catch {
    stopTone();
    return false;
  }
}
