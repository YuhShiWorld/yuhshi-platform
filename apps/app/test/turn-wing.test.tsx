/** Wings on the screen (registers/turn-wings.v1.json): chosen in a language you speak, shown at once, with their meaning for the other person. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Wing } from '@yuhshi/registers/turn-wings';

const queue = vi.fn();
const waiting: Array<Record<string, unknown>> = [];
vi.mock('../src/context', async () => {
  const { words } = await import('@yuhshi/i18n');
  const w = words('en');
  const snap = { me: { username: 'ama', languages: ['pt', 'sw'] }, outbox: { items: waiting } };
  const session = { queue };
  return { useApp: () => ({ w, snap, session }) };
});
const { TurnWing } = await import('../src/components/TurnWing');
const X = { id: 'xch_1', status: 'active', partner: { username: 'ana' } };
const show = (by: 'me' | 'them', wing: Wing | null, status = 'active') => render(<TurnWing x={{ ...X, status }} by={by} step="share" wing={wing} who="Ana" />);
const plain = () => document.body.textContent!.replace(/[\u2066-\u2069]/g, '');

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});
beforeEach(() => {
  waiting.length = 0;
  queue.mockReset();
  queue.mockResolvedValue(true);
});

describe('wings in a YuhShi', () => {
  it('offers your languages, each form on its own, and shows the choice at once', async () => {
    show('them', null);
    fireEvent.click(screen.getByTestId('wing-open-xch_1-share'));
    expect(screen.getByTestId('wing-language-pt')).toBeTruthy();
    expect(screen.getByTestId('wing-language-sw')).toBeTruthy();
    expect(plain()).toContain('Obrigado!');
    await act(async () => void fireEvent.click(screen.getByTestId('wing-thanks-1')));
    expect(queue).toHaveBeenCalledWith('turn.reacted', 'xch_1', { step: 'share', kind: 'thanks', lang: 'pt', form: 1 }, 'essential');
    expect(plain()).toContain('Obrigada!');
    expect(plain()).not.toContain('Obrigado!');
  });
  it('takes it back, and says so when it could not be kept', async () => {
    show('them', { kind: 'more', lang: 'sw', form: 0 });
    fireEvent.click(screen.getByTestId('wing-given-xch_1-share'));
    queue.mockResolvedValue(false);
    await act(async () => void fireEvent.click(screen.getByTestId('wing-back-xch_1-share')));
    expect(queue).toHaveBeenCalledWith('turn.reacted', 'xch_1', { step: 'share', kind: null }, 'essential');
    expect(plain()).toContain('Niambie zaidi!');
    expect(plain()).toContain('wasn’t kept');
  });
  it('shows one that waits to be sent, and what was there before when it was refused', () => {
    waiting.push({ type: 'turn.reacted', subject: 'xch_1', state: 'waiting', payload: { step: 'share', kind: 'beautiful', lang: 'pt', form: 0 } });
    const { unmount } = show('them', { kind: 'more', lang: 'sw', form: 0 });
    expect(plain()).toBe('Que lindo!');
    unmount();
    waiting[0]!.state = 'needs-attention';
    show('them', { kind: 'more', lang: 'sw', form: 0 });
    expect(plain()).toContain('Niambie zaidi!');
    expect(plain()).toContain('wasn’t kept');
  });
  it('shows theirs with its meaning and language, and offers nothing once the YuhShi has ended', () => {
    const { unmount } = show('me', { kind: 'thanks', lang: 'sw', form: 0 });
    expect(plain()).toContain('Asante!');
    expect(plain()).toContain('Thank you · Swahili');
    unmount();
    show('me', null);
    show('them', null, 'ended');
    expect(plain()).toBe('');
  });
});
