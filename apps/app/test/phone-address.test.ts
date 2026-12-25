/** Links that open the phone apps (Address Framework §9), and what the phone builds carry. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { navForPath, screenForPath } from '../src/nav';
import { phoneAddress, readLink } from '../src/phone-address';

const root = join(import.meta.dirname, '..');
const { expo } = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')) as { expo: Record<string, never> };

describe('a link that opens the phone app', () => {
  it('reads YuhShi’s own links and no others', () => {
    expect(readLink('https://app.yuhshi.com/settings/emails/?a=1#token=t')).toEqual({ path: '/settings/emails', search: '?a=1', hash: '#token=t' });
    expect(readLink('yuhshi://settings/emails')).toMatchObject({ path: '/settings/emails' });
    for (const bad of [null, 'https://yuhshi-login.example/settings', 'https://app.yuhshi.com.example/', 'javascript:alert(1)']) expect(readLink(bad), String(bad)).toBeNull();
  });
  it('gives the screen, one thing on it and a key that is read once', () => {
    let link: (l: string) => void = () => {};
    const at = phoneAddress('https://app.yuhshi.com/market?id=lst_1', (cb) => void (link = cb));
    const heard = vi.fn();
    at.onPop(heard);
    expect([at.path(), at.takeQuery('id'), at.takeQuery('id')]).toEqual(['/market', 'lst_1', null]);
    link('https://other.example/x');
    expect(heard).not.toHaveBeenCalled();
    link('https://app.yuhshi.com/recover#id=r1');
    expect([heard.mock.calls.length, at.path()]).toEqual([1, '/recover']);
    // The sign-in screen takes over and still finds the key.
    at.replace('/signin');
    expect([at.path(), at.takeHash(), at.takeHash()]).toEqual(['/signin', { id: 'r1' }, {}]);
  });
});
describe('what the phone builds carry', () => {
  it('has the official icons, opening screen and alert icon, and every file is there', () => {
    const files = JSON.stringify(expo).match(/\.\/(assets|src)\/[^"]+/g)!;
    expect(files.length).toBeGreaterThan(12);
    for (const f of files) expect(existsSync(join(root, f)), f).toBe(true);
    expect(files.filter((f) => /yuhshi-(ios|android|splash)/.test(f)).length).toBeGreaterThanOrEqual(8);
  });
  it('opens only addresses that are a screen, and leaves signing in for another company to the browser', () => {
    const sections = JSON.parse(execFileSync('node', ['-p', 'JSON.stringify(require("./plugins/app-links.js").sections)'], { cwd: root, encoding: 'utf8' })) as string[];
    expect(sections).not.toContain('continue');
    expect(sections.length).toBeGreaterThan(15);
    for (const s of ['home', 'settings', 'market', 'signin', 'chat']) expect(sections).toContain(s);
    expect(navForPath('/settings/emails')).toBeTruthy();
    expect(screenForPath('/settings/emails')?.id).toBeTruthy();
  });
});
