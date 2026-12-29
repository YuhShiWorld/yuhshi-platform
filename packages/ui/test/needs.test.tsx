/** Rule "ready-to-send": a button always answers, says what is missing, and the fields say what to do. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, Check, missing, TextField, ThemeProvider } from '../src';

afterEach(cleanup);

function Form({ send }: { send: () => void }) {
  const [name, setName] = useState('');
  const [yes, setYes] = useState(false);
  return (
    <ThemeProvider>
      <TextField label="Name" value={name} onChangeText={setName} testID="name" />
      <Check label="I agree" checked={yes} onChange={setYes} testID="agree" />
      <Button label="Send" needs={[!name.trim() && { say: 'Write a name.', field: 'name' }, !yes && { say: 'Tick the box.', field: 'agree' }]} onPress={send} testID="send" />
    </ThemeProvider>
  );
}

describe('needs', () => {
  it('nothing is red before the first tap; then every missing thing is said, beside the button and at its field', () => {
    const send = vi.fn();
    render(<Form send={send} />);
    expect(screen.queryByText('Write a name.')).toBeNull();
    fireEvent.click(screen.getByTestId('send'));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByTestId('send-needs').textContent).toContain('2 things to put right');
    expect(screen.getByTestId('name-error').textContent).toBe('Write a name.');
    fireEvent.change(screen.getByTestId('name'), { target: { value: 'Ama' } });
    expect(screen.queryByTestId('name-error')).toBeNull();
    expect(screen.getByTestId('send-needs').textContent).toBe('Tick the box.');
    fireEvent.click(screen.getByTestId('agree'));
    expect(screen.queryByTestId('send-needs')).toBeNull();
    fireEvent.click(screen.getByTestId('send'));
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('one thing about one box goes straight into it, and a line in the list goes to its field', () => {
    render(<Form send={() => undefined} />);
    fireEvent.click(screen.getByTestId('send'));
    fireEvent.click(screen.getByTestId('send-need-0'));
    expect(document.activeElement).toBe(screen.getByTestId('name'));
    fireEvent.click(screen.getByTestId('agree'));
    (document.activeElement as HTMLElement).blur();
    fireEvent.click(screen.getByTestId('send'));
    expect(document.activeElement).toBe(screen.getByTestId('name'));
  });
  it('something outside the form comes with the button that does it', () => {
    const go = vi.fn();
    render(<ThemeProvider><Button label="Join" needs={[{ say: 'Do the age check first.', tone: 'attention', go: { label: 'Check your age', onPress: go } }]} onPress={() => undefined} testID="join" /></ThemeProvider>);
    fireEvent.click(screen.getByTestId('join'));
    fireEvent.click(screen.getByTestId('join-go'));
    expect(go).toHaveBeenCalled();
  });
  it('a warning is said once, and the same button then goes ahead', () => {
    const send = vi.fn();
    render(<ThemeProvider><Button label="Send" warn={{ title: 'Before you send', say: 'It costs very little.', yes: 'Send anyway' }} onPress={send} testID="send" /></ThemeProvider>);
    fireEvent.click(screen.getByTestId('send'));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByTestId('send').textContent).toBe('Send anyway');
    fireEvent.click(screen.getByTestId('send'));
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('the same words are never said twice', () => {
    expect(missing([false, 'Choose a day.', undefined, 'Choose a day.'])).toEqual([{ say: 'Choose a day.' }]);
  });
});
