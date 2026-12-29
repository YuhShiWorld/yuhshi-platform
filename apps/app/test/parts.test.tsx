/** The parts of YuhShi (part.tsx; Master Blueprint P-F): a small first download, and a part that can't come never takes the app down. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/context', async (own) => ({ ...(await own<object>()), useApp: () => ({ w: { t: (k: string) => k }, snap: { connection: 'online' } }) }));
import { part } from '../src/part';

const SRC = join(__dirname, '..', 'src');
const read = (f: string) => readFileSync(f, 'utf8');
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join(SRC, f));

/** Every file the first download holds: what index.ts reaches without `import()`. */
function first(): Set<string> {
  const seen = new Set<string>();
  const go = (f: string) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of read(f).matchAll(/^(?:import|export)\s+(?!type\b)([^;]*?)from\s+'(\.[^']+)'/gm)) {
      const inner = /^\{([\s\S]*)\}\s*$/.exec(m[1]!.trim());
      if (inner && inner[1]!.split(',').every((x) => !x.trim() || x.trim().startsWith('type '))) continue;
      const base = normalize(join(dirname(f), m[2]!));
      const to = ['.ts', '.tsx', '/index.ts', '/index.tsx'].map((e) => base + e).find((p) => { try { return statSync(p).isFile(); } catch { return false; } });
      if (to?.startsWith(SRC)) go(to);
    }
  };
  go(join(SRC, 'App.tsx'));
  return seen;
}

describe('the first download', () => {
  it('leaves the big screens for when they are opened', () => {
    const has = first();
    for (const f of ['screens/Discover.tsx', 'create/camera/Create.tsx', 'screens/YarnPlayer.tsx', 'screens/Now.tsx', 'screens/Yuhshi.tsx', 'calls/PubStage.tsx', 'calls/GroupStage.tsx', 'components/Comments.tsx', 'components/Picker.tsx', 'components/AdKinds.tsx', 'screens/MarketSell.tsx', 'screens/Events.tsx', 'components/JumpTo.tsx']) expect(has.has(join(SRC, f)), f).toBe(false);
  });
  it('brings every part through part(), so none can fail for good', () => {
    // LiveOut is opened by YuhShi's own recorder, never by a person.
    expect(files.filter((f) => /\blazy\(/.test(read(f)) && !f.endsWith('part.tsx')).map((f) => f.slice(SRC.length + 1))).toEqual(['App.tsx']);
  });
});

describe('a part that can’t come', () => {
  afterEach(cleanup);
  const Hello = () => <span>here</span>;
  it('says so in its place, and comes with Try again', async () => {
    let on = false;
    const P = part('Test.P', () => (on ? Promise.resolve(Hello) : Promise.reject(new Error('no internet'))));
    render(<Suspense fallback={null}><P /></Suspense>);
    expect(await screen.findByTestId('part-missing')).toBeTruthy();
    on = true;
    fireEvent.click(screen.getByText('common.tryAgain'));
    expect(await screen.findByText('here')).toBeTruthy();
  });
  it('comes by itself when the connection is back', async () => {
    let on = false;
    const P = part('Test.P', () => (on ? Promise.resolve(Hello) : Promise.reject(new Error('no internet'))));
    render(<Suspense fallback={null}><P /></Suspense>);
    await screen.findByTestId('part-missing');
    on = true;
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(screen.getByText('here')).toBeTruthy());
  });
  it('offers to open YuhShi again when it fails twice with a connection: the old part is gone after an update', async () => {
    const P = part('Test.P', () => Promise.reject(new Error('404')));
    render(<Suspense fallback={null}><P /></Suspense>);
    fireEvent.click(await screen.findByText('common.tryAgain'));
    expect(await screen.findByText('part.openAgain')).toBeTruthy();
  });
  it('says nothing about something nobody asked for', async () => {
    const P = part('Test.P', () => Promise.reject(new Error('404')), { silent: true });
    const { container } = render(<Suspense fallback={<i>wait</i>}><P /></Suspense>);
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
