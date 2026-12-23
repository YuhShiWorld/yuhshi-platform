// YuhAssist: answers on the phone, opens a screen only when tapped, never guesses, sends nothing you ask.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openAssist, onAssist, takeQuestion } from '../src/assist';

const src = (...p: string[]) => readFileSync(join(__dirname, '..', 'src', ...p), 'utf8');
describe('YuhAssist in the app', () => {
  it('opens with a question from anywhere, asked once', () => {
    let opened = 0;
    const off = onAssist(() => (opened += 1));
    openAssist('  dark mode ');
    expect(opened).toBe(1);
    expect(takeQuestion()).toBe('dark mode');
    expect(takeQuestion()).toBeNull();
    off();
    openAssist();
    expect(opened).toBe(1);
  });
  it('never sends the question to a server or keeps it', () => {
    const s = src('screens', 'Assist.tsx');
    expect(s.match(/session\.\w+(\.\w+)?/g)?.every((x) => x === 'session.api.get')).toBe(true);
    // Only the language goes with the request for posts.
    expect(s).toContain('`${A.posts.path}?lang=${encodeURIComponent(w.lang)}`');
    expect(s).not.toMatch(/localStorage|saveDraft|session\.keep/);
  });
  it('puts a tip in the box and never sends it; one tap turns tips off', () => {
    const chat = src('screens', 'Chat.tsx');
    expect(chat).toMatch(/<ChatStarters userId=\{userId\} onUse=\{\(x\) => \{\s*setWords\(x\);/);
    expect(src('components', 'AssistTips.tsx')).toContain('tips.set(false)');
  });
});
