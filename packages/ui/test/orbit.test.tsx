/**
 * The YuhShi Orbit save ring (owner, 2026-12-10, LOCKED): the arc and spark follow the progress (anticlockwise in
 * right-to-left), no words are drawn, the tick shows when saved, and reduced motion and Lite drop the extras.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Text as RNText } from 'react-native';
import { orbitGeometry, OrbitProgress, ThemeProvider } from '../src';
import * as motion from '../src/motion';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const C = 2 * Math.PI * 23;
const words = { progress: (n: number) => `Saving ${n}%`, saved: 'Saved' };
const show = (props: Partial<Parameters<typeof OrbitProgress>[0]>) =>
  render(
    <ThemeProvider preference="dark">
      <OrbitProgress phase="saving" progress={0.32} words={words} {...props}>
        <RNText>icon</RNText>
      </OrbitProgress>
    </ThemeProvider>,
  );

describe('the Orbit ring geometry', () => {
  it('starts at the top, grows clockwise, and anticlockwise in right-to-left', () => {
    const zero = orbitGeometry(0);
    expect(zero.dashOffset).toBeCloseTo(C);
    expect(zero.spark.x).toBeCloseTo(26);
    expect(zero.spark.y).toBeCloseTo(3);
    const part = orbitGeometry(0.32);
    expect(part.dashOffset).toBeCloseTo(C * 0.68);
    expect(part.spark.x).toBeGreaterThan(26);
    expect(orbitGeometry(0.32, true).spark.x).toBeLessThan(26);
    expect(orbitGeometry(1).dashOffset).toBeCloseTo(0);
    expect(orbitGeometry(1.4).dashOffset).toBeCloseTo(0);
  });
});

describe('the Orbit ring on screen', () => {
  it('draws no words while saving: the spark rides the arc', () => {
    show({});
    expect(screen.queryByText(/Saving|%/)).toBeNull();
    expect(screen.getByTestId('orbit-progress-spark')).toBeTruthy();
  });
  it('shows the tick and no words when saved, then settles', async () => {
    const onSettled = vi.fn();
    show({ phase: 'saved', progress: 1, onSettled });
    expect(screen.getByTestId('orbit-progress-tick')).toBeTruthy();
    expect(screen.queryByText('Saved')).toBeNull();
    await act(() => new Promise((r) => setTimeout(r, 1500)));
    expect(onSettled).toHaveBeenCalled();
  });
  it('Lite and reduced motion keep the arc and drop the glow, the turn and the burst', () => {
    vi.spyOn(motion, 'useReducedMotion').mockReturnValue(true);
    show({ lite: true });
    expect(screen.getByTestId('orbit-progress-arc').getAttribute('stroke')).toBe('#5141D7');
    const spark = screen.getByTestId('orbit-progress-spark');
    expect(spark.querySelectorAll('circle')).toHaveLength(0);
    expect(spark.querySelector('path')?.getAttribute('transform')).toBeNull();
  });
});
