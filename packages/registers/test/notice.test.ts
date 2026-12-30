/** NOTICE (registers/notice.v1.json): every kind and every service has answered, and the controller's choices. */
import { describe, expect, it } from 'vitest';
import feedback from '../../../registers/feedback.v1.json';
import notifications from '../../../registers/notifications.v1.json';
import push from '../../../registers/push.v1.json';
import { fits, whyLite, lineIsSlow, lookAtLine, lookAtSpace, liteLater, slowLine, groupOf, hasGroup, hiddenOutside, holdKey, holds, levelOf, mayAlert, mayAskAgain, mayCalm, mayOfferInstall, mayRing, nextPopUp, notice, kindsOf, NOTICE_GROUPS, stepDown, TONE_SETS, toneFor, tones, toneSet, whileAway } from '../src/notice';
import { keepUp, newKeepUp } from '../src/keepup';
import { isQuiet, pushPrefs, roundUpAt, tryOut } from '../src/push';

const DAY = 86_400_000;

describe('the nine questions', () => {
  it('are answered for every kind of notice, once', () => {
    const kinds = notifications.kinds.map((k) => k.id);
    expect(kinds.filter((k) => !hasGroup(k))).toEqual([]);
    const listed = NOTICE_GROUPS.flatMap((g) => notice.groups[g].kinds);
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed.filter((k) => !kinds.includes(k))).toEqual([]);
    for (const g of NOTICE_GROUPS) {
      const a = notice.groups[g];
      // Who, how important, what a locked screen shows, what happens offline, when it is taken back.
      for (const x of [a.what, a.who, a.offline, a.gone]) expect(x.length, g).toBeGreaterThan(3);
      expect(Object.keys(notice.levels)).toContain(a.level);
      expect(['names', 'hidden']).toContain(a.lock);
    }
    // Buttons belong only to kinds that exist.
    expect(Object.keys(push.actions.of).filter((k) => !kinds.includes(k))).toEqual([]);
  });
  it('are answered by every service, and nothing needs a reason', () => {
    const answers = notice.services as Record<string, string[] | string>;
    expect(feedback.services.map((s) => s.id).filter((s) => !(s in answers))).toEqual([]);
    expect(Object.keys(answers).filter((s) => !feedback.services.some((x) => x.id === s))).toEqual([]);
    for (const [s, a] of Object.entries(answers)) {
      if (typeof a === 'string') expect(a, s).toMatch(/^Nothing.*: .{10,}/);
      else expect(a.every((g) => (NOTICE_GROUPS as string[]).includes(g)) && a.length > 0, s).toBe(true);
    }
  });
  it('starts anything new quiet and private', () => {
    expect(groupOf('something-new')).toBe('own');
    expect(levelOf('something-new')).toBe('calm');
  });
  it('costs nothing: no text message and no paid company is among the ways', () => {
    expect(notice.cost.ways.join(' ')).not.toMatch(/sms|text|twilio|infobip|onesignal/i);
  });
});

describe('what may alert', () => {
  const o = { mode: 'everything' as const, quiet: false, today: 0 };
  it('follows the ready choice', () => {
    expect(['missed-call', 'chat', 'keep-up-new'].map((k) => mayAlert(k, { ...o, mode: 'important' }))).toEqual([true, true, false]);
    expect(['missed-call', 'market-harmful', 'chat'].map((k) => mayAlert(k, { ...o, mode: 'calls' }))).toEqual([true, true, false]);
  });
  it('lets only the three safety kinds and the chosen people through quiet hours', () => {
    const quiet = { ...o, quiet: true };
    expect(notifications.kinds.map((k) => k.id).filter((k) => mayAlert(k, quiet)).sort()).toEqual(['account-recovered', 'market-harmful', 'new-sign-in']);
    expect(mayAlert('pub-live', { ...quiet, chosen: true })).toBe(true);
  });
  it('stops at the daily limit, except calls and safety', () => {
    expect(mayAlert('chat', { ...o, today: notice.dailyMost - 1 })).toBe(true);
    expect(mayAlert('chat', { ...o, today: notice.dailyMost })).toBe(false);
    expect(mayAlert('missed-call', { ...o, today: 500 })).toBe(true);
  });
  it('hides money, safety and YuhSupport outside YuhShi', () => {
    expect(['payout-sent', 'support', 'market-harmful', 'new-sign-in', 'ad-money'].every(hiddenOutside)).toBe(true);
    expect(hiddenOutside('chat')).toBe(false);
  });
  it('rings in quiet hours only for who may', () => {
    expect(mayRing({ quiet: false, calls: 'nobody', chosen: false })).toBe(true);
    expect(mayRing({ quiet: true, calls: 'nobody', chosen: true })).toBe(false);
    expect(mayRing({ quiet: true, calls: 'chosen', chosen: true })).toBe(true);
    expect(mayRing({ quiet: true, calls: 'chosen', chosen: false })).toBe(false);
    expect(mayRing({ quiet: true, calls: 'everyone', chosen: false })).toBe(true);
  });
  it('starts with the device’s own sound and keeps only words it knows', () => {
    expect(toneFor({}, 'calls')).toBe('device');
    expect(tones({ calls: 'own', live: 'bell', events: 'device', messages: '../evil', other: 'bell' })).toEqual({ calls: 'own', live: 'bell' });
    expect(tones('x')).toEqual({});
  });
});

describe('pop-ups', () => {
  const free = { busy: false, unasked: 0, showing: null };
  it('come one at a time, in the register’s order', () => {
    expect(nextPopUp(['install', 'invite', 'call'], free)).toBe('call');
    expect(nextPopUp(['install', 'invite'], free)).toBe('invite');
    expect(nextPopUp([], free)).toBeNull();
  });
  it('keep what is showing, except for a call', () => {
    expect(nextPopUp(['install', 'invite'], { ...free, unasked: 1, showing: 'install' })).toBe('install');
    expect(nextPopUp(['drop'], { ...free, busy: true, showing: 'drop' })).toBe('drop');
    expect(nextPopUp(['install', 'call'], { ...free, unasked: 1, showing: 'install' })).toBe('call');
  });
  it('never come over a payment, a call or filming, and one a visit at most', () => {
    expect(nextPopUp(['install', 'invite'], { ...free, busy: true })).toBeNull();
    expect(nextPopUp(['call'], { ...free, busy: true })).toBe('call');
    expect(nextPopUp(['install'], { ...free, unasked: 1 })).toBeNull();
    expect(nextPopUp(['permission'], { ...free, busy: true, unasked: 3 })).toBe('permission');
  });
  it('ask again after 14 days, then 60, then never', () => {
    expect(mayAskAgain(undefined, 0)).toBe(true);
    expect([13, 14].map((d) => mayAskAgain({ at: 0, times: 1 }, d * DAY))).toEqual([false, true]);
    expect([59, 60].map((d) => mayAskAgain({ at: 0, times: 2 }, d * DAY))).toEqual([false, true]);
    expect(mayAskAgain({ at: 0, times: 3 }, 9999 * DAY)).toBe(false);
  });
});

describe('install', () => {
  it('suggests YuhShi Lite on a weak device, and YuhShi when the device doesn’t tell', () => {
    expect(fits({})).toBe('full');
    expect(fits({ memoryGb: 8, slowLine: false, freeMb: 20_000 })).toBe('full');
    expect([{ memoryGb: 2 }, { freeMb: 200 }, { slowLine: true }, { saveData: true }].map(whyLite)).toEqual(['memory', 'space', 'line', 'saver']);
    expect(whyLite({ saveData: true, slowLine: true, freeMb: 200, memoryGb: 1 })).toBe('memory');
  });
  it('calls a line slow only after three different days, and only days that were slow more often than not', () => {
    expect([{}, { network: '4g', downlinkMbps: 10 }, { network: '2g' }, { network: '4g', downlinkMbps: 0.3 }].map(lineIsSlow)).toEqual([null, false, true, true]);
    let d = lookAtLine([], '2026-12-01', true);
    for (let i = 0; i < 9; i += 1) d = lookAtLine(d, '2026-12-01', true);
    d = lookAtLine(d, '2026-12-02', true);
    expect(slowLine(d, '2026-12-02')).toBe(false);
    const mixed = lookAtLine(lookAtLine(d, '2026-12-03', true), '2026-12-03', false);
    expect(slowLine(mixed, '2026-12-03')).toBe(false);
    d = lookAtLine(d, '2026-12-05', true);
    expect(slowLine(d, '2026-12-05')).toBe(true);
    // Two weeks later it is forgotten.
    expect(slowLine(d, '2026-12-16')).toBe(false);
    expect(lookAtLine(d, '2026-12-19', false)).toHaveLength(1);
  });
  it('is offered from the second useful visit, never to a teen or where it is installed', () => {
    const o = { usefulVisits: 2, installed: false, able: true, teen: false, now: 0 };
    expect(mayOfferInstall(o)).toBe(true);
    for (const no of [{ usefulVisits: 1 }, { installed: true }, { able: false }, { teen: true }, { said: { at: 0, times: 1 } }]) expect(mayOfferInstall({ ...o, ...no }), JSON.stringify(no)).toBe(false);
  });
});

describe('coming dates and While you were away', () => {
  const c = { kind: 'event-reminder', subject: 'evt_1', at: '2026-12-25T18:00:00.000Z' };
  const ms = Date.parse(c.at);
  it('a device holds a date by kind, thing and moment, a little late included', () => {
    const keeps = [holdKey(c)];
    expect(holds(keeps, { ...c, at: ms })).toBe(true);
    expect(holds(keeps, { ...c, at: ms + 5 * 60_000 })).toBe(true);
    // The hour before and the ten minutes before are two reminders; a moved event is another.
    expect(holds(keeps, { ...c, at: ms - 50 * 60_000 })).toBe(false);
    expect(holds(keeps, { ...c, subject: 'evt_2', at: ms })).toBe(false);
    expect(holds(null, { ...c, at: ms })).toBe(false);
  });
  const H = 3_600_000;
  const n = (kind: string, ago: number, name: string | null = 'Kofi', unread = true) => ({ id: `${kind}${ago}`, kind, at: new Date(ms - ago * H).toISOString(), unread, name });
  it('three lines at most, what matters first, names and never a number', () => {
    const lines = whileAway([n('stamp', 1, null), n('chat', 2), n('chat', 3, 'Ama'), n('new-sign-in', 4, null), n('keep-up-new', 5), n('order-moved', 6, null)], ms - 20 * H, ms);
    expect(lines).toHaveLength(notice.away.lines);
    expect(lines[0]).toMatchObject({ group: 'safety', names: [] });
    expect(lines.find((l) => l.group === 'messages')).toMatchObject({ names: ['Kofi'], more: true });
    expect(JSON.stringify(lines.map((l) => [l.group, l.names]))).not.toMatch(/\d/);
  });
  it('says nothing after a short time, for a little news, or for what was read', () => {
    const four = [n('chat', 1), n('chat', 2), n('stamp', 3), n('reply', 4)];
    expect(whileAway(four, ms - 5 * H, ms)).toEqual([]);
    expect(whileAway(four, undefined, ms)).toEqual([]);
    expect(whileAway(four.slice(1), ms - 20 * H, ms)).toEqual([]);
    expect(whileAway(four.map((x) => ({ ...x, unread: false })), ms - 20 * H, ms)).toEqual([]);
    expect(whileAway(four, ms - 20 * H, ms)).not.toEqual([]);
  });
});

describe('quiet hours by day, and class or work', () => {
  const p = (x: object) => pushPrefs({ quiet: { from: 22, to: 7 }, ...x });
  const at = (weekday: string, hour: number) => ({ weekday, hour });
  it('a night belongs to the day it begins', () => {
    const q = p({ quietDays: { friday: { from: 23, to: 10 }, saturday: null } });
    expect(isQuiet(q, at('friday', 22))).toBe(false);
    expect(isQuiet(q, at('saturday', 9))).toBe(true);
    expect(isQuiet(q, at('saturday', 23))).toBe(false);
    expect(isQuiet(q, at('sunday', 3))).toBe(false);
    expect(isQuiet(q, at('monday', 6))).toBe(true);
    expect(isQuiet(q, at('monday', 7))).toBe(false);
  });
  it('class or work counts on its days, also without quiet hours at night', () => {
    const b = { busy: { days: ['monday', 'sunday'], from: 8, to: 16 } };
    for (const q of [p(b), p({ ...b, quiet: null })]) expect([at('monday', 8), at('monday', 16), at('tuesday', 9), at('sunday', 15)].map((x) => isQuiet(q, x))).toEqual([true, false, false, true]);
    // A night shift runs into the next day.
    const night = pushPrefs({ quiet: null, busy: { days: ['sunday'], from: 20, to: 4 } });
    expect([at('sunday', 21), at('monday', 3), at('monday', 21)].map((x) => isQuiet(night, x))).toEqual([true, true, false]);
  });
  it('keeps only what makes sense, and what it had', () => {
    const was = p({ quietDays: { monday: null }, busy: { days: ['friday', 'monday', 'someday'], from: 8, to: 12 }, calm: ['stamp', 'chat', 'new-sign-in', 'order-moved', 'nonsense', 'stamp'] });
    expect(was.busy!.days).toEqual(['monday', 'friday']);
    expect(was.calm).toEqual(['stamp', 'chat']);
    expect(pushPrefs({ quietDays: { monday: { from: 5, to: 5 }, x: null }, busy: { days: [], from: 1, to: 2 } }, was)).toMatchObject({ quietDays: {}, busy: was.busy });
    expect(pushPrefs({ names: false }, was)).toEqual({ ...was, names: false });
  });
  it('moves a round-up to the first hour that is not quiet', () => {
    expect(roundUpAt(p({}), 'monday')).toBe(18);
    expect(roundUpAt(p({ busy: { days: ['monday'], from: 17, to: 20 } }), 'monday')).toBe(20);
    expect(roundUpAt(p({ busy: { days: ['monday'], from: 17, to: 20 } }), 'tuesday')).toBe(18);
    expect(roundUpAt(p({ roundUpHour: 23 }), 'monday')).toBe(7);
  });
});

describe('Fewer like this', () => {
  it('goes one step at a time and leaves every other kind as it was', () => {
    let s = newKeepUp('person');
    const kind = Object.keys(s.kinds).find((k) => s.kinds[k] === 'now')!;
    for (const to of ['daily', 'weekly', 'off']) {
      const r = stepDown(s, kind, keepUp.liveKinds)!;
      expect(r.to).toBe(to);
      expect({ ...r.setting.kinds, [kind]: 'x' }).toEqual({ ...s.kinds, [kind]: 'x' });
      s = r.setting;
    }
    expect(stepDown(s, kind, keepUp.liveKinds)).toBeNull();
  });
  it('turns a ready choice into the same thing kind by kind', () => {
    const live = stepDown({ ...newKeepUp('person'), level: 'live-only' }, 'live', keepUp.liveKinds)!.setting;
    expect(live.kinds.live).toBe('daily');
    expect(Object.entries(live.kinds).filter(([k]) => !(keepUp.liveKinds as string[]).includes(k)).every(([, t]) => t === 'off')).toBe(true);
    const all = stepDown({ ...newKeepUp('person'), level: 'everything' }, 'live', keepUp.liveKinds)!.setting;
    expect(Object.values(all.kinds).filter((t) => t !== 'now')).toEqual(['daily']);
  });
  it('is never offered for calls, money, safety, YuhSupport or a change to something planned', () => {
    for (const k of ['missed-call', 'order-moved', 'new-sign-in', 'support', 'event-changed', 'drop-ask', 'unknown']) expect(mayCalm(k), k).toBe(false);
    for (const k of ['stamp', 'reply', 'keep-up-round-up']) expect(mayCalm(k), k).toBe(true);
  });
});

describe('try it before you switch it on', () => {
  const at = (h: number, m = 0) => `2026-12-22T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;
  const n = (id: string, kind: string, when: string, more = {}) => ({ id, kind, at: when, ...more });
  const ends = (items: Parameters<typeof tryOut>[0], p = {}, zone: string | null = 'UTC') => Object.fromEntries(tryOut(items, pushPrefs(p), zone));
  it('follows the rules of real alerts, on the person’s own clock', () => {
    const quiet = { quiet: { from: 22, to: 7 } };
    expect(ends([n('a', 'chat', at(23)), n('b', 'chat', at(12)), n('c', 'new-sign-in', at(23)), n('d', 'pub-live', at(23), { chosen: true }), n('e', 'pub-live', at(23, 30))], quiet)).toEqual({ a: 'quiet', b: 'comes', c: 'comes', d: 'comes', e: 'quiet' });
    expect(ends([n('a', 'chat', at(23))], quiet, 'America/New_York')).toEqual({ a: 'comes' });
    expect(ends([n('a', 'stamp', at(12)), n('b', 'chat', at(12)), n('c', 'missed-call', at(13))], { mode: 'calls' })).toEqual({ a: 'mode', b: 'mode', c: 'comes' });
    expect(ends([n('a', 'stamp', at(12))], { calm: ['stamp'] })).toEqual({ a: 'fewer' });
  });
  it('very much at once, and more than a day takes, waits; calls and safety never do', () => {
    const burst = ends([...Array.from({ length: 12 }, (_, i) => n(`a${i}`, 'chat', at(12, 0).replace(':00.000', `:${String(i).padStart(2, '0')}.000`))), n('call', 'missed-call', at(12, 1)), n('later', 'chat', at(13))]);
    expect([burst.a0, burst.a6, burst.a7, burst.a11, burst.call, burst.later]).toEqual(['comes', 'comes', 'much', 'much', 'comes', 'comes']);
    const day = tryOut(Array.from({ length: 23 }, (_, i) => n(`d${i}`, 'chat', at(i))), pushPrefs({}), 'UTC');
    expect([...day.values()].filter((x) => x === 'comes')).toHaveLength(notice.dailyMost);
    expect(day.get('d22')).toBe('much');
  });
});

describe('a sound for one kind, and ready sets', () => {
  it('follows its group until it has its own, also when that is the device’s own sound', () => {
    const t = tones({ messages: 'bell', 'kind:mention': 'device', 'kind:chat': 'tine', 'kind:evil': 'bell', 'kind:order-moved': '../x', 'kind:support': 'drum' });
    expect(t).toEqual({ messages: 'bell', 'kind:mention': 'device', 'kind:chat': 'tine', 'kind:support': 'drum' });
    expect([toneFor(t, 'messages', 'chat'), toneFor(t, 'messages', 'mention'), toneFor(t, 'messages', 'reply'), toneFor(t, 'messages')]).toEqual(['tine', 'device', 'bell', 'bell']);
    // A kind and a group may share a name: they never answer for each other.
    expect([toneFor(t, 'support'), toneFor(t, 'support', 'support')]).toEqual(['device', 'drum']);
  });
  it('no set makes calls or safety quiet, and each is something else', () => {
    for (const s of TONE_SETS) {
      expect(tones(toneSet(s))).toEqual(toneSet(s));
      for (const g of ['calls', 'safety'] as const) expect(['silent', 'vibrate']).not.toContain(toneFor(toneSet(s), g));
    }
    expect(new Set(TONE_SETS.map((s) => JSON.stringify(toneSet(s)))).size).toBe(TONE_SETS.length);
    // Hard of hearing: every group is heard, and never with the drum, which small speakers can hardly play.
    for (const g of NOTICE_GROUPS) expect(['drum', 'silent', 'vibrate', 'device']).not.toContain(toneFor(toneSet('hearing'), g));
    expect(kindsOf('messages')).toContain('chat');
  });
});

describe('YuhShi Lite, or YuhShi again, later (point 66)', () => {
  const day = '2026-12-30';
  const now = Date.parse(`${day}T10:00:00Z`);
  const good = { memoryGb: 8, freeMb: 9000, slowLine: false, saveData: false };
  const at = (o: Partial<Parameters<typeof liteLater>[0]>) => liteLater({ lite: false, trying: false, facts: good, tight: [], line: [], day, now, ...o });
  it('asks for Lite only after days, never for one bad moment', () => {
    const one = lookAtSpace([], '2026-12-29', 200);
    expect(at({ facts: { ...good, freeMb: 200 }, tight: one })).toBeNull();
    const two = lookAtSpace(one, day, 200);
    expect(at({ facts: { ...good, freeMb: 200 }, tight: two })).toEqual({ to: 'lite', why: 'space' });
    expect(lookAtSpace(two, day, 5000)).toEqual([]);
    expect(lookAtSpace(two, day, undefined)).toEqual(two);
    expect(lookAtSpace(['2026-12-01'], day, 200)).toEqual([day]);
    expect(at({ facts: { ...good, slowLine: true } })).toEqual({ to: 'lite', why: 'line' });
    expect(at({})).toBeNull();
    expect(at({ trying: true, facts: { ...good, slowLine: true } })).toBeNull();
  });
  it('moves up only where the reason is clearly gone, never against someone’s own choice', () => {
    const days = (n: number, slow = 0) => Array.from({ length: n }, (_, i) => ({ day: `2026-12-${30 - i}`, looks: 3, slow }));
    expect(at({ lite: true, because: 'space' })).toEqual({ to: 'full', why: 'space' });
    expect(at({ lite: true, because: 'space', facts: { ...good, freeMb: 900 } })).toBeNull();
    expect(at({ lite: true, because: 'memory' })).toEqual({ to: 'full', why: 'memory' });
    expect(at({ lite: true, because: 'memory', facts: { freeMb: 9000 } })).toBeNull();
    expect(at({ lite: true, because: 'line', line: days(5) })).toEqual({ to: 'full', why: 'line' });
    expect(at({ lite: true, because: 'line', line: days(4) })).toBeNull();
    expect(at({ lite: true, because: 'line', line: days(6, 1) })).toBeNull();
    expect(at({ lite: true, because: 'space', facts: { ...good, saveData: true } })).toBeNull();
    expect(at({ lite: true })).toBeNull();
  });
  it('takes a no: 14 days, then 60, then never', () => {
    const slow = { ...good, slowLine: true };
    const said = (days: number, times: number) => ({ lite: { at: now - days * 86_400_000, times } });
    expect([said(13, 1), said(14, 1), said(59, 2), said(60, 2), said(900, 3)].map((s) => at({ facts: slow, said: s }) !== null)).toEqual([false, true, false, true, false]);
    expect(at({ lite: true, because: 'space', said: said(1, 1) })).not.toBeNull();
  });
});
