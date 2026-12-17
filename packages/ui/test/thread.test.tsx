/**
 * Threads person to person (owner, 2026-12-17: option C with B's spark, "the spark maintains the color of the line
 * that carries"): the elbow takes the replier's colour, a new reply's spark is that same colour, it flashes once and
 * goes, and with reduced motion it shows still for the prompt time. A removed comment keeps a picture for its line.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Text as RNText } from 'react-native';
import { parts, promptMs } from '@yuhshi/tokens';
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
    expect(spark.querySelector('path')?.getAttribute('fill')).toBe('#378ADD');
    expect(container.innerHTML).toContain('rgb(55, 138, 221)');
  });

  it('has no spark for a reply that was already there', () => {
    reply({ spark: false });
    expect(screen.queryByTestId('thread-join-spark')).toBeNull();
  });

  it('flashes once and goes; with reduced motion it stays still for the prompt time', () => {
    vi.useFakeTimers();
    vi.spyOn(motion, 'useReducedMotion').mockReturnValue(true);
    reply({ spark: true });
    expect(screen.getByTestId('thread-join-spark')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(promptMs + 10));
    expect(screen.queryByTestId('thread-join-spark')).toBeNull();
    expect(parts.thread.sparkMs).toBeLessThanOrEqual(promptMs);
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
