/**
 * The volume ring (owner, 2026-12-11): a press on the band round Play and Pause sets the level from its angle, a drag
 * turns it, and letting go settles it. Driven with real mouse events through the web responder.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { parts } from '@yuhshi/tokens';
import { ringSizes, ringSnap, ringStep, VolumeRing } from '../src/screens/VolumeRing';

afterEach(cleanup);

describe('the volume ring', () => {
  it('turns with a press and a drag on the band, from 0 at the bottom clockwise', () => {
    const set = vi.fn((v: number) => v);
    const end = vi.fn();
    render(<VolumeRing centre={parts.controlsCircle.centre} level={0.5} label="Volume" valueText="50%" onSet={set} onEnd={end} testID="ring" />);
    const ring = screen.getByTestId('ring');
    const { touch, mid } = ringSizes(parts.controlsCircle.centre);
    const at = { left: 100, top: 200 };
    ring.getBoundingClientRect = () => ({ left: at.left, top: at.top, right: at.left + touch * 2, bottom: at.top + touch * 2, width: touch * 2, height: touch * 2, x: at.left, y: at.top, toJSON: () => ({}) });
    const cx = at.left + touch;
    const cy = at.top + touch;
    // Press on the left of the ring: a quarter.
    fireEvent.mouseDown(ring, { button: 0, buttons: 1, clientX: cx - mid, clientY: cy, pageX: cx - mid, pageY: cy });
    expect(set).toHaveBeenCalled();
    expect(set.mock.calls.at(-1)![0]).toBeCloseTo(0.25, 2);
    // Turn it up to the top: a half.
    fireEvent.mouseMove(document, { button: 0, buttons: 1, clientX: cx, clientY: cy - mid, pageX: cx, pageY: cy - mid });
    expect(set.mock.calls.at(-1)![0]).toBeCloseTo(0.5, 2);
    fireEvent.mouseUp(document, { button: 0, clientX: cx, clientY: cy - mid, pageX: cx, pageY: cy - mid });
    expect(end).toHaveBeenCalledWith(0.5);
  });

  it('shows the speaker where 0 and 100 meet when there is room for it', () => {
    const props = { centre: parts.controlsCircle.centre, level: 0.5, label: 'Volume', valueText: '50%', onSet: (v: number) => v, onEnd: () => undefined, testID: 'ring' };
    const { rerender } = render(<VolumeRing {...props} mark />);
    const { touch, mid } = ringSizes(parts.controlsCircle.centre);
    const mark = screen.getByTestId('ring-mark');
    // Centred under the ring, just past the knob.
    expect(parseFloat(mark.style.left) + parts.volume.mark / 2).toBeCloseTo(touch);
    expect(parseFloat(mark.style.top)).toBeGreaterThan(touch + mid + parts.volume.knob / 2 - 1);
    rerender(<VolumeRing {...props} />);
    expect(screen.queryByTestId('ring-mark')).toBeNull();
  });

  it('leaves a press in the middle to Play and Pause', () => {
    const set = vi.fn((v: number) => v);
    render(<VolumeRing centre={parts.controlsCircle.centre} level={0.5} label="Volume" valueText="50%" onSet={set} onEnd={() => undefined} testID="ring" />);
    const ring = screen.getByTestId('ring');
    const { touch } = ringSizes(parts.controlsCircle.centre);
    ring.getBoundingClientRect = () => ({ left: 0, top: 0, right: touch * 2, bottom: touch * 2, width: touch * 2, height: touch * 2, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseDown(ring, { button: 0, buttons: 1, clientX: touch + 4, clientY: touch, pageX: touch + 4, pageY: touch });
    expect(set).not.toHaveBeenCalled();
    fireEvent.mouseUp(document, { button: 0 });
  });

  it('marks 25, 50 and 75 on the ring; a drag near one settles on it; keys and screen readers go level to level', () => {
    render(<VolumeRing centre={72} level={0.6} label="Volume" valueText="60%" onSet={(v) => v} onEnd={() => undefined} testID="ring" />);
    for (const m of [25, 50, 75]) expect(screen.getByTestId(`ring-level-${m}`)).toBeTruthy();
    expect(parts.volume.levels).toEqual([0.25, 0.5, 0.75]);
    expect(ringSnap(0.48)).toBe(0.5);
    expect(ringSnap(0.775)).toBe(0.75);
    expect(ringSnap(0.4)).toBe(0.4);
    expect(ringStep(0.6, true)).toBe(0.75);
    expect(ringStep(0.6, false)).toBe(0.5);
    expect(ringStep(0.75, true)).toBe(1);
    expect(ringStep(0, false)).toBe(0);
    expect(ringStep(1, true)).toBe(1);
  });
});
