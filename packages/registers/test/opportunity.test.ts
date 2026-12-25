import { describe, expect, it } from 'vitest';
import navigation from '../../../registers/navigation.v1.json';
import switches from '../../../registers/switches.v1.json';
import { arrange, chanceSources, fitOf, labelOf, opportunity, type Chance } from '../src/opportunity';

const c = (source: Chance['source'], id: string, more: Partial<Chance> = {}): Chance => ({ id, source, title: id, lang: 'en', by: null, work: null, subject: null, languages: [], ...more });
const me = { work: ['voice'], subjects: ['cooking'], offers: ['design'], languages: ['en', 'ig'] };
const ids = (x: Chance[]) => x.map((y) => y.id);

describe('YuhOpportunity (Master Blueprint 31)', () => {
  it('has a label for every source, and only services that have a switch', () => {
    expect(chanceSources.every((s) => labelOf(s) in opportunity.labels)).toBe(true);
    const known = switches.features.map((f) => f.id);
    for (const s of Object.values(opportunity.sources)) if (s.feature) expect(known).toContain(s.feature);
    expect(navigation.screens.some((s) => s.id === 'opportunity.home')).toBe(true);
  });
  it('says the best reason: chosen work, then a service they offer, a subject, a language, or none', () => {
    expect(fitOf(c('projects', 'a', { work: 'voice', languages: ['ig'] }), me)).toEqual({ why: 'work', points: 5 });
    expect(fitOf(c('projects', 'a', { work: 'design' }), me).why).toBe('service');
    expect(fitOf(c('courses', 'a', { subject: 'cooking' }), me).why).toBe('subject');
    expect(fitOf(c('surveys', 'a', { languages: ['en'] }), me).why).toBe('language');
    expect(fitOf(c('events', 'a', { languages: ['pl'] }), me)).toEqual({ why: null, points: 0 });
  });
  it('lets the kinds take turns, the best of each first, and leaves out what someone said no to', () => {
    const all = [c('projects', 'p1'), c('projects', 'p2', { work: 'voice' }), c('projects', 'p3'), c('courses', 'k1', { subject: 'cooking' }), c('missions', 'm1'), c('missions', 'm2')];
    expect(ids(arrange(all, me, { fits: true, label: null, hidden: ['p3'] }))).toEqual(['p2', 'k1', 'm1', 'p1', 'm2']);
    expect(ids(arrange(all, me, { fits: true, label: 'paid', hidden: [] }))).toEqual(['p2', 'p1', 'p3']);
  });
  it('uses nothing about the person when they ask for newest first', () => {
    const all = [c('projects', 'p1'), c('projects', 'p2', { work: 'voice', languages: ['ig'] }), c('events', 'e1')];
    const got = arrange(all, me, { fits: false, label: null, hidden: [] });
    expect(ids(got)).toEqual(['p1', 'e1', 'p2']);
    expect(got.every((x) => x.why === null)).toBe(true);
  });
});
