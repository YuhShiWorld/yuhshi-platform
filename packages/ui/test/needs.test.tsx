/** Before anything is sent (rule "before-sending"): a button says what it still needs, marks the boxes and goes to the first. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { act } from 'react';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore react-dom has no types here; the app's own rendering uses react-native-web.
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { byLevel, stops } from '@yuhshi/registers/checks';
import { Button, Check, Choice, TextField, ThemeProvider, type Need } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = (id: string) => act(async () => { at(id)!.click(); await new Promise((r) => setTimeout(r, 5)); });
let last: { render(el: unknown): void; unmount(): void } | null = null;
async function show(el: React.ReactNode) {
  await act(async () => last?.unmount());
  document.body.innerHTML = '<div id="r"></div>';
  const root = (last = createRoot(document.getElementById('r')!))!;
  await act(async () => root.render(<ThemeProvider>{el}</ThemeProvider>));
}
const sent = vi.fn();
function Form({ extra = [] }: { extra?: Need[] }) {
  const [kind, setKind] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [title, setTitle] = useState('');
  return (
    <>
      <TextField label="Title" value={title} onChangeText={setTitle} testID="t" />
      <Choice label="Kind" value={kind} onChange={setKind} options={[{ value: 'a', label: 'Songs' }, { value: 'b', label: 'Food' }]} layout="menu" testID="k" />
      <Check label="I agree" checked={agreed} onChange={setAgreed} testID="c" />
      <button data-testid="fill" onClick={() => { setTitle('Jollof'); setKind('a'); setAgreed(true); }} />
      <Button label="Send" onPress={sent} testID="go" needs={[{ ok: !!title, words: 'Title: write something here.', field: 't' }, { ok: !!kind, words: 'Kind: choose one.', field: 'k' }, { ok: agreed, words: 'Tick the box.', field: 'c' }, ...extra]} />
    </>
  );
}

describe('a button with needs', () => {
  it('is never switched off: it says what is missing, marks each box and goes to the first', async () => {
    sent.mockClear();
    await show(<Form />);
    expect(at('go')!.getAttribute('aria-disabled')).not.toBe('true');
    expect(at('go-needs')).toBeNull();
    await press('go');
    expect(sent).not.toHaveBeenCalled();
    expect(at('go-needs')!.textContent).toContain('Title: write something here.');
    expect(at('go-needs-error')!.getAttribute('role')).toBe('alert');
    expect(at('t')!.getAttribute('aria-invalid')).toBe('true');
    expect(at('t-error')!.textContent).toContain('write something');
    expect(at('k-error')!.textContent).toContain('choose one');
    expect(at('c')!.textContent).toContain('Tick the box.');
    expect(document.activeElement).toBe(at('t'));
  });
  it('a mark goes as soon as it is right, and then it sends', async () => {
    await show(<Form />);
    await press('go');
    await press('fill');
    expect(at('go-needs')).toBeNull();
    expect(at('k-error')).toBeNull();
    await press('go');
    expect(sent).toHaveBeenCalledTimes(1);
  });
  it('attention is said before anyone presses and needs a yes; a warning never stops it', async () => {
    sent.mockClear();
    await show(<Form extra={[{ ok: false, words: 'People are in a call.', level: 'attention' }, { ok: false, words: 'Nobody is told ahead.', level: 'warning' }]} />);
    expect(at('go-needs-attention')!.textContent).toContain('People are in a call.');
    expect(at('go-needs-warning')!.textContent).toContain('Nobody is told ahead.');
    await press('fill');
    await press('go');
    expect(sent).not.toHaveBeenCalled();
    await press('go-needs-seen');
    await press('go');
    expect(sent).toHaveBeenCalledTimes(1);
  });
});

it('the levels are the same everywhere: errors stop, attention stops until seen, the worst first', () => {
  const c = [{ id: 'w', level: 'warning', words: '', fix: '' }, { id: 'e', level: 'error', words: '', fix: '' }, { id: 'a', level: 'attention', words: '', fix: '' }] as const;
  expect(stops([...c]).map((x) => x.id)).toEqual(['e', 'a']);
  expect(stops([...c], ['a', 'e']).map((x) => x.id)).toEqual(['e']);
  expect(byLevel([...c]).map((x) => x.id)).toEqual(['e', 'a', 'w']);
});

it('no button in the app is switched off for something the person can put right', () => {
  const root = join(import.meta.dirname, '../../../apps/app/src');
  const wrong: string[] = [];
  for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.tsx'))) {
    const s = readFileSync(join(root, f), 'utf8');
    for (const m of s.matchAll(/<Button\b[^<]*?\bdisabled=\{([^{}]*)\}/g)) if (/^offline\b|\.trim\(\)|\.length < |![a-z]*(reason|agree|title|name|words|chosen|topic|kind|guess|stars|rules)\b/i.test(m[1]!)) wrong.push(`${f}: ${m[1]}`);
  }
  expect(wrong).toEqual([]);
});
