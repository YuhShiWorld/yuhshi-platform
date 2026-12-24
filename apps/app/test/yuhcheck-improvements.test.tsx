/**
 * YuhCheck improvements (owner, 2026-12-23; claude/patches/build-brief-2026-12-23-yuhcheck-improvements.md): host-only
 * check-ins, Report and Leave after No, private answers, Y and N on computers, waiting in the background and after
 * Report, and choices that need the server sent when the connection comes back.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@yuhshi/ui';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { CallCheck, PREVIEW_SPEED, sendWhenBack } from '../src/calls/CallCheck';
import { setPermissionCard } from '../src/permission-card';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function withApp(ui: React.ReactNode) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const session = new AppSession(device, { lite: () => false, mediaOnWeak: () => false });
  await session.start();
  render(
    <SafeAreaProvider>
      <AppProvider platform={device} session={session} initial={readSettings(device)}>
        <ThemeProvider preference="dark" direction="ltr">{ui}</ThemeProvider>
      </AppProvider>
    </SafeAreaProvider>,
  );
  return api;
}
const ago = (seconds: number) => Date.now() - (seconds * 1000) / PREVIEW_SPEED;
const labels = () => within(screen.getByTestId('yuhcheck-choices')).getAllByRole('button').map((b) => b.textContent);

describe('YuhCheck improvements', () => {
  it('a YuhPub host is asked at 30 minutes, with Take a break, Wrap up and End YuhPub', async () => {
    const onChoice = vi.fn();
    await withApp(<CallCheck kind="pub-host" since={ago(30 * 60 + 5)} deferred={false} onChoice={onChoice} />);
    fireEvent.click(await screen.findByTestId('yuhcheck-no'));
    expect(labels()).toEqual(['Take a break', 'Wrap up in 5 minutes', 'End YuhPub']);
    fireEvent.click(screen.getByTestId('yuhcheck-end-live'));
    expect(onChoice).toHaveBeenCalledWith('end-live');
  });

  it('waits while the card about a blocked camera is open: never two notices at once', async () => {
    setPermissionCard(true);
    await withApp(<CallCheck kind="group-member" since={ago(15 * 60 + 5)} deferred={false} onChoice={() => undefined} />);
    expect(screen.queryByTestId('yuhcheck')).toBeNull();
    act(() => setPermissionCard(false));
    expect(await screen.findByTestId('yuhcheck')).toBeTruthy();
  });

  it("an event room's host is asked at the planned end, and only then", async () => {
    await withApp(<CallCheck kind="event-host" since={ago(20 * 60 + 5)} offsetMinutes={20} deferred={false} onChoice={() => undefined} />);
    expect((await screen.findByTestId('yuhcheck-stage')).textContent).toBe('Planned time reached · 20 min');
    fireEvent.click(screen.getByTestId('yuhcheck-no'));
    expect(labels()).toEqual(['Wrap up in 5 minutes', 'End for everyone']);
  });

  it('G-YuhGo members get Leave and Report last, the screen reader hears "Check-in: Still going well?"', async () => {
    await withApp(<CallCheck kind="group-member" since={ago(15 * 60 + 5)} deferred={false} onChoice={() => undefined} />);
    const pill = await screen.findByTestId('yuhcheck');
    expect(pill.getAttribute('aria-label')).toBe('Check-in: Still going well?');
    expect(pill.getAttribute('role')).not.toBe('alert');
    fireEvent.click(screen.getByTestId('yuhcheck-no'));
    expect(labels().slice(-2)).toEqual(['Leave', 'Report']);
  });

  it('after Report there are none; a due one waits while the call is small and shows on coming back', async () => {
    const since = ago(2 * 60 + 5);
    await withApp(<CallCheck kind="go" since={since} deferred={false} reported onChoice={() => undefined} />);
    expect(screen.queryByTestId('yuhcheck')).toBeNull();
    cleanup();
    await withApp(<CallCheck kind="go" since={since + 1} deferred={false} small onChoice={() => undefined} />);
    expect(screen.queryByTestId('yuhcheck')).toBeNull();
    cleanup();
    await withApp(<CallCheck kind="go" since={since + 1} deferred={false} onChoice={() => undefined} />);
    expect(await screen.findByTestId('yuhcheck')).toBeTruthy();
  });

  it('an answered check-in is not asked again when the call comes back from the floating player', async () => {
    const since = ago(7 * 60 + 5);
    await withApp(<CallCheck kind="hop" since={since} deferred={false} onChoice={() => undefined} />);
    fireEvent.click(await screen.findByTestId('yuhcheck-yes'));
    cleanup();
    await withApp(<CallCheck kind="hop" since={since} deferred={false} onChoice={() => undefined} />);
    expect(screen.queryByTestId('yuhcheck')).toBeNull();
  });

  it('Y answers yes and N opens the choices on computers, never while typing', async () => {
    await withApp(
      <>
        <input data-testid="box" />
        <CallCheck kind="hop" since={ago(15 * 60 + 5)} deferred={false} onChoice={() => undefined} />
      </>,
    );
    await screen.findByTestId('yuhcheck');
    fireEvent.keyDown(screen.getByTestId('box'), { key: 'n' });
    expect(screen.queryByTestId('yuhcheck-choices')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'n' });
    expect(screen.getByTestId('yuhcheck-choices')).toBeTruthy();
    cleanup();
    await withApp(<CallCheck kind="hop" since={ago(30 * 60 + 5)} deferred={false} onChoice={() => undefined} />);
    await screen.findByTestId('yuhcheck');
    fireEvent.keyDown(document.body, { key: 'Y' });
    await waitFor(() => expect(screen.queryByTestId('yuhcheck')).toBeNull());
  });

  it('Wrap up with no connection waits, says so and goes when the connection comes back', async () => {
    const answers = [{ ok: false as const, kind: 'offline' }, { ok: false as const, kind: 'offline' }, { ok: true as const, data: { n: 1 } }];
    const waiting: boolean[] = [];
    const done = vi.fn();
    await sendWhenBack(async () => answers.shift()!, { waiting: (on) => waiting.push(on), alive: () => true, done, wait: async () => undefined });
    expect(waiting).toEqual([true, true, false]);
    expect(done).toHaveBeenCalledWith({ n: 1 });
    // A call that is over stops trying.
    const send = vi.fn(async () => ({ ok: false as const, kind: 'offline' }));
    let alive = true;
    await sendWhenBack(send, { waiting: () => (alive = false), alive: () => alive, wait: async () => undefined });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
