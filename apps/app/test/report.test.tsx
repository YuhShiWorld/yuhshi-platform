/**
 * Report on content (owner, 2026-12-11): it asks at once whether it's the creator or somebody else; the creator is
 * filled in, somebody else is named by @username and must be taking part in that content. Anyone else is reported from
 * Report someone in Safety. A YuhShi has one other person, so its Report names them and asks nothing.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@yuhshi/ui';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { ReportForm, type ReportAbout } from '../src/components/Report';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const VIDEO = 'vid_01JD3Z8K7Q2M4N5P6R7S8T9V0X';
const KOFI = { userId: 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0X', username: 'kofi.b', name: 'Kofi' };

async function show(about: ReportAbout) {
  const api = fakeApi();
  api.signedIn = true;
  api.takingPart = ['kofi.b', 'bea.s'];
  const device = fakeDevice(api, { path: '/discover', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const session = new AppSession(device, { lite: () => false, mediaOnWeak: () => false });
  await session.start();
  const opened: string[] = [];
  const nav = { open: (id: string) => void opened.push(id), back: () => undefined, switchTo: () => undefined, search: () => undefined, feedback: () => undefined };
  let closed = 0;
  render(
    <SafeAreaProvider>
      <AppProvider platform={device} session={session} initial={readSettings(device)}>
        <ThemeProvider preference="light" direction="ltr">
          <ReportForm nav={nav} about={about} onDone={() => void closed++} onCancel={() => void closed++} />
        </ThemeProvider>
      </AppProvider>
    </SafeAreaProvider>,
  );
  return { api, opened, closed: () => closed, session };
}

async function pickReason() {
  fireEvent.click(screen.getByTestId('report-why'));
  fireEvent.click(await screen.findByRole('radio', { name: /Harassment or bullying/ }));
  await screen.findByTestId('report-send');
}
const filed = (api: ReturnType<typeof fakeApi>) => api.ops.find((o) => o.type === 'report.filed') as { payload: Record<string, unknown> } | undefined;

describe('Report on a video', () => {
  it('asks at once: the creator or somebody else', async () => {
    await show({ from: { kind: 'post', id: VIDEO }, creator: KOFI });
    expect(await screen.findByRole('radio', { name: /@kofi/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Somebody else/ })).toBeTruthy();
    expect(screen.getByText(/Only people taking part in this video can be reported from it/)).toBeTruthy();
    // Nothing to fill in until the person is chosen.
    expect(screen.queryByTestId('report-send')).toBeNull();
  });

  it('the creator: filled in, then the reasons, and the video is reported as theirs', async () => {
    const { api } = await show({ from: { kind: 'post', id: VIDEO }, creator: KOFI });
    fireEvent.click(await screen.findByRole('radio', { name: /@kofi/ }));
    expect((await screen.findByTestId('report-named')).textContent).toMatch(/@kofi/);
    expect(screen.queryByLabelText('Who are you reporting?')).toBeNull();
    await pickReason();
    fireEvent.click(screen.getByTestId('report-send'));
    expect(await screen.findByTestId('report-sent')).toBeTruthy();
    await waitFor(() => expect(filed(api)).toBeTruthy());
    expect(filed(api)!.payload).toMatchObject({ subjectKind: 'post', subjectId: VIDEO, userId: KOFI.userId, reason: 'harassment', from: { kind: 'post', id: VIDEO } });
  });

  it('somebody else taking part: their @username, then the reasons, reported as a person from this video', async () => {
    const { api } = await show({ from: { kind: 'post', id: VIDEO }, creator: KOFI });
    fireEvent.click(await screen.findByRole('radio', { name: /Somebody else/ }));
    fireEvent.change(await screen.findByLabelText('Who are you reporting?'), { target: { value: '@bea.s' } });
    await pickReason();
    fireEvent.click(screen.getByTestId('report-send'));
    expect(await screen.findByTestId('report-sent')).toBeTruthy();
    await waitFor(() => expect(filed(api)).toBeTruthy());
    expect(filed(api)!.payload).toMatchObject({ subjectKind: 'person', username: 'bea.s', from: { kind: 'post', id: VIDEO } });
  });

  it('somebody not taking part: refused here, with the way to Report someone in Safety', async () => {
    const { api, opened } = await show({ from: { kind: 'post', id: VIDEO }, creator: KOFI });
    fireEvent.click(await screen.findByRole('radio', { name: /Somebody else/ }));
    fireEvent.change(await screen.findByLabelText('Who are you reporting?'), { target: { value: '@dan.o' } });
    await pickReason();
    fireEvent.click(screen.getByTestId('report-send'));
    expect(await screen.findByText(/@dan.*isn't taking part in this video/)).toBeTruthy();
    expect(filed(api)).toBeUndefined();
    fireEvent.click(screen.getByTestId('report-elsewhere'));
    expect(opened).toEqual(['settings.safety.report']);
  });

  it('Change goes back to who', async () => {
    await show({ from: { kind: 'post', id: VIDEO }, creator: KOFI });
    fireEvent.click(await screen.findByRole('radio', { name: /@kofi/ }));
    fireEvent.click(await screen.findByTestId('report-named'));
    expect(await screen.findByRole('radio', { name: /Somebody else/ })).toBeTruthy();
  });

  it('your own video: no creator to choose, so it asks for the @username of someone taking part', async () => {
    await show({ from: { kind: 'post', id: VIDEO }, creator: null });
    expect(await screen.findByLabelText('Who are you reporting?')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /Somebody else/ })).toBeNull();
  });
});

describe('Also block them', () => {
  it('is one labelled tick box, ticked to start, and unticking it sends no block', async () => {
    const { api } = await show({ from: { kind: 'post', id: VIDEO }, creator: KOFI });
    fireEvent.click(await screen.findByRole('radio', { name: /@kofi/ }));
    const box = await screen.findByRole('checkbox', { name: /Also block them\. They won't be able to reach you/ });
    expect(box.getAttribute('aria-checked')).toBe('true');
    // No bare On and Off choice any more (owner, 2026-12-11: "The On and Off is for what?").
    expect(screen.queryByRole('radio', { name: /^On/ })).toBeNull();
    fireEvent.click(box);
    expect(box.getAttribute('aria-checked')).toBe('false');
    await pickReason();
    fireEvent.click(screen.getByTestId('report-send'));
    await waitFor(() => expect(filed(api)).toBeTruthy());
    expect(filed(api)!.payload).toMatchObject({ alsoBlock: false });
  });
});

describe('Report from a YuhShi', () => {
  it('names the other person and asks nothing', async () => {
    const { api } = await show({ from: { kind: 'exchange', id: 'xch_01JD3Z8K7Q2M4N5P6R7S8T9V0X' }, only: KOFI });
    expect((await screen.findByTestId('report-named')).textContent).toContain('In this YuhShi with you');
    await pickReason();
    fireEvent.click(screen.getByTestId('report-send'));
    await waitFor(() => expect(filed(api)).toBeTruthy());
    expect(filed(api)!.payload).toMatchObject({ subjectKind: 'person', userId: KOFI.userId, from: { kind: 'exchange' } });
  });
});
