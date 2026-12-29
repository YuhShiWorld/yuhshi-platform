/** A browser that can't run YuhShi says so (public/start.js), and alerts that nothing brings are told from a line that failed. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ar, directionOf, en } from '@yuhshi/i18n';
import { siteFolder } from '@yuhshi/registers';
import { themes } from '@yuhshi/tokens';
import { NoAlertService, noAlertService } from '../src/no-service';

const file = join(__dirname, '../public/start.js');
const code = readFileSync(file, 'utf8');
const page = readFileSync(join(__dirname, '../public/index.html'), 'utf8');
const words = JSON.parse(/var WORDS = (\{[\s\S]*?\n {2}\});/.exec(code)![1]!) as Record<string, Record<string, string>>;
const about = JSON.parse(/var ABOUT = (\{.*\});/.exec(code)![1]!) as Record<string, { dir: string; at: string }>;

describe('the page that says YuhShi can\'t open', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.body.innerHTML = '<div id="root"></div>';
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    window.onerror = null;
    delete (window as { operamini?: unknown }).operamini;
  });
  const start = () => window.eval(code);
  const said = () => document.querySelector('#start h1')?.textContent ?? null;

  it('has the words of the language packs', () => {
    for (const [l, pack] of [['en', en], ['ar', ar]] as const) {
      const all = pack as Record<string, string>;
      expect(about[l]).toEqual({ dir: directionOf(l), at: siteFolder(l) });
      expect(words[l]).toEqual(Object.fromEntries(Object.keys(all).filter((k) => k.startsWith('start.')).map((k) => [k.slice(6), all[k]])));
    }
  });
  it('is written so that very old browsers understand it', () => {
    // Without words and comments, nothing of the language since 2015 is left.
    const bare = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '0');
    expect(bare.match(/=>|`|\b(?:const|let|class|async|await|of)\b|\?\?|\?\.|\.\.\./g)).toBeNull();
    expect(code).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/);
  });
  it('stays silent while YuhShi opens, and after', () => {
    start();
    vi.advanceTimersByTime(5000);
    expect(said()).toBeNull();
    document.getElementById('root')!.innerHTML = '<p>YuhShi</p>';
    vi.advanceTimersByTime(60_000);
    expect(said()).toBeNull();
    expect(window.onerror).toBeNull();
  });
  it('says so when something in YuhShi itself failed, never for a failure from elsewhere', () => {
    start();
    window.onerror!('x', 'https://app.yuhshi.com/other.js');
    vi.advanceTimersByTime(2000);
    expect(said()).toBeNull();
    window.onerror!('Unexpected token', 'https://app.yuhshi.com/_expo/static/js/web/index.js');
    vi.advanceTimersByTime(1000);
    expect(said()).toBe(en['start.cant']);
  });
  it('calls a slow line slow, and goes when YuhShi opens after all', () => {
    start();
    vi.advanceTimersByTime(20_000);
    expect(said()).toBe(en['start.slow']);
    document.getElementById('root')!.innerHTML = '<p>YuhShi</p>';
    vi.advanceTimersByTime(1000);
    expect(document.getElementById('start')).toBeNull();
  });
  it('has Opera Mini\'s own way, in the person\'s language, and leads only to pages that exist', () => {
    (window as { operamini?: unknown }).operamini = { [Symbol.toStringTag]: 'OperaMini' };
    localStorage.setItem('yuh_lang', 'ar');
    start();
    vi.advanceTimersByTime(1000);
    const box = document.getElementById('start')!;
    expect(box.dir).toBe('rtl');
    expect(box.textContent).toContain(ar['start.mini']);
    const to = [...box.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(to).toEqual(['', '/basic-phones', '/support'].map((p) => `https://yuhshi.com${siteFolder('ar')}${p}`));
  });
  it('is on the page before YuhShi, in YuhShi\'s own colours', () => {
    expect(page).toContain('<script src="/start.js"></script>');
    const style = page.slice(page.indexOf('#start {'), page.indexOf('</style>'));
    const own = new Set([themes.light, themes.dark].flatMap((t) => [t.text.primary, t.background.canvas, t.background.card, t.brand.fill, t.brand.onFill, t.brand.text]).map((c) => c.toUpperCase()));
    expect((style.match(/#[0-9A-Fa-f]{6}/g) ?? []).filter((c) => !own.has(c.toUpperCase()))).toEqual([]);
  });
});

describe('nothing brings alerts here', () => {
  it('is told from a line that failed, a refusal, and anything else', () => {
    const fail = (name: string, message: string) => Object.assign(new Error(message), { name });
    expect(['Registration failed - push service not available', 'Registration failed - push service error'].map((m) => noAlertService(fail('AbortError', m)))).toEqual([true, true]);
    expect(noAlertService(new NoAlertService())).toBe(true);
    expect(noAlertService(fail('Error', 'Fetching the token failed: java.io.IOException: MISSING_INSTANCEID_SERVICE'))).toBe(true);
    for (const e of [fail('AbortError', 'Registration failed - could not connect to push server'), fail('NotAllowedError', 'Registration failed - permission denied'), fail('Error', 'Unable to get Firebase Messaging instance'), null]) expect(noAlertService(e)).toBe(false);
  });
});
