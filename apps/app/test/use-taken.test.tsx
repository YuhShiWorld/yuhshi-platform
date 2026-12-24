/** What one screen leaves for the next is never lost when a drawing is thrown away, and is used only once. */
import { readFileSync, readdirSync } from 'node:fs';
import { StrictMode, Suspense, use } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useTaken } from '../src/use-taken';

afterEach(cleanup);
let left: string | null = null;
const read = () => left;
const take = () => (left = null);

describe('picked up once', () => {
  it('survives a drawing that is thrown away', async () => {
    left = 'calls';
    let ready!: () => void;
    const wait = new Promise<void>((r) => (ready = r));
    const Late = () => {
      const kind = useTaken(read, take);
      use(wait);
      return <p>{kind ?? 'lost'}</p>;
    };
    await act(async () => void render(<StrictMode><Suspense fallback="…"><Late /></Suspense></StrictMode>));
    expect(left).toBe('calls');
    await act(async () => ready());
    expect(screen.getByText('calls')).toBeTruthy();
    expect(left).toBeNull();
  });
  it('no screen uses something up while it is being drawn', () => {
    const src = new URL('../src/', import.meta.url).pathname;
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
    const wrong = files.filter((f) => /useState(<[^>]*>)?\((\(\) => )?take[A-Z]/.test(readFileSync(src + f, 'utf8')));
    expect(wrong).toEqual([]);
  });
});
