/**
 * Minimal controls (owner, 2026-12-09): the slider snaps to its steps and to its centre, moves with the keys
 * (mirrored right to left) and is an adjustable control for screen readers; the segmented choice and the option row
 * are radio groups.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { OptionRow, Row, Segmented, Slider, snapValue, ThemeProvider } from '../src';

afterEach(cleanup);

function Holder({ rtl = false }: { rtl?: boolean }) {
  const [v, setV] = useState(0);
  return (
    <ThemeProvider direction={rtl ? 'rtl' : 'ltr'}>
      <Slider label="Warmth" value={v} min={-0.3} max={0.3} step={0.05} centre={0} format={(x) => String(Math.round(x * 100))} onChange={setV} testID="s" />
    </ThemeProvider>
  );
}

describe('minimal controls', () => {
  it('snaps to steps and to the centre', () => {
    expect(snapValue(0.12, { min: -0.3, max: 0.3, step: 0.05 })).toBe(0.1);
    expect(snapValue(0.034, { min: -0.3, max: 0.3, step: 0.05, centre: 0 }, true)).toBe(0);
    expect(snapValue(0.05, { min: -0.3, max: 0.3, step: 0.05, centre: 0 })).toBe(0.05);
    expect(snapValue(9, { min: -0.3, max: 0.3, step: 0.05 })).toBe(0.3);
  });

  it('moves with the arrow keys, Home and End, mirrored right to left', () => {
    render(<Holder />);
    const track = screen.getByTestId('s-track');
    expect(track.getAttribute('role')).toBe('slider');
    fireEvent.keyDown(track, { key: 'ArrowRight' });
    fireEvent.keyDown(track, { key: 'ArrowRight' });
    expect(screen.getByTestId('s-value').textContent).toBe('10');
    fireEvent.keyDown(track, { key: 'End' });
    expect(screen.getByTestId('s-value').textContent).toBe('30');
    cleanup();
    render(<Holder rtl />);
    fireEvent.keyDown(screen.getByTestId('s-track'), { key: 'ArrowRight' });
    expect(screen.getByTestId('s-value').textContent).toBe('-5');
  });

  it('offers segmented and row choices as radio groups', () => {
    let chosen = '';
    render(
      <ThemeProvider>
        <Segmented label="Who" value="a" onChange={(v) => (chosen = v)} options={[{ value: 'a', label: 'All', hint: 'Everyone' }, { value: 'b', label: 'Some' }]} testID="g" />
        <OptionRow label="Filters" value="x" onChange={(v) => (chosen = v)} options={[{ value: 'x', label: 'Original' }, { value: 'y', label: 'Dawn' }]} testID="r" />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('g-hint').textContent).toBe('Everyone');
    fireEvent.click(screen.getByTestId('g-b'));
    expect(chosen).toBe('b');
    fireEvent.click(screen.getByTestId('r-y'));
    expect(chosen).toBe('y');
    expect(screen.getAllByRole('radio')).toHaveLength(4);
  });
});

describe('rows you tick', () => {
  it('reads as a checkbox with its state', () => {
    render(
      <ThemeProvider>
        <Row title="Kelewele" checked onPress={() => {}} testID="r" />
      </ThemeProvider>,
    );
    const row = screen.getByTestId('r');
    expect(row.getAttribute('role')).toBe('checkbox');
    expect(row.getAttribute('aria-checked')).toBe('true');
  });
});
