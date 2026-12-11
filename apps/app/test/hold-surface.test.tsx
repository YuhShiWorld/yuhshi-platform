/**
 * Holding the sides of a video (owner, 2026-12-11: "left and right press hold for rewind and fast forwarding is not
 * working"). A phone browser sends its long-press menu at about the time a hold starts; the web responder then ends the
 * touch unless the responder refuses to hand it over. The video surface refuses, so the hold lasts until the finger
 * lets go. This drives the web responder itself, with the same setting the surface uses.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PanResponder, View } from 'react-native';

afterEach(cleanup);

function Surface({ keep, onEnd }: { keep: boolean; onEnd: (how: 'release' | 'terminate') => void }) {
  const r = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    ...(keep ? { onPanResponderTerminationRequest: () => false } : {}),
    onPanResponderRelease: () => onEnd('release'),
    onPanResponderTerminate: () => onEnd('terminate'),
  });
  return <View {...r.panHandlers} testID="surface" style={{ width: 300, height: 600 }} />;
}

describe('a hold on the video surface', () => {
  it('ends early when a long-press menu takes the touch, without the setting', () => {
    const end = vi.fn();
    render(<Surface keep={false} onEnd={end} />);
    const el = screen.getByTestId('surface');
    fireEvent.mouseDown(el, { button: 0, buttons: 1, clientX: 280, clientY: 300 });
    fireEvent.contextMenu(el, { button: 2 });
    expect(end).toHaveBeenCalledWith('terminate');
    fireEvent.mouseUp(document, { button: 0 });
  });

  it('lasts until the finger lets go, with the setting', () => {
    const end = vi.fn();
    render(<Surface keep onEnd={end} />);
    const el = screen.getByTestId('surface');
    fireEvent.mouseDown(el, { button: 0, buttons: 1, clientX: 280, clientY: 300 });
    fireEvent.contextMenu(el, { button: 2 });
    expect(end).not.toHaveBeenCalled();
    fireEvent.mouseUp(document, { button: 0, clientX: 280, clientY: 300 });
    expect(end).toHaveBeenCalledWith('release');
  });
});
