// NOTICE, the one controller (owner, 2026-12-25; registers/notice.v1.json): which group a notice belongs to, how much it
// matters, what a locked screen may show, whether it may ring now, and which pop-up comes next. No device and no server
// in here, so the app, the server and the tests decide the same way.
import register from '../../../registers/notice.v1.json';

export const notice = register;
export type NoticeGroup = keyof typeof register.groups;
export type NoticeLevel = keyof typeof register.levels;
export type NoticeMode = 'everything' | 'important' | 'calls';
export type CallsQuiet = 'nobody' | 'chosen' | 'everyone';
export const NOTICE_GROUPS = Object.keys(register.groups) as NoticeGroup[];
export const NOTICE_MODES = register.modes.order as NoticeMode[];
export const CALLS_QUIET = register.quietThrough.calls.choices as CallsQuiet[];

const GROUP_OF = new Map(NOTICE_GROUPS.flatMap((g) => register.groups[g].kinds.map((k) => [k, g] as const)));
/** Anything new starts quiet and private: a kind nobody has answered for is a calm one of your own things. */
export const groupOf = (kind: string): NoticeGroup => GROUP_OF.get(kind) ?? 'own';
export const hasGroup = (kind: string): boolean => GROUP_OF.has(kind);
export const levelOf = (kind: string): NoticeLevel => ((register.levelOf as Record<string, string>)[kind] ?? register.groups[groupOf(kind)].level) as NoticeLevel;
/** Money, safety and YuhSupport never say more than "Something new in YuhShi" outside YuhShi. */
export const hiddenOutside = (kind: string): boolean => register.groups[groupOf(kind)].lock === 'hidden';
export const throughQuiet = (kind: string): boolean => register.quietThrough.kinds.includes(kind);

export const isMode = (x: unknown): x is NoticeMode => (NOTICE_MODES as unknown[]).includes(x);
export const isCallsQuiet = (x: unknown): x is CallsQuiet => (CALLS_QUIET as unknown[]).includes(x);

/** May this notice be an alert now? The list in YuhShi has it either way. */
export function mayAlert(kind: string, o: { mode: NoticeMode; quiet: boolean; chosen?: boolean; today: number }): boolean {
  const level = levelOf(kind);
  if (!register.modes.lets[o.mode].includes(level)) return false;
  if (o.quiet && !o.chosen && !throughQuiet(kind)) return false;
  return level === 'urgent' || o.today < register.dailyMost;
}
/** May this person ring now? In quiet hours: nobody, the chosen people, or everyone who keeps up both ways. */
export const mayRing = (o: { quiet: boolean; calls: CallsQuiet; chosen: boolean }): boolean => !o.quiet || o.calls === 'everyone' || (o.calls === 'chosen' && o.chosen);

// What rings: the device's own sound first, then whatever the person chose for the group (decision A).
export const YUHSHI_SOUNDS = ['live', 'video', 'event', 'message', 'tine', 'breath', 'bell', 'drum'] as const;
export type YuhShiSound = (typeof YUHSHI_SOUNDS)[number];
/** `own` is a sound of the person's own, kept on that device alone: the server only knows that there is one. */
export type Tone = 'device' | 'vibrate' | 'silent' | 'own' | YuhShiSound;
/** What a sound is chosen for: a group, or one kind of notice, which follows its group until then. */
export type ToneKey = NoticeGroup | `kind:${string}`;
export type Tones = Partial<Record<ToneKey, Tone>>;
/** The kinds of a group that can have a sound of their own; a group of one kind needs none. */
export const kindsOf = (g: NoticeGroup): readonly string[] => (register.groups[g].kinds.length > 1 ? register.groups[g].kinds : []);
const isKindKey = (k: string): boolean => k.startsWith('kind:') && NOTICE_GROUPS.some((g) => kindsOf(g).includes(k.slice(5)));
export const isTone = (x: unknown): x is Tone => typeof x === 'string' && (['device', 'vibrate', 'silent', 'own', ...YUHSHI_SOUNDS] as string[]).includes(x);
/** What is kept of what a device says it chose; anything else falls away. */
export function tones(given: unknown): Tones {
  const g = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
  // A kind that keeps the device's own sound says so: its group may have another.
  return Object.fromEntries(Object.keys(g).filter((k) => isTone(g[k]) && ((NOTICE_GROUPS as readonly string[]).includes(k) ? g[k] !== 'device' : isKindKey(k))).map((k) => [k, g[k] as Tone]));
}
export const toneFor = (t: Tones | null | undefined, group: NoticeGroup, kind?: string | null): Tone => (kind ? t?.[`kind:${kind}`] : undefined) ?? t?.[group] ?? (register.sounds.start as Tone);
/** Ready sets (point 33): what each group rings with; a group that isn't named keeps the device's own sound. */
export type ToneSet = keyof typeof register.sounds.sets;
export const TONE_SETS = Object.keys(register.sounds.sets) as ToneSet[];
export const toneSet = (s: ToneSet): Tones => register.sounds.sets[s].tones as Tones;

// Pop-ups: one at a time, in the register's order.
export type PopUpId = keyof typeof register.popUps.of;
type PopUpEntry = { shape: string; order: string; file: string; asked: boolean };
export const popUp = (id: PopUpId): PopUpEntry => register.popUps.of[id];
const place = (id: PopUpId) => register.popUps.order.indexOf(popUp(id).order);
export interface PopUpNow {
  /** A payment, a password or passkey step, a ringing call, filming, typing, a call or a playing video. */
  busy: boolean;
  /** How many offers (permission, update, install, tips) the person did not start have been shown since YuhShi was opened. */
  unasked: number;
  showing: PopUpId | null;
}
/** Which one shows now. What is showing stays, also while the person types in it, unless safety, security or a call comes. */
export function nextPopUp(waiting: readonly PopUpId[], now: PopUpNow): PopUpId | null {
  const over = (id: PopUpId) => register.popUps.over.includes(popUp(id).order);
  const may = waiting.filter((id) => over(id) || popUp(id).asked || id === now.showing || (!now.busy && ( !register.popUps.limited.includes(popUp(id).order) || now.unasked < register.popUps.mostUnasked)));
  if (!may.length) return null;
  const first = [...may].sort((a, b) => place(a) - place(b))[0]!;
  return now.showing && may.includes(now.showing) && !over(first) ? now.showing : first;
}
/** After "Not now": 14 days, then 60, then never by itself again. */
export function mayAskAgain(said: { at: number; times: number } | undefined, now: number): boolean {
  if (!said || said.times <= 0) return true;
  const days = register.popUps.againDays[said.times - 1];
  return days !== undefined && now - said.at >= days * 86_400_000;
}

// Install, and which YuhShi fits the device. Worked out on the device; nothing of this is ever sent.
export interface DeviceFacts { memoryGb?: number; saveData?: boolean; /** Slow on several days (`slowLine`), never for a moment. */ slowLine?: boolean; freeMb?: number }
export type LiteWhy = 'memory' | 'space' | 'line' | 'saver';
/** Why YuhShi Lite fits this device better, what lasts longest first; null: YuhShi fits. */
export function whyLite(d: DeviceFacts): LiteWhy | null {
  const L = register.install.lite;
  if (d.memoryGb !== undefined && d.memoryGb <= L.memoryGb) return 'memory';
  if (d.freeMb !== undefined && d.freeMb < L.freeMb) return 'space';
  if (d.slowLine === true) return 'line';
  return d.saveData === true ? 'saver' : null;
}
export const fits = (d: DeviceFacts): 'full' | 'lite' => (whyLite(d) ? 'lite' : 'full');
/** The line now, as the browser tells it; null where it doesn't. */
export function lineIsSlow(n: { network?: string; downlinkMbps?: number }): boolean | null {
  const L = register.install.lite;
  if (n.network === undefined && n.downlinkMbps === undefined) return null;
  return (n.network !== undefined && L.slow.includes(n.network)) || (n.downlinkMbps !== undefined && n.downlinkMbps > 0 && n.downlinkMbps < L.downlinkMbps);
}
/** The days the line was looked at: how often, and how often it was slow. */
export type LineDay = { day: string; looks: number; slow: number };
const dayMs = 86_400_000;
export function lookAtLine(days: readonly LineDay[], day: string, slow: boolean): LineDay[] {
  const from = Date.parse(day) - (register.install.lite.withinDays - 1) * dayMs;
  const rest = days.filter((d) => d.day !== day && Date.parse(d.day) >= from);
  const was = days.find((d) => d.day === day) ?? { day, looks: 0, slow: 0 };
  return [...rest, { day, looks: was.looks + 1, slow: was.slow + (slow ? 1 : 0) }];
}
/** Slow on enough different days, more often than not on each. */
export function slowLine(days: readonly LineDay[], day: string): boolean {
  const from = Date.parse(day) - (register.install.lite.withinDays - 1) * dayMs;
  return days.filter((d) => Date.parse(d.day) >= from && d.slow * 2 > d.looks).length >= register.install.lite.slowDays;
}
/** Short of space here, by day: kept only while it lasts. */
export function lookAtSpace(days: readonly string[], day: string, freeMb: number | undefined): string[] {
  if (freeMb === undefined) return [...days];
  if (freeMb >= register.install.lite.freeMb) return [];
  const from = Date.parse(day) - (register.install.lite.withinDays - 1) * dayMs;
  return [...days.filter((d) => d !== day && Date.parse(d) >= from), day];
}
export type LiteLater = { to: 'lite' | 'full'; why: LiteWhy };
/** Switch to YuhShi Lite, or move up to YuhShi, by itself later (point 66); null: nothing to ask. */
export function liteLater(o: { lite: boolean; trying: boolean; /** Why YuhShi said Lite fits, when it was switched on. */ because?: LiteWhy | undefined; facts: DeviceFacts; tight: readonly string[]; line: readonly LineDay[]; day: string; said?: Partial<Record<'lite' | 'full', { at: number; times: number }>> | undefined; now: number }): LiteLater | null {
  const L = register.install.later;
  if (o.trying) return null;
  if (!o.lite) {
    const why = o.tight.length >= L.tightDays && o.tight.includes(o.day) ? 'space' : o.facts.slowLine ? 'line' : null;
    return why && mayAskAgain(o.said?.lite, o.now) ? { to: 'lite', why } : null;
  }
  if (!o.because || whyLite(o.facts) !== null || !mayAskAgain(o.said?.full, o.now)) return null;
  const from = Date.parse(o.day) - (register.install.lite.withinDays - 1) * dayMs;
  const seen = o.line.filter((d) => Date.parse(d.day) >= from);
  const over = { memory: (o.facts.memoryGb ?? 0) >= L.full.memoryGb, space: (o.facts.freeMb ?? 0) >= L.full.freeMb, line: seen.length >= L.full.goodLineDays && seen.every((d) => d.slow === 0), saver: o.facts.saveData === false }[o.because];
  return over ? { to: 'full', why: o.because } : null;
}
export const mayOfferInstall = (o: { usefulVisits: number; installed: boolean; able: boolean; teen: boolean; said?: { at: number; times: number } | undefined; now: number }): boolean => o.able && !o.installed && !o.teen && o.usefulVisits >= register.install.usefulVisits && mayAskAgain(o.said, o.now);

// Coming dates that ring without internet.
export interface Coming { id: string; kind: string; subject: string; /** When it rings. */ at: string; /** When the thing itself starts. */ starts?: string; title: string; open: { call?: boolean; event?: string; experience?: string; course?: string; /** A lesson with a tutor. */ lesson?: string; day?: true; note?: string } }
/** What a device says it keeps, so the same reminder isn't sent to it as well. */
export const holdKey = (c: Pick<Coming, 'kind' | 'subject' | 'at'>): string => `${c.kind}|${c.subject}|${Math.round(Date.parse(c.at) / 60_000)}`;
export function holds(kept: unknown, n: { kind: string; subject: string; at: number }): boolean {
  if (!Array.isArray(kept)) return false;
  return kept.some((k) => {
    const [kind, subject, minute] = String(k).split('|');
    return kind === n.kind && subject === n.subject && Math.abs(Number(minute) - n.at / 60_000) <= register.coming.sameWithinMinutes;
  });
}

// Don't let me miss this: an alarm for one thing, and when it rings.
export type AlarmKind = keyof typeof register.alarm.kinds;
export const ALARM_KINDS = Object.keys(register.alarm.kinds) as AlarmKind[];
export const isAlarmKind = (x: unknown): x is AlarmKind => typeof x === 'string' && Object.hasOwn(register.alarm.kinds, x);
/** What a coming date is, for an alarm; null: nothing that starts at a time others keep too. */
export const alarmKindOf = (kind: string): AlarmKind | null => ALARM_KINDS.find((k) => register.alarm.kinds[k] === kind) ?? null;
export interface Alarm { kind: AlarmKind; subject: string; /** How long before the start. */ minutes: number; /** When it rings next. */ at: string; starts: string; title: string; open: Coming['open'] }
export const alarmId = (a: Pick<Alarm, 'kind' | 'subject'>): string => `alarm:${a.kind}:${a.subject}`;
/** Ringing now: from its moment, for as long as an alarm rings. */
export const alarmRings = (at: number, now: number): boolean => now >= at && now < at + register.alarm.ringMinutes * 60_000;
/** The choices that are still ahead. */
export const alarmChoices = (starts: number, now: number): number[] => register.alarm.minutes.filter((m) => starts - m * 60_000 > now);

/** While you were away: the groups that have something new since then, what matters most first, with up to two names; never how many. */
export interface AwayLine { group: NoticeGroup; names: string[]; more: boolean; first: string }
export function whileAway(items: ReadonlyArray<{ id: string; kind: string; at: string; unread: boolean; name: string | null }>, since: number | undefined, now: number): AwayLine[] {
  const A = register.away;
  if (since === undefined || now - since < A.fromHours * 3_600_000) return [];
  const fresh = items.filter((i) => i.unread && Date.parse(i.at) > since);
  if (fresh.length < A.fromNew) return [];
  const order: NoticeLevel[] = ['urgent', 'important', 'calm'];
  const groups = [...new Set(fresh.map((i) => groupOf(i.kind)))].sort((a, b) => order.indexOf(register.groups[a].level as NoticeLevel) - order.indexOf(register.groups[b].level as NoticeLevel));
  return groups.slice(0, A.lines).map((group) => {
    const mine = fresh.filter((i) => groupOf(i.kind) === group);
    const names = [...new Set(mine.map((i) => i.name).filter((n): n is string => !!n))];
    return { group, names: names.slice(0, 1), more: names.length > 1, first: mine[0]!.id };
  });
}

/** Very much at once: one line instead, then quiet for a while. `alerts`: other than urgent ones, in the last minutes; `last`: when the line was sent. */
export function stormNow(alerts: number, last: number | null, now: number): 'no' | 'say' | 'quiet' {
  const S = register.storm;
  if (last !== null && now - last < S.calmMinutes * 60_000) return 'quiet';
  return alerts >= S.from ? 'say' : 'no';
}

// Fewer like this.
/** Kinds that may stop alerting and stay in the list: never calls, money, safety, YuhSupport or a change to something planned. */
export const mayCalm = (kind: string): boolean => hasGroup(kind) && !(register.fewer.neverGroups as string[]).includes(groupOf(kind)) && !(register.fewer.never as string[]).includes(kind);
export type Step = 'daily' | 'weekly' | 'off';
/** One step less often for one kind of thing: right away, the round-up, once a week, not at all. Null: it comes no less already. */
export function stepDown<S extends { level: string; kinds: Record<string, string>; roundUp: string }>(s: S, kind: string, live: readonly string[]): { setting: S; to: Step } | null {
  if (s.level === 'nothing') return null;
  // A ready choice becomes the same thing kind by kind, so nothing else changes.
  const kinds: Record<string, string> = s.level === 'everything' ? Object.fromEntries(Object.keys(s.kinds).map((k) => [k, 'now'])) : s.level === 'live-only' ? Object.fromEntries(Object.keys(s.kinds).map((k) => [k, live.includes(k) ? 'now' : 'off'])) : { ...s.kinds };
  const was = kinds[kind];
  if (!was || was === 'off') return null;
  const to: Step = was === 'now' ? (s.roundUp === 'weekly' ? 'weekly' : 'daily') : was === 'daily' ? 'weekly' : 'off';
  return { setting: { ...s, level: 'choice', kinds: { ...kinds, [kind]: to } }, to };
}

// Alert health.
export type BlockedWay = keyof typeof register.health.blocked;
export type NotSeenWay = keyof typeof register.health.notSeen;
export type FixPicture = 'address' | 'menu' | 'list' | 'switch' | 'switch-off';
/**
 * Whose steps to show. The name of the browser is read only to give the right instructions, never to decide what works.
 */
export function fixFor(ua: string, touchPoints = 0): { blocked: BlockedWay; notSeen: NotSeenWay } {
  // An iPad says it is a Mac; it has a touch screen and Macs don't.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return { blocked: 'ios', notSeen: 'ios' };
  if (/Android/.test(ua)) return { blocked: /SamsungBrowser\//.test(ua) ? 'samsung' : /Firefox\//.test(ua) ? 'android-firefox' : 'android-chrome', notSeen: 'android' };
  const notSeen: NotSeenWay = /Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'mac' : 'computer';
  if (/Edg\//.test(ua)) return { blocked: 'edge', notSeen };
  if (/Firefox\//.test(ua)) return { blocked: 'firefox', notSeen };
  if (/Chrome\/|Chromium\//.test(ua)) return { blocked: 'chrome', notSeen };
  return { blocked: /Macintosh/.test(ua) && /Safari\//.test(ua) ? 'safari' : 'other', notSeen };
}
export const fixPictures = (kind: 'blocked' | 'notSeen', way: BlockedWay | NotSeenWay): FixPicture[] => (register.health[kind] as Record<string, string[]>)[way] as FixPicture[];

// One cause, one line.
export type CausePart = keyof typeof register.cause.of;
export const CAUSE_PARTS = Object.keys(register.cause.of) as CausePart[];
/** The part of YuhShi that a notice of this kind can't do without. */
export const causeOf = (kind: string): CausePart | null => CAUSE_PARTS.find((p) => (register.cause.of[p] as string[]).includes(kind)) ?? null;

// Opened inside another app, and phones that stop apps.
export type InsideApp = keyof typeof register.inside.apps;
const INSIDE: readonly [RegExp, InsideApp][] = [
  [/Instagram/, 'instagram'], [/Barcelona/, 'threads'], [/FB_IAB\/Messenger|FBAN\/Messenger|MessengerForiOS|MessengerLite/, 'messenger'], [/FBAN|FBAV|FB_IAB/, 'facebook'],
  [/musical_ly|trill_|BytedanceWebview|AppName\/ultralite|TikTok/i, 'tiktok'], [/Snapchat/, 'snapchat'], [/LinkedInApp/, 'linkedin'], [/Pinterest\//, 'pinterest'], [/\bTwitter/, 'x'], [/MicroMessenger/, 'wechat'], [/\bLine\//, 'line'], [/Reddit\//, 'reddit'], [/\bGSA\//, 'google'],
];
/** The app this page is shown inside; `other` is one whose name isn't known; null is a browser. Ask only where YuhShi isn't opened from the Home Screen. */
export function insideApp(ua: string): InsideApp | 'other' | null {
  const named = INSIDE.find(([r]) => r.test(ua));
  if (named) return named[1];
  // Android marks such a window; on an iPhone every real browser says Safari and those windows don't.
  return /Android/.test(ua) && /; wv\)/.test(ua) ? 'other' : /iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua) ? 'other' : null;
}
export const insideName = (a: InsideApp | 'other'): string | null => (a === 'other' ? null : register.inside.apps[a]);

export type Maker = keyof typeof register.phones.makers;
export const MAKERS = Object.keys(register.phones.makers) as Maker[];
export const maker = (m: Maker): { name: string | null; steps: FixPicture[] } => register.phones.makers[m] as { name: string | null; steps: FixPicture[] };
const MODELS: readonly [RegExp, Maker][] = [
  [/\b(tecno|infinix|itel)\b/i, 'tecno'], [/\b(xiaomi|redmi|poco|mi \d|mix \d|m2\d{3}[a-z]|2\d{3,}[a-z0-9]{3,})/i, 'xiaomi'], [/\b(samsung|sm-[a-z]\d|galaxy)/i, 'samsung'],
  [/\b(huawei|honor|[a-z]{3}-(al|l|lx|nx|an|tl)\d)/i, 'huawei'], [/\b(oppo|realme|oneplus|cph\d|rmx\d|ph[a-z]\d{3})/i, 'oppo'], [/\b(vivo|iqoo|v\d{4}[a-z]?\b)/i, 'vivo'],
];
/** Whose steps to show, from what the phone says about itself (its maker or model). It can always be changed by hand. */
export const makerOf = (says: string): Maker | null => MODELS.find(([r]) => r.test(says))?.[1] ?? null;
