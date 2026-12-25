/**
 * Showing your screen in a call (registers/calls.v1.json screenShare): only where it is allowed, only through the one
 * permissions door, said to the others and forgotten when it stops, and never in a recording.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ar, en } from '@yuhshi/i18n';
import { calls } from '@yuhshi/registers/calls';
import { pagePolicy, permission } from '@yuhshi/registers/permissions';
import { readScreenMessage, screenAllowed, screenMessage, sharingNow } from '../src/calls/screen-share';

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('where a screen can be shown', () => {
  it('in a YuhGo, a G-YuhGo and on stage in event and YuhSpace rooms, never in a YuhHop or a YuhPub', () => {
    expect(screenAllowed('yuhgo')).toBe(true);
    expect(screenAllowed('gyuhgo')).toBe(true);
    expect(screenAllowed('event', true)).toBe(true);
    expect(screenAllowed('space', true)).toBe(true);
    expect(screenAllowed('event', false)).toBe(false);
    expect(screenAllowed('yuhhop')).toBe(false);
    expect(screenAllowed('yuhpub')).toBe(false);
    expect(calls.screenShare.never).toEqual(expect.arrayContaining(['yuhhop', 'yuhpub', 'recordings']));
    expect(src('src/calls/PubStage.tsx')).not.toMatch(/useScreenShare/);
    expect(src('src/screens/Now.tsx')).toMatch(/allowed: go && screenAllowed\('yuhgo'\)/);
  });

  it('is on the permissions list and the app page allows it', () => {
    expect(permission('screen').web).toEqual(['display-capture']);
    expect(pagePolicy('app')).toContain('display-capture=(self)');
    expect(pagePolicy('site')).toContain('display-capture=()');
  });
});

describe('what the others are told', () => {
  it('one small message each way, nothing else read from it', () => {
    expect(readScreenMessage(screenMessage(true))).toBe(true);
    expect(readScreenMessage(screenMessage(false))).toBe(false);
    expect(readScreenMessage('{"text":"hello"}')).toBeNull();
    expect(readScreenMessage('not json')).toBeNull();
  });

  it('forgets a screen when its message stops coming', () => {
    const now = 100_000;
    const heard = new Map([
      ['a', { on: true, at: now - 1000 }],
      ['b', { on: true, at: now - calls.screenShare.forgetMs - 1 }],
      ['c', { on: false, at: now }],
    ]);
    expect([...sharingNow(heard, now)]).toEqual(['a']);
    expect(calls.screenShare.repeatMs).toBeLessThan(calls.screenShare.forgetMs / 2);
  });
});

describe('the screen and the call', () => {
  it('takes the camera’s place in what is sent, keeps the sound, and never the computer’s sound', () => {
    const hook = src('src/calls/screen-share.ts');
    expect(hook).toMatch(/new MediaStream\(\[\.\.\.\(o\.local\?\.getAudioTracks\(\) \?\? \[\]\), track\]\)/);
    expect(src('src/media-door.ts')).toMatch(/getDisplayMedia\(\{ video: \{ frameRate: \{ ideal: 15, max: 30 \} \}, audio: false \}\)/);
    expect(src('src/permissions.ts')).toMatch(/s\.getAudioTracks\(\)\.forEach\(\(a\) => a\.stop\(\)\)/);
    // Quick hide shuts it at once, like the camera.
    expect(hook).toMatch(/const allowed = o\.allowed && !hidden/);
  });

  it('is never in a YuhDrop or a replay: recordings keep the camera', () => {
    for (const f of ['src/screens/Now.tsx', 'src/calls/GroupStage.tsx']) {
      expect(src(f)).toMatch(/useDropRecording\(\{[^}]*stream: lens\.forRecording/);
      expect(src(f)).toMatch(/sendMedia\(pc\.current, outgoing\)|sender\.current\?\.\(outgoing\)/);
    }
    expect(src('src/calls/EventStage.tsx')).toMatch(/sender\.current\?\.\(outgoing\)/);
  });

  it('says why first, then shows whose screen it is to everyone', () => {
    for (const k of ['call.screen.show', 'call.screen.title', 'call.screen.why', 'call.screen.kept', 'call.screen.choose', 'call.screen.yours', 'call.screen.theirs', 'call.screen.stop'] as const) {
      expect((en as Record<string, string>)[k]).toBeTruthy();
      expect((ar as Record<string, string>)[k]).toBeTruthy();
    }
    expect((en as Record<string, string>)['call.screen.why']).toMatch(/notifications/);
  });
});
