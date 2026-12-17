/**
 * Threads person to person (owner, 2026-12-17: option C with B's spark, "the spark maintains the color of the line
 * that carries"; "flashes for some seconds ... and then stays"): the elbow takes the replier's colour and so does its
 * spark; every reply's spark rests at its elbow, a new reply's twinkles for about two seconds first, and with reduced
 * motion it simply rests. A removed comment keeps a picture for its line.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Text as RNText } from 'react-native';
import { parts } from '@yuhshi/tokens';
import { RemovedAvatar, ThemeProvider, ThreadItem, threadHue } from '../src';
import * as motion from '../src/motion';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const reply = (props: { spark?: boolean; elbow?: string }) =>
  render(
    <ThemeProvider preference="light">
      <ThreadItem reply elbow={props.elbow ?? '#1D9E75'} spark={props.spark} avatar={<RNText>a</RNText>} meta={<RNText>@kofi.b</RNText>} testID="r" />
    </ThemeProvider>,
  );

describe('threads, person to person', () => {
  it('draws a new reply’s spark in the colour of the elbow that carries it', () => {
    vi.useFakeTimers();
    const { container } = reply({ spark: true, elbow: '#378ADD' });
    const spark = screen.getByTestId('thread-join-spark');
    expect([...spark.querySelectorAll('path')].at(-1)?.getAttribute('fill')).toBe('#378ADD');
    expect(container.innerHTML).toContain('rgb(55, 138, 221)');
  });

  it('rests at the elbow of a reply that was already there', () => {
    reply({ spark: false });
    expect(screen.getByTestId('thread-join-spark').getAttribute('data-spark')).toBe('resting');
  });

  it('twinkles for about two seconds when a reply arrives, then stays; with reduced motion it simply rests', () => {
    vi.useFakeTimers();
    reply({ spark: true });
    expect(screen.getByTestId('thread-join-spark').getAttribute('data-spark')).toBe('twinkling');
    act(() => void vi.advanceTimersByTime(parts.thread.sparkMs + 10));
    expect(screen.getByTestId('thread-join-spark').getAttribute('data-spark')).toBe('resting');
    expect(parts.thread.sparkMs).toBeGreaterThanOrEqual(1500);
    expect(parts.thread.sparkMs).toBeLessThanOrEqual(2500);
    cleanup();
    vi.spyOn(motion, 'useReducedMotion').mockReturnValue(true);
    reply({ spark: true });
    expect(screen.getByTestId('thread-join-spark').getAttribute('data-spark')).toBe('resting');
  });

  it('gives each person one colour, and a removed comment a picture to hang its line from', () => {
    expect(threadHue('usr_A')).toBe(threadHue('usr_A'));
    render(
      <ThemeProvider preference="light">
        <RemovedAvatar />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('thread-removed-avatar')).toBeTruthy();
  });
});
