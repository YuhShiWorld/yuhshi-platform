/** Rules for the staff console, plus the small pieces of logic it relies on. */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { placeholders } from '@yuhshi/registers';
import { connectors, coverage } from '@yuhshi/registers/partners';
import { call, gateFor } from '../lib/api';
import { fromBase64Url, toBase64Url } from '../lib/webauthn';
import { NEXT_WORDS, ROLE_WORDS, envSummary } from '../lib/model';
import { ALL_COUNTRIES, FOUNDING, coveredBy } from '../lib/places';
import { videoIdFrom } from '../lib/spotlight';
import { interestWords, kinPostIdFrom, kinReplyIdFrom } from '../lib/kin';
import { kinInterests } from '@yuhshi/registers/kin';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === 'node_modules' || f === '.next' || f === 'fonts' ? [] : files(p);
    return /\.(tsx?|css)$/.test(f) ? [p] : [];
  });
}
const root = join(__dirname, '..');
const source = ['app', 'components', 'lib'].flatMap((d) => files(join(root, d))).map((p) => ({ p, text: readFileSync(p, 'utf8') }));
const tsx = source.filter((f) => f.p.endsWith('.tsx'));

describe('console source rules', () => {
  it('uses tokens only: no raw colours anywhere, no raw font sizes in CSS', () => {
    for (const { p, text } of source) expect(text, p).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    const css = source.find((f) => f.p.endsWith('globals.css'))!.text;
    expect(css).not.toMatch(/font-size:\s*\d/);
  });
  it('keeps nothing on the device beyond the existing sign-in cookie (L15)', () => {
    for (const { p, text } of source) expect(text, p).not.toMatch(/document\.cookie|localStorage|sessionStorage|indexedDB|set-cookie/i);
  });
  it('is never indexed (L13) and loads no outside scripts', () => {
    const layout = source.find((f) => f.p.endsWith(join('app', 'layout.tsx')))!.text;
    expect(layout).toMatch(/index: false/);
    expect(readFileSync(join(root, 'next.config.ts'), 'utf8')).toMatch(/noindex, nofollow/);
    for (const { p, text } of source) expect(text, p).not.toMatch(/<script[^>]+src=["']https?:/);
  });
  it('never puts a key on screen: secret fields are password fields and nothing echoes a pasted value back', () => {
    const env = source.find((f) => f.p.endsWith('EnvPanel.tsx'))!.text;
    expect(env).toMatch(/type=\{f\.secret \? 'password' : 'text'\}/);
    expect(env).toMatch(/autoComplete="off"/);
    expect(env).toMatch(/setKeys\(\{\}\)/);
  });
  it('uses only the agreed waiting words and no filler text', () => {
    for (const { p, text } of tsx) {
      for (const bad of placeholders.neverOnScreen) expect(text.toLowerCase(), p).not.toMatch(new RegExp(`\\b${bad.toLowerCase()}\\b`));
    }
    for (const w of ['Loading', 'Working', 'Try again']) expect(placeholders.waiting.words).toContain(w);
  });
  it('switches no button off without a word: a button only waits while it works, what is missing is said (rule "before-sending")', () => {
    const wrong = tsx.flatMap(({ p, text }) => [...text.matchAll(/<button\b[^<]*?\bdisabled=\{([^{}]*)\}/g)].map((m) => m[1]!).filter((x) => !/^(!!)?(props\.)?busy( [!=]== [\w.']+)?$|^Boolean\(busy\)$|^!chosen\.size$/.test(x) && !(p.endsWith('DayBox.tsx') && ['off', '!goes(-1)', '!goes(1)'].includes(x))/* the calendar's days and arrows with nothing to choose */).map((x) => `${p}: ${x}`));
    expect(wrong).toEqual([]);
    expect(source.find((f) => f.p.endsWith(join('app', 'layout.tsx')))!.text).toMatch(/<FormChecks \/>/);
  });
  it('uses logical properties so right-to-left works', () => {
    const css = source.find((f) => f.p.endsWith('globals.css'))!.text;
    expect(css).not.toMatch(/(margin|padding|border)-(left|right)\b|\b(left|right):/);
  });
  it('has words for every role and next step the API can send', () => {
    for (const c of connectors.connectors) for (const r of c.roles) expect(ROLE_WORDS[r], r).toBeTruthy();
    for (const n of ['request-keys', 'test', 'switch-on-test', 'go-live', 'live'] as const) expect(NEXT_WORDS[n]).toBeTruthy();
  });
});

describe('console logic', () => {
  it('answers in plain words when offline, unreachable or refused, and sends Yuhshi-Request on changes', async () => {
    const seen: Array<RequestInit | undefined> = [];
    const ok = async (_u: string, init?: RequestInit) => (seen.push(init), new Response(JSON.stringify({ ok: true, passed: true }), { status: 200 }));
    const res = await call<{ passed: boolean }>('POST', '/internal/v1/connections/stripe/test/test', {}, ok);
    expect(res).toMatchObject({ ok: true, passed: true });
    expect((seen[0]!.headers as Record<string, string>)['yuhshi-request']).toBe('1');
    const down = await call('GET', '/x', undefined, async () => {
      throw new Error('net');
    });
    expect(down).toMatchObject({ ok: false, code: 'unreachable' });
    const refused = await call('PUT', '/x', {}, async () => new Response(JSON.stringify({ ok: false, code: 'conflict', message: 'Run a passing test before switching countries on.' }), { status: 409 }));
    expect(refused).toMatchObject({ ok: false, status: 409, message: 'Run a passing test before switching countries on.' });
  });
  it('turns first-load failures into the right gate', () => {
    expect(gateFor(401, 'unauthenticated')).toBe('signed-out');
    expect(gateFor(403, 'forbidden')).toBe('needs-passkey');
    expect(gateFor(404, 'notFound')).toBe('not-staff');
    expect(gateFor(0, 'offline')).toBe('offline');
    expect(gateFor(500, 'internal')).toBe('error');
  });
  it('round-trips passkey data between JSON and the browser', () => {
    const bytes = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255]);
    expect(new Uint8Array(fromBase64Url(toBase64Url(bytes)))).toEqual(bytes);
    expect(toBase64Url(bytes)).not.toMatch(/[+/=]/);
  });
  it('sums up where an environment stands in words', () => {
    const c = { fields: [{ id: 'a', label: 'A', secret: true }, { id: 'b', label: 'B', secret: false }] };
    const e = { fieldsFilled: [], ready: false, countriesOn: [], lastTest: null, contract: null, waitingApprovals: [] };
    expect(envSummary(c, e).words).toBe('No keys yet');
    expect(envSummary(c, { ...e, fieldsFilled: ['a'] }).words).toBe('1 of 2 keys saved');
    expect(envSummary(c, { ...e, fieldsFilled: ['a', 'b'], ready: true }).words).toBe('Keys saved, not tested');
    expect(envSummary(c, { ...e, lastTest: { at: '', ok: false, message: '' } }).tone).toBe('attention');
    expect(envSummary(c, { ...e, countriesOn: ['NG'] }).words).toBe('On in 1 country');
    expect(envSummary(c, { ...e, waitingApprovals: [{ id: 'a', countries: ['US'], requestedBy: 'x', requestedAt: '' }] }).words).toBe('Waiting for a second approval');
  });
  it('offers only countries a partner serves, all 248 for country view, founding six first', () => {
    expect(ALL_COUNTRIES).toHaveLength(248);
    expect([...FOUNDING].sort()).toEqual(['BR', 'IN', 'NG', 'PH', 'US', 'ZA']);
    expect(coveredBy({ countries: ['NG', 'GH'] })).toEqual(['GH', 'NG']);
    const worldwide = coveredBy({ countries: 'global' });
    for (const x of Object.keys(coverage.excluded)) expect(worldwide).not.toContain(x);
  });
});

describe('safety review (W4.3)', () => {
  it('has a plain label for every outcome in the safety register, and rules only from the register', async () => {
    const { OUTCOME_LABEL } = await import('../lib/safety');
    const { safety } = await import('@yuhshi/registers');
    expect(Object.keys(OUTCOME_LABEL).sort()).toEqual(safety.outcomes.map((o) => o.id).sort());
    const src = (await import('node:fs')).readFileSync(new URL('../components/SafetyView.tsx', import.meta.url), 'utf8');
    expect(src).toContain('<RuleSelect');
    expect((await import('node:fs')).readFileSync(new URL('../components/RuleCounts.tsx', import.meta.url), 'utf8')).toMatch(/safety\.guidelines\.map/);
    expect(src).not.toMatch(/<textarea|type="text"/);
  });

  it('says where a report from content came from: its creator, or someone else taking part (owner, 2026-12-11)', async () => {
    const { aboutWords } = await import('../lib/safety');
    expect(aboutWords({ subjectKind: 'person' })).toBe('About a person');
    expect(aboutWords({ subjectKind: 'post', from: { kind: 'post', id: 'vid_1' } })).toBe('About a video and its creator');
    expect(aboutWords({ subjectKind: 'person', from: { kind: 'post', id: 'vid_1' } })).toBe('About a person taking part in a video');
    expect(aboutWords({ subjectKind: 'person', from: { kind: 'exchange', id: 'xch_1' } })).toBe('About a person taking part in a YuhShi');
  });
});

describe('brand (CLAUDE.md rule 12)', () => {
  it('shows the logo only from @yuhshi/brand: no favicon or image file used as a logo on screen', () => {
    const dir = new URL('../components/', import.meta.url);
    // The build sessions' own tabs (components/lanes) are held to it too.
    for (const f of (readdirSync(dir, { recursive: true }) as string[]).filter((x) => x.endsWith('.tsx'))) {
      const src = readFileSync(new URL(f, dir), 'utf8');
      expect(src, f).not.toMatch(/favicon|<img[^>]+yuhshi/i);
    }
  });
});

describe('YuhSpotlight in the console (MVP2)', () => {
  it('takes a video id on its own or inside a YuhShi link, and nothing else', () => {
    expect(videoIdFrom('vid_01JD3Z8K7Q2M4N5P6R7S8TSPT1')).toBe('vid_01JD3Z8K7Q2M4N5P6R7S8TSPT1');
    expect(videoIdFrom(' https://yuhshi.com/v/vid_01JD3Z8K7Q2M4N5P6R7S8TSPT1?x=1 ')).toBe('vid_01JD3Z8K7Q2M4N5P6R7S8TSPT1');
    expect(videoIdFrom('usr_01JD3Z8K7Q2M4N5P6R7S8TSPT1')).toBeNull();
    expect(videoIdFrom('')).toBeNull();
  });
});

describe('YuhKin in the console (MVP2)', () => {
  it('takes a post id on its own or inside a report, and names every interest', () => {
    expect(kinPostIdFrom('kpo_01JD3Z8K7Q2M4N5P6R7S8TSPT1')).toBe('kpo_01JD3Z8K7Q2M4N5P6R7S8TSPT1');
    expect(kinPostIdFrom('subject kpo_01JD3Z8K7Q2M4N5P6R7S8TSPT1 reported')).toBe('kpo_01JD3Z8K7Q2M4N5P6R7S8TSPT1');
    expect(kinPostIdFrom('vid_01JD3Z8K7Q2M4N5P6R7S8TSPT1')).toBeNull();
    expect(kinReplyIdFrom('subject krp_01JD3Z8K7Q2M4N5P6R7S8TSPT1 reported')).toBe('krp_01JD3Z8K7Q2M4N5P6R7S8TSPT1');
    expect(kinReplyIdFrom('kpo_01JD3Z8K7Q2M4N5P6R7S8TSPT1')).toBeNull();
    expect(Object.keys(interestWords).sort()).toEqual([...kinInterests].sort());
  });
});
