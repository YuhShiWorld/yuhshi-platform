/** Tickets by service and area: every place leads somewhere real, and YuhAssist's guess is only ever a real place (owner, 2026-12-25; registers/support.v1.json routing). */
import { describe, expect, it } from 'vitest';
import { words } from '@yuhshi/i18n';
import { assist } from '@yuhshi/registers/assist';
import feedback from '../../../registers/feedback.v1.json';
import { aboutGuess, aboutOf, areasOf, isAbout, itemKind, mayBackUp, routeOf, serviceFor, support as S, supportServices } from '@yuhshi/registers/support';

const say = (lang: string) => (k: string) => words(lang as 'en').t(k as never, { minutes: 15, times: 5, hours: 48 } as never);
const [en, ar] = [say('en'), say('ar')];
const all = supportServices.flatMap((s) => areasOf(s.id).map((a) => ({ service: s.id, area: a.id })));
const R = S.routing;

describe('the services and areas', () => {
  it('each has a real topic, team and backup, and its words in every language written by hand', () => {
    for (const a of all) {
      const r = routeOf(a);
      expect(S.topics, `${a.service}/${a.area}`).toContain(r.topic);
      expect([...S.assigning.teams, 'any'], `${a.service}/${a.area}`).toContain(r.team);
      if (r.backup) expect([mayBackUp(r.team), r.backup === 'safety', r.backup === r.team]).toEqual([true, false, false]);
      for (const w of [en, ar]) for (const k of [`support.serviceName.${a.service}`, `support.areaName.${a.area}`]) expect(w(k), k).not.toMatch(/support\./);
    }
    expect(new Set(supportServices.map((s) => s.id)).size).toBe(supportServices.length);
  });
  it('sends danger to safety, and never backs up what a lead must choose helpers for', () => {
    for (const a of all) expect(routeOf(a, true)).toMatchObject({ team: 'safety', backup: null });
    for (const t of ['safety', ...S.assigning.sensitive]) expect(mayBackUp(t)).toBe(false);
    expect(routeOf({ service: 'yuhmarket', area: 'file' }, false, { team: 'learning', backup: 'videos' })).toMatchObject({ team: 'learning', backup: 'videos' });
  });
  it('refuses what is not a place', () => {
    expect([isAbout('yuhmarket', 'hacked'), isAbout('nowhere', 'broken'), isAbout(null, 'broken')]).toEqual([false, false, false]);
    expect([aboutOf('yuhmarket/refund/more'), aboutOf('market'), aboutOf(3)]).toEqual([null, null, null]);
    expect(itemKind({ service: 'yuhmarket', area: 'refund' })).toBe('order');
    expect(itemKind({ service: 'yuhmarket', area: 'howTo' })).toBeNull();
  });
  it('every screen of YuhFeedback leads to a service where something can be broken', () => {
    for (const s of feedback.services) {
      const to = serviceFor(s.id);
      expect(to, s.id).not.toBeNull();
      expect(isAbout(to, 'broken')).toBe(true);
    }
  });
});

describe('YuhAssist’s guess', () => {
  it('maps only real answers to real places', () => {
    const facts = new Set(assist.facts.map((f) => f.id));
    for (const [fact, to] of Object.entries(R.assist.facts)) expect([facts.has(fact), aboutOf(to) !== null], fact).toEqual([true, true]);
    for (const [area, service] of Object.entries(R.assist.homes)) expect(isAbout(service, area), area).toBe(true);
  });
  it('finds the service they name and what it is about, in their own language or in English', () => {
    expect(aboutGuess('I want a refund for my YuhMarket order', en)).toEqual({ service: 'yuhmarket', area: 'refund' });
    expect(aboutGuess('Someone hacked my account', en)?.area).toBe('hacked');
    expect(aboutGuess('I want a refund for my YuhMarket order', ar, en)).toEqual({ service: 'yuhmarket', area: 'refund' });
    expect(aboutGuess('I want a refund', en, undefined, 'yuhpass')).toEqual({ service: 'yuhpass', area: 'refund' });
  });
  it('says nothing about danger, or when it has nothing to go by', () => {
    for (const w of ['Someone is threatening me and I am scared', '', 'zzz qqq']) expect(aboutGuess(w, en), w).toBeNull();
  });
});
