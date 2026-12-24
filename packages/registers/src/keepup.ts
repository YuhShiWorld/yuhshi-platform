// Keep up settings (owner, 2026-12-17, LOCKED under RATING; registers/notifications.v1.json keepUp): how much you hear
// from what you keep up with. YuhShi never picks highlights for people; people choose. Private both ways.
import type { AlertSound } from './push';
import notificationsRegister from '../../../registers/notifications.v1.json';

export const keepUp = notificationsRegister.keepUp;
export type KeepUpTarget = keyof typeof notificationsRegister.keepUp.targets;
export type KeepUpLevel = (typeof notificationsRegister.keepUp.levels)[number];
export type KeepUpTiming = (typeof notificationsRegister.keepUp.timing)[number];
export type KeepUpWhere = (typeof notificationsRegister.keepUp.where)[number];

export interface KeepUpSetting {
  level: KeepUpLevel;
  /** With "My choice": each kind's own timing, or off. */
  kinds: Record<string, KeepUpTiming | 'off'>;
  /** Everything not right away goes in this round-up. */
  roundUp: Exclude<KeepUpTiming, 'now'>;
  where: KeepUpWhere[];
  pausedUntil: string | null;
  liveThroughQuiet: boolean;
  /** Their own alert sound, only for someone whose Live comes through quiet hours (registers/push.v1.json sounds). */
  sound?: AlertSound;
}

export const kindsFor = (target: KeepUpTarget): readonly string[] => keepUp.targets[target];

/** The starting setting for a new Keep up (section 4, LOCKED): Live, rooms and new YuhGlints right away, the rest daily at 18:00; teens start with round-ups only. */
export function newKeepUp(target: KeepUpTarget, teen = false): KeepUpSetting {
  const now = teen ? keepUp.teenDefaults.now : keepUp.defaults.now;
  return {
    level: 'choice',
    kinds: Object.fromEntries(kindsFor(target).map((k) => [k, (now as readonly string[]).includes(k) ? 'now' : 'daily'])) as Record<string, KeepUpTiming>,
    roundUp: 'daily',
    where: ['phone', 'app'],
    pausedUntil: null,
    liveThroughQuiet: false,
  };
}

/** Is it paused now? A pause ends by itself. */
export const isPaused = (s: KeepUpSetting, now: Date) => s.pausedUntil !== null && Date.parse(s.pausedUntil) > now.getTime();

/**
 * When something new reaches the person: right away, in a round-up, or not at all. Nothing while paused or with
 * Nothing; quiet hours turn "now" into the round-up, except Live for the people chosen to come through (never teens);
 * an "Important" Live reaches Only Live and My choice with Live ticked (also in a round-up), never Nothing, a pause or
 * Live switched off.
 */
export function deliveryFor(s: KeepUpSetting, kind: string, o: { now: Date; quietHours: boolean; teen: boolean; important?: boolean }): KeepUpTiming | null {
  if (s.level === 'nothing' || isPaused(s, o.now)) return null;
  const live = (keepUp.liveKinds as readonly string[]).includes(kind);
  let timing: KeepUpTiming | null;
  if (s.level === 'everything') timing = 'now';
  else if (s.level === 'live-only') timing = live ? 'now' : null;
  else {
    const t = s.kinds[kind];
    timing = !t || t === 'off' ? null : o.important && live ? 'now' : t;
  }
  if (timing === 'now' && o.quietHours && !(live && s.liveThroughQuiet && !o.teen)) return s.roundUp;
  return timing;
}

/** The one-line summary shown under Keep up and in the list ("Live and new YuhGlints right away"). */
export function summaryKinds(s: KeepUpSetting): { now: string[]; roundUp: string[] } {
  const now: string[] = [];
  const roundUp: string[] = [];
  for (const [k, t] of Object.entries(s.kinds)) (t === 'now' ? now : t === 'off' ? [] : roundUp).push(k);
  return { now, roundUp };
}

/** "Let Live through quiet hours" is for at most 5, and never on teen accounts. */
export const mayLetLiveThrough = (alreadyChosen: number, teen: boolean) => !teen && alreadyChosen < keepUp.liveThroughQuiet.max;

// Alerts (owner, 2026-12-23: "when you click Keep up, you should choose your alert options for that person"): one
// short list of ready choices. Each is only a quick way to set the Keep up setting above, so the server, quiet hours
// and every other rule work as before; "My choice" opens every detail.
export type KeepUpPreset = (typeof notificationsRegister.keepUp.presets.order)[number];
const P = keepUp.presets;
const has = (target: KeepUpTarget, kinds: readonly string[]) => kindsFor(target).some((k) => kinds.includes(k));

/** The choices offered for what is kept up with: only those that mean something for it; teens get round-ups only. */
export function presetsFor(target: KeepUpTarget, teen = false): KeepUpPreset[] {
  return (P.order as readonly KeepUpPreset[]).filter((p) => {
    if (teen) return (P.teens as readonly string[]).includes(p);
    if (p === 'videos') return has(target, P.videoKinds);
    if (p === 'yarns') return has(target, P.yarnKinds);
    if (p === 'live-only') return has(target, keepUp.liveKinds);
    return true;
  });
}

const onPhone = (where: readonly KeepUpWhere[]): KeepUpWhere[] => (where.includes('phone') ? [...where] : ['phone', ...where]);
const only = (target: KeepUpTarget, kinds: readonly string[], timing: KeepUpTiming) => Object.fromEntries(kindsFor(target).map((k) => [k, kinds.includes(k) ? timing : 'off'])) as KeepUpSetting['kinds'];
const all = (target: KeepUpTarget, timing: KeepUpTiming) => Object.fromEntries(kindsFor(target).map((k) => [k, timing])) as KeepUpSetting['kinds'];

/** The setting a choice stands for. A pause and "Let Live through quiet hours" are kept as they were. */
export function applyPreset(target: KeepUpTarget, preset: KeepUpPreset, was: KeepUpSetting, teen = false): KeepUpSetting {
  const base = { ...was, where: onPhone(was.where) };
  switch (preset) {
    case 'everything': return { ...base, level: 'everything' };
    case 'essentials': return { ...base, ...newKeepUp(target, teen), where: base.where, pausedUntil: was.pausedUntil, liveThroughQuiet: was.liveThroughQuiet };
    case 'videos': return { ...base, level: 'choice', kinds: only(target, P.videoKinds, 'now') };
    case 'yarns': return { ...base, level: 'choice', kinds: only(target, P.yarnKinds, 'now') };
    case 'live-only': return { ...base, level: 'live-only' };
    case 'daily': return { ...base, level: 'choice', kinds: all(target, 'daily'), roundUp: 'daily' };
    case 'weekly': return { ...base, level: 'choice', kinds: all(target, 'weekly'), roundUp: 'weekly' };
    case 'quiet': {
      const where = was.where.filter((x) => x !== 'phone');
      return { ...was, level: 'everything', where: where.includes('app') ? where : ['app', ...where] };
    }
    case 'nothing': return { ...was, level: 'nothing' };
    default: return { ...was, level: 'choice' };
  }
}

const sameKinds = (a: KeepUpSetting['kinds'], b: KeepUpSetting['kinds']) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if ((a[k] ?? 'off') !== (b[k] ?? 'off')) return false;
  return true;
};

/** Which choice a setting is, for the tick; anything set by hand is "My choice". */
export function presetOf(target: KeepUpTarget, s: KeepUpSetting, teen = false): KeepUpPreset {
  if (s.level === 'nothing') return 'nothing';
  if (s.level === 'live-only') return 'live-only';
  if (s.level === 'everything') return s.where.includes('phone') ? 'everything' : 'quiet';
  if (!s.where.includes('phone')) return 'choice';
  for (const p of ['essentials', 'videos', 'yarns', 'daily', 'weekly'] as const) {
    if (!presetsFor(target, teen).includes(p) && p !== 'essentials') continue;
    if (sameKinds(applyPreset(target, p, s, teen).kinds, s.kinds)) return p;
  }
  return 'choice';
}
