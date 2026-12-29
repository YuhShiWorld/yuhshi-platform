/** Speak instead of typing (rule "speak"): one microphone, words into the box, never sent or kept. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Composer, speakable, SpeakProvider, TextField, ThemeProvider, withSaid, type SpeakWays, type TextFieldProps } from '../src';

afterEach(cleanup);
type On = Parameters<SpeakWays['start']>[0];
function voice() {
  const v: { on: On | null; quit: ReturnType<typeof vi.fn> } = { on: null, quit: vi.fn() };
  const ways: SpeakWays = { speak: 'Speak instead of typing', stop: 'Stop listening', starting: 'Getting ready', listening: 'Listening', unheard: 'Nothing was heard.', cannot: 'Not now', start: (on) => { v.on = on; return v.quit as unknown as () => void; } };
  return { v, ways };
}
function Box(p: Partial<TextFieldProps>) {
  const [words, setWords] = useState(p.value ?? '');
  return <TextField label="About you" testID="b" {...p} value={words} onChangeText={setWords} />;
}
const box = () => screen.getByTestId('b') as HTMLInputElement;

describe('which boxes can be spoken into', () => {
  it('ordinary words only', () => {
    expect(speakable({})).toBe(true);
    expect(speakable({ keyboardType: 'default', autoCapitalize: 'sentences' })).toBe(true);
    for (const p of [{ secureTextEntry: true }, { editable: false }, { keyboardType: 'email-address' }, { keyboardType: 'number-pad' }, { inputMode: 'numeric' }, { inputMode: 'url' }, { autoCapitalize: 'none' }, { autoCapitalize: 'characters' }, { autoComplete: 'one-time-code' }] as const) expect(speakable(p), JSON.stringify(p)).toBe(false);
  });
  it('puts what was said after what is there, and never over the limit or through an emoji', () => {
    expect(withSaid('', 'hello')).toBe('hello');
    expect(withSaid('I like', 'tea')).toBe('I like tea');
    expect(withSaid('I like ', 'tea')).toBe('I like tea');
    expect(withSaid('ab', '😀', 4)).toBe('ab ');
  });
});

describe('the microphone', () => {
  it('is not there at all where the device cannot do it', () => {
    render(<ThemeProvider><Box /></ThemeProvider>);
    fireEvent.focus(box());
    expect(screen.queryByTestId('b-speak')).toBeNull();
  });
  it('comes with the box in use, writes the words in, and typing takes over', () => {
    const { v, ways } = voice();
    render(<ThemeProvider><SpeakProvider ways={ways}><Box value="I like" /></SpeakProvider></ThemeProvider>);
    expect(screen.queryByTestId('b-speak')).toBeNull();
    fireEvent.focus(box());
    fireEvent.click(screen.getByRole('button', { name: 'Speak instead of typing: About you' }));
    act(() => { v.on!.onOn(); v.on!.onWords('t'); v.on!.onWords('tea and maps'); });
    expect(box().value).toBe('I like tea and maps');
    expect(screen.getByTestId('b-speak-note').textContent).toBe('Listening');
    fireEvent.change(box(), { target: { value: 'I like tea' } });
    expect(v.quit).toHaveBeenCalledOnce();
    act(() => v.on!.onWords('something late'));
    expect(box().value).toBe('I like tea');
  });
  it('says so when nothing was heard', () => {
    const { v, ways } = voice();
    render(<ThemeProvider><SpeakProvider ways={ways}><Box /></SpeakProvider></ThemeProvider>);
    fireEvent.focus(box());
    fireEvent.click(screen.getByTestId('b-speak'));
    act(() => v.on!.onEnd('unheard'));
    expect(screen.getByTestId('b-speak-note').textContent).toBe('Nothing was heard.');
  });
  it('lets go when the box goes away', () => {
    const { v, ways } = voice();
    const { unmount } = render(<ThemeProvider><SpeakProvider ways={ways}><Box /></SpeakProvider></ThemeProvider>);
    fireEvent.focus(box());
    fireEvent.click(screen.getByTestId('b-speak'));
    unmount();
    expect(v.quit).toHaveBeenCalledOnce();
  });
  it('in the writing bar the words wait for the person to send them', () => {
    const { v, ways } = voice();
    const send = vi.fn();
    function Bar() {
      const [words, setWords] = useState('');
      return <Composer label="Comment as Ama" value={words} onChangeText={setWords} onSend={send} sendLabel="Send" testID="c" sendTestID="s" />;
    }
    render(<ThemeProvider><SpeakProvider ways={ways}><Bar /></SpeakProvider></ThemeProvider>);
    fireEvent.click(screen.getByTestId('c-speak'));
    act(() => { v.on!.onOn(); v.on!.onWords('good morning'); });
    expect((screen.getByTestId('c') as HTMLTextAreaElement).value).toBe('good morning');
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('s'));
    expect(send).toHaveBeenCalledOnce();
    expect(v.quit).toHaveBeenCalledOnce();
  });
});
