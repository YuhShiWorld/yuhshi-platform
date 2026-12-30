/**
 * The one door to the camera, the microphone and keeping things safe offline (rule "permissions";
 * registers/permissions.v1.json; Master Blueprint L40; build session M1). A screen says what it needs them for; YuhShi
 * says why before the phone or browser asks, and always gives a way without. After a no it asks again only when the
 * person starts that again, at most once in 30 days. Nothing else in the app opens the camera or the microphone.
 */
import { nextStep, type Said } from '@yuhshi/registers/permissions';
import { askSystem, canOpenMedia, canShowScreen, keepAsks, keepSafe, keptSafe, openScreen, openStream, systemSays, type Kind } from './media-door';

/** What the camera or microphone is for: the words people read follow it. */
export type Need = 'call' | 'talk' | 'look' | 'stage' | 'film' | 'photo' | 'name' | 'voice' | 'speak' | 'keep';
export const NEEDS: Record<Need, { kinds: Kind[]; sound: boolean }> = {
  // Calls, YuhPub and stages can go on with sound only.
  call: { kinds: ['camera', 'microphone'], sound: true },
  // A call answered with sound only: the camera is never opened until the person turns it on.
  talk: { kinds: ['microphone'], sound: true },
  // Your own picture before you answer, while you hold: never sent.
  look: { kinds: ['camera'], sound: false },
  stage: { kinds: ['camera', 'microphone'], sound: true },
  film: { kinds: ['camera', 'microphone'], sound: false },
  photo: { kinds: ['camera'], sound: false },
  name: { kinds: ['microphone'], sound: false },
  voice: { kinds: ['microphone'], sound: false },
  // Speaking instead of typing: the words are made on this device and no sound is kept.
  speak: { kinds: ['microphone'], sound: false },
  keep: { kinds: [], sound: false },
};
export type Answer = 'yes' | 'sound' | 'no';
export type May = { camera: boolean; microphone: boolean };

export interface PermissionsHostApi {
  /** Shows why, and what the person chose. */
  explain: (need: Need, kinds: Kind[], name?: string) => Promise<Answer>;
  said: (id: Kind | 'keep') => Said | null;
  remember: (ids: (Kind | 'keep')[], answer: Answer) => void;
  /** Says it is blocked and how to change that. */
  blocked: (kind: Kind, need: Need) => void;
  /** While the browser's own question is open: a word beside it. Resolves only if the person goes on with sound. */
  waiting: (need: Need, name?: string) => { sound: Promise<'sound'>; done: () => void };
}
let host: PermissionsHostApi | null = null;
/** What was said to be blocked since the app opened: said once, then only when the person taps for it. */
const told = new Set<Kind>();
export const setPermissionsHost = (h: PermissionsHostApi | null): void => {
  host = h;
  told.clear();
};
const tellBlocked = (kind: Kind, need: Need, again: boolean): void => {
  if (told.has(kind) && !again) return;
  told.add(kind);
  host?.blocked(kind, need);
};

const listeners = new Set<() => void>();
/** Allowed after all (in the settings, or by a new answer): screens waiting for the camera try again. */
export const onAllowed = (f: () => void): (() => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const tellAllowed = (): void => listeners.forEach((f) => f());

/** What may be opened now for this need, after saying why where that is due. `again`: the person tapped for it. */
export async function mayUse(need: Need, o: { again?: boolean; name?: string } = {}): Promise<May> {
  const want = NEEDS[need].kinds;
  if (!host) return { camera: want.includes('camera'), microphone: want.includes('microphone') };
  const h = host;
  const steps = await Promise.all(want.map(async (kind) => ({ kind, step: nextStep({ system: await systemSays(kind), said: h.said(kind), again: Boolean(o.again), now: Date.now() }) })));
  const ok = new Set(steps.filter((s) => s.step === 'go').map((s) => s.kind));
  const why = steps.filter((s) => s.step === 'explain').map((s) => s.kind);
  if (why.length) {
    const a = await h.explain(need, why, o.name);
    if (a === 'yes') why.forEach((k) => ok.add(k));
    if (a === 'sound') ok.add('microphone');
    if (a === 'sound' && why.includes('microphone')) h.remember(['microphone'], 'yes');
    h.remember(a === 'sound' ? ['camera'] : why, a);
    if (a !== 'no') await askSystem([...ok]);
  }
  const shut = steps.find((s) => s.step === 'blocked');
  if (shut) tellBlocked(shut.kind, need, Boolean(o.again));
  return { camera: ok.has('camera'), microphone: ok.has('microphone') };
}

/** Whether it opens without a question: allowed by the phone or browser, and by this person. */
export async function opensNow(need: Need): Promise<boolean> {
  const all = await Promise.all(NEEDS[need].kinds.map(async (k) => (await systemSays(k)) === 'granted' && (!host || host.said(k)?.answer === 'yes')));
  return all.every(Boolean);
}

/** One yes or no, for screens that open the microphone or camera in their own way (a recorder, the phone's camera). */
export async function mayStart(need: 'photo' | 'name' | 'voice' | 'speak'): Promise<boolean> {
  const may = await mayUse(need, { again: true });
  return NEEDS[need].kinds.every((k) => may[k]);
}

/** on: picture. off: blocked. none: no camera here, or another app has it. quiet: the person chose to go on without. */
export type CameraIs = 'on' | 'off' | 'none' | 'quiet';
export type Opened = { stream: MediaStream | null; camera: CameraIs };
const refused = (e: unknown) => ['NotAllowedError', 'SecurityError'].includes((e as DOMException | null)?.name ?? '');
const stop = (s: MediaStream) => s.getTracks().forEach((t) => t.stop());

/** Opens the camera and microphone. A camera that is blocked, missing or not wanted never takes the sound away. */
export async function openMedia(need: 'call' | 'talk' | 'look' | 'stage' | 'film', o: { video: MediaTrackConstraints; again?: boolean; name?: string }): Promise<Opened> {
  if (!canOpenMedia()) return { stream: null, camera: 'none' };
  const before = need === 'talk' ? null : await systemSays('camera');
  const may = await mayUse(need, { again: Boolean(o.again), ...(o.name ? { name: o.name } : {}) });
  const without: CameraIs = before === 'blocked' ? 'off' : 'quiet';
  const soundOnly = async (camera: CameraIs): Promise<Opened> => {
    if (!may.microphone || !NEEDS[need].sound) return { stream: null, camera };
    return openStream({ audio: true }).then((stream) => ({ stream, camera }), () => ({ stream: null, camera }));
  };
  if (!may.camera) return soundOnly(without);
  const asking = before === 'ask' && host ? host.waiting(need, o.name) : null;
  const both = openStream({ video: o.video, audio: may.microphone });
  try {
    const first = await (asking ? Promise.race([both, asking.sound]) : both);
    if (first === 'sound') {
      // The browser's question is still open: whatever it answers later, that picture is never used.
      both.then(stop, () => undefined);
      host?.remember(['camera'], 'sound');
      return await soundOnly('quiet');
    }
    return { stream: first, camera: 'on' };
  } catch (e) {
    if (!refused(e)) {
      // No camera here, or it is busy: filming still works without sound, and a call without a picture.
      if (need === 'film') return openStream({ video: o.video, audio: false }).then((stream) => ({ stream, camera: 'on' as const }), () => ({ stream: null, camera: 'none' as const }));
      return soundOnly('none');
    }
    host?.remember(['camera'], 'no');
    tellBlocked('camera', need, true);
    // Sound only when the browser already allows it: never a second question right after a no.
    return (await systemSays('microphone')) === 'granted' ? soundOnly('off') : { stream: null, camera: 'off' };
  } finally {
    asking?.done();
  }
}

export { canShowScreen };
/**
 * Shows a screen in a call, after the call has said why (ScreenShare.tsx): the browser asks every time and the person
 * picks a screen, a window or a tab. Null when they chose nothing, the browser said no, or it can't.
 */
export async function showScreen(): Promise<MediaStreamTrack | null> {
  if (!canShowScreen()) return null;
  try {
    const s = await openScreen();
    const t = s.getVideoTracks()[0] ?? null;
    // Never the computer's sound, even where a browser adds it.
    s.getAudioTracks().forEach((a) => a.stop());
    if (t) t.contentHint = 'detail';
    return t;
  } catch {
    return null;
  }
}

const kept = new Set<() => void>();
/** The browser was asked to keep what is saved here, or may have changed its mind: whoever shows it looks again. */
export const onKept = (f: () => void): (() => void) => {
  kept.add(f);
  return () => void kept.delete(f);
};
/**
 * Something was saved for offline: ask the browser to keep it. Only Firefox asks the person, so only there YuhShi says why
 * first. `quiet`: YuhShi saved it by itself or tries again by itself, so nobody is asked anything then.
 */
export async function keepOffline(o: { again?: boolean; quiet?: boolean } = {}): Promise<boolean> {
  if ((await keptSafe()) !== false) return true;
  if (keepAsks()) {
    if (o.quiet) return false;
    if (host) {
      const step = nextStep({ system: 'ask', said: host.said('keep'), again: Boolean(o.again), now: Date.now() });
      if (step === 'without') return false;
      if (step === 'explain') {
        const a = await host.explain('keep', []);
        host.remember(['keep'], a);
        if (a !== 'yes') return false;
      }
    }
  }
  const ok = await keepSafe();
  kept.forEach((f) => f());
  return ok;
}
