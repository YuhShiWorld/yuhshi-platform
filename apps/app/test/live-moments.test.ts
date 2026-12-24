import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveMoments } from '@yuhshi/registers/live-moments';
import { describe, expect, it } from 'vitest';

// Asking the room in lives, and watch parties (Master Blueprint L23): never a number, a score or a name nobody agreed to.
const root = join(__dirname, '..', 'src');
const read = (f: string) => readFileSync(join(root, f), 'utf8');

describe('asking the room and watching together', () => {
  it('nothing on the screen counts people, answers or votes', () => {
    for (const f of ['components/LiveMoments.tsx', 'components/WatchTogether.tsx']) expect(read(f), f).not.toMatch(/\b(votes|score|streak|percent|answers\.length\})/i);
    expect(liveMoments.outcomeFrom).toBeGreaterThanOrEqual(5);
  });
  it('the shared video follows the one clock, and only the host has the controls', () => {
    const s = read('components/WatchTogether.tsx');
    expect(s).toContain('partyAt(');
    expect(s).toMatch(/isHost/);
    expect(s).not.toMatch(/setInterval\([^)]*fetch/);
  });
  it('what people write is typed in the shared fields and can be reported', () => {
    const s = read('components/LiveMoments.tsx');
    expect(s).toContain('testID="ask-report-reason"');
    expect(s).not.toMatch(/<TextInput/);
  });
});
