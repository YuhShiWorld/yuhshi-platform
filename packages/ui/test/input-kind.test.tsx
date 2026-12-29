/** What someone uses now (rule "gestures"): the buttons for people without touch stay while they use the keyboard. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Pressable, Text } from 'react-native';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useInputKind } from '../src';

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); });
const Kind = () => <Pressable testID="k" onPress={() => undefined}><Text>{useInputKind().keyboard ? 'keyboard' : 'pointer'}</Text></Pressable>;

it('Enter on a button is still the keyboard; a tap or a click is not', () => {
  render(<Kind />);
  const k = screen.getByTestId('k');
  fireEvent.keyDown(k, { key: 'Enter' });
  // The browser makes a click of it, with detail 0.
  fireEvent.click(k, { detail: 0 });
  act(() => void vi.runAllTimers());
  expect(k.textContent).toBe('keyboard');
  fireEvent.click(k, { detail: 1 });
  act(() => void vi.runAllTimers());
  expect(k.textContent).toBe('pointer');
  // A key just after a tap is the last thing they did.
  fireEvent.pointerUp(k);
  fireEvent.keyDown(k, { key: 'Tab' });
  act(() => void vi.runAllTimers());
  expect(k.textContent).toBe('keyboard');
});
