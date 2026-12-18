// Keep up settings (owner, 2026-12-17, LOCKED under RATING; registers/notifications.v1.json keepUp): how much you hear
// from what you keep up with. YuhShi never picks highlights for people; people choose. Private both ways.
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
 * an "Important" Live reaches Only Live and My choice with Live ticked, never Nothing or a pause.
 */
export function deliveryFor(s: KeepUpSetting, kind: string, o: { now: Date; quietHours: boolean; teen: boolean; important?: boolean }): KeepUpTiming | null {
  if (s.level === 'nothing' || isPaused(s, o.now)) return null;
  const live = (keepUp.liveKinds as readonly string[]).includes(kind);
  let timing: KeepUpTiming | null;
  if (s.level === 'everything') timing = 'now';
  else if (s.level === 'live-only') timing = live ? 'now' : null;
  else {
    const t = s.kinds[kind];
    timing = !t || t === 'off' ? (o.important && live ? 'now' : null) : t;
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
