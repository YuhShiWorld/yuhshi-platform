/**
 * YuhCheck (MVP2 6.6) and YuhGo (owner 2026-12-08, MVP2; owner 2026-12-16: "YuhGo first", "YuhCheck in YuhHop too").
 * Rule "yuhcheck" in registers/universal.v1.json.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CheckInPill } from '@yuhshi/ui';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@yuhshi/ui';
import { App } from '../src/App';
import { endHeldGroup } from '../src/calls/held';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { CallCheck, PREVIEW_SPEED } from '../src/calls/CallCheck';
import { fakeApi, fakeDevice, CALL_WAIT } from './fakes';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Names are kept in their own direction with invisible Unicode isolates; the words compared here leave them out.
const plain = (t: string | null | undefined) => (t ?? '').replace(/[\u2068\u2069]/g, '');

const kofi = { userId: 'usr_x1', displayName: 'Kofi Boateng', username: 'kofi.b', country: 'GH' };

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

// Tests run as the preview, where call time runs PREVIEW_SPEED times faster: `ago(125)` is 2 min 5 s into a call.
const ago = (seconds: number) => Date.now() - (seconds * 1000) / PREVIEW_SPEED;

describe('YuhCheck', () => {
  it('asks at 2 minutes, closes on Yes, and offers YuhHop its choices on No (Next stays)', async () => {
    const onChoice = vi.fn();
    await withApp(<CallCheck kind="hop" since={ago(125)} deferred={false} onChoice={onChoice} />);
    const pill = await screen.findByTestId('yuhcheck');
    expect(screen.getByTestId('yuhcheck-stage').textContent).toBe('Warming up · 2 min');
    expect(pill.textContent).toContain('Still going well?');
    fireEvent.click(screen.getByTestId('yuhcheck-no'));
    const choices = screen.getByTestId('yuhcheck-choices');
    expect(within(choices).getAllByRole('button').map((b) => b.textContent)).toEqual(['Next', 'Change topic', 'Take a break', 'End', 'Block', 'Report']);
    fireEvent.click(screen.getByTestId('yuhcheck-next'));
    expect(onChoice).toHaveBeenCalledWith('next');
    expect(screen.queryByTestId('yuhcheck')).toBeNull();
  });

  it('in YuhGo, Next becomes Keep going; Change topic shows a topic card with Another and Done', async () => {
    await withApp(<CallCheck kind="go" since={ago(125)} deferred={false} onChoice={() => undefined} />);
    fireEvent.click(await screen.findByTestId('yuhcheck-no'));
    expect(within(screen.getByTestId('yuhcheck-choices')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Keep going', 'Change topic', 'Take a break', 'End', 'Block', 'Report']);
    fireEvent.click(screen.getByTestId('yuhcheck-change-topic'));
    const first = screen.getByTestId('yuhcheck-card-text').textContent;
    expect(screen.getByTestId('yuhcheck-card').textContent).toContain('Try this topic');
    fireEvent.click(screen.getByTestId('yuhcheck-card-another'));
    expect(screen.getByTestId('yuhcheck-card-text').textContent).not.toBe(first);
    fireEvent.click(screen.getByTestId('yuhcheck-card-done'));
    expect(screen.queryByTestId('yuhcheck-card')).toBeNull();
    expect(screen.queryByTestId('yuhcheck')).toBeNull();
  });

  it('at 60 minutes offers Wrap Up in 5 Minutes first (owner, 2026-12-16)', async () => {
    const onChoice = vi.fn();
    await withApp(<CallCheck kind="go" since={ago(60 * 60 + 5)} deferred={false} onChoice={onChoice} />);
    expect((await screen.findByTestId('yuhcheck-stage')).textContent).toBe('Marathon · 60 min');
    fireEvent.click(screen.getByTestId('yuhcheck-no'));
    expect(within(screen.getByTestId('yuhcheck-choices')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Wrap up in 5 minutes', 'End', 'Block', 'Report']);
    fireEvent.click(screen.getByTestId('yuhcheck-wrap-up'));
    expect(onChoice).toHaveBeenCalledWith('wrap-up');
  });

  it('never stacks and waits while something important is happening', async () => {
    await withApp(<CallCheck kind="go" since={ago(7 * 60 + 20)} deferred={true} onChoice={() => undefined} />);
    expect(screen.queryByTestId('yuhcheck')).toBeNull();
    cleanup();
    await withApp(<CallCheck kind="go" since={ago(7 * 60 + 20)} deferred={false} onChoice={() => undefined} />);
    // The 2-minute one was missed while waiting: only the newest, 7 minutes, shows, and only once.
    expect((await screen.findByTestId('yuhcheck-stage')).textContent).toBe('Getting into it · 7 min');
    expect(screen.getAllByTestId('yuhcheck')).toHaveLength(1);
  });

  it('goes by itself after 10 seconds unanswered, without a sound', () => {
    vi.useFakeTimers();
    const gone = vi.fn();
    render(<CheckInPill title="Check-in" stage="Warming up · 2 min" question="Still going well?" yes="Yes" no="No" choices={[]} seconds={10} onYes={() => undefined} onChoice={() => undefined} onTimeout={gone} />);
    act(() => void vi.advanceTimersByTime(9_900));
    expect(gone).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(200));
    expect(gone).toHaveBeenCalledTimes(1);
    expect(document.querySelector('audio')).toBeNull();
  });
});

describe('YuhGo', () => {
  async function openGo(setup: (api: ReturnType<typeof fakeApi>) => void) {
    const api = fakeApi();
    api.signedIn = true;
    api.ageChecked = true;
    setup(api);
    const device = fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
    render(<App platform={device} />);
    await screen.findByTestId('tab-bar');
    fireEvent.click(screen.getByTestId('tab-create'));
    await screen.findByTestId('create');
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })));
    fireEvent.click(await screen.findByTestId('create-live-way-go'));
    fireEvent.click(screen.getByTestId('create-live-people'));
    return api;
  }

  it('lists only people who keep up with you too, and says so when there is nobody', async () => {
    await openGo(() => undefined);
    expect((await screen.findByTestId('create-people-nobody')).textContent).toContain('keep up with each other');
  });

  it('rings, then the call has Mic, Camera and Sound one tap away and no Next', async () => {
    const api = await openGo((a) => {
      a.goPeople = [kofi];
    });
    fireEvent.click(await screen.findByTestId('go-call-usr_x1'));
    fireEvent.click(await screen.findByTestId('go-call-now'));
    expect(plain((await screen.findByTestId('go-ringing')).textContent)).toContain('Calling Kofi Boateng');
    // Kofi answers.
    api.callNow = { id: 'nwc_go1', kind: 'go', ringing: false, youCalled: true, answeredAt: new Date().toISOString(), startedAt: '2026-12-16T10:00:00.000Z', other: { ...kofi, languages: ['en'] }, youReady: true, theyReady: true, youBreak: false, theyBreak: false, videoSecondsLeft: 3600, ended: null, makesOffer: true };
    await waitFor(() => expect(screen.queryByTestId('go-ringing')).toBeNull());
    expect(plain(screen.getByTestId('now-call').getAttribute('aria-label'))).toBe('YuhGo with Kofi Boateng');
    expect(screen.queryByTestId('now-next')).toBeNull();
    expect(screen.queryByTestId('now-ready')).toBeNull();
    for (const id of ['now-end', 'now-report', 'now-block', 'call-mic', 'call-camera', 'call-sound']) expect(screen.getByTestId(id)).toBeTruthy();
    const mic = screen.getByTestId('call-mic');
    expect(mic.getAttribute('aria-label')).toBe('Turn your microphone off');
    fireEvent.click(mic);
    expect(screen.getByTestId('call-mic').getAttribute('aria-label')).toBe('Turn your microphone on');
  });

  it('says it could not start, never a blank screen, when the answer has no call in it', async () => {
    await openGo((a) => {
      a.goPeople = [kofi];
      a.goNoCall = true;
    });
    fireEvent.click(await screen.findByTestId('go-call-usr_x1'));
    fireEvent.click(await screen.findByTestId('go-call-now'));
    expect((await screen.findByTestId('create-people-note')).textContent).toBe('Something went wrong. Try again.');
    expect(screen.queryByTestId('now-call')).toBeNull();
  });

  it('shows the wrap-up countdown to both people, and the call goes on', async () => {
    const api = await openGo((a) => {
      a.goPeople = [kofi];
    });
    fireEvent.click(await screen.findByTestId('go-call-usr_x1'));
    fireEvent.click(await screen.findByTestId('go-call-now'));
    await screen.findByTestId('go-ringing');
    api.callNow = { id: 'nwc_go1', kind: 'go', ringing: false, youCalled: true, answeredAt: new Date().toISOString(), startedAt: '2026-12-16T10:00:00.000Z', other: { ...kofi, languages: ['en'] }, youReady: true, theyReady: true, youBreak: false, theyBreak: false, videoSecondsLeft: 3600, wrapUntil: new Date(Date.now() + 5 * 60_000 + 20_000).toISOString(), ended: null, makesOffer: true };
    // A clock a little ahead on the other side still reads 5, never 6.
    expect((await screen.findByTestId('call-wrap')).textContent).toBe('Wrapping up · 5 min left');
    expect(screen.getByTestId('now-call')).toBeTruthy();
  });

  it('says the same to the caller whether it was declined or not heard', async () => {
    const api = await openGo((a) => {
      a.goPeople = [kofi];
    });
    fireEvent.click(await screen.findByTestId('go-call-usr_x1'));
    fireEvent.click(await screen.findByTestId('go-call-now'));
    await screen.findByTestId('go-ringing');
    api.callNow = null;
    api.lastCall = { id: 'nwc_go1', ended: true, kind: 'go', reason: 'no-answer', endedBy: null };
    expect((await screen.findByTestId('create-live-call-note')).textContent).toContain('No answer from Kofi Boateng right now.');
  });

  // A weak connection (registers/calls.v1.json weakConnection; open build list B6, 2026-12-17).
  const answered = (extra: Record<string, unknown>) => ({ id: 'nwc_go1', kind: 'go', ringing: false, youCalled: true, answeredAt: new Date().toISOString(), startedAt: '2026-12-16T10:00:00.000Z', other: { ...kofi, languages: ['en'] }, youReady: true, theyReady: true, youBreak: false, theyBreak: false, videoSecondsLeft: 3600, ended: null, makesOffer: true, ...extra });

  it("tells both people first when the other connection is weak, then the call goes on with sound only", async () => {
    const api = await openGo((a) => {
      a.goPeople = [kofi];
    });
    fireEvent.click(await screen.findByTestId('go-call-usr_x1'));
    fireEvent.click(await screen.findByTestId('go-call-now'));
    await screen.findByTestId('go-ringing');
    api.callNow = answered({ theyWeakFrom: new Date(Date.now() + 2000).toISOString(), youWeakFrom: null });
    expect(plain((await screen.findByTestId('call-weak-soon')).textContent)).toMatch(/^Kofi Boateng's connection is weak\. Sound only in [12] s$/);
    // Only the person whose connection was weak brings video back.
    expect(screen.queryByTestId('call-video-again')).toBeNull();
    expect(plain((await screen.findByTestId('call-weak-on')).textContent)).toBe("Sound only: Kofi Boateng's connection is weak");
    expect(screen.queryByTestId('call-weak-soon')).toBeNull();
    expect(screen.getByTestId('now-call')).toBeTruthy();
  });

  it('during the countdown either person can Keep video, and the call stays on video', async () => {
    const api = await openGo((a) => {
      a.goPeople = [kofi];
    });
    fireEvent.click(await screen.findByTestId('go-call-usr_x1'));
    fireEvent.click(await screen.findByTestId('go-call-now'));
    await screen.findByTestId('go-ringing');
    api.callNow = answered({ theyWeakFrom: new Date(Date.now() + 4000).toISOString(), youWeakFrom: null });
    const keep = await screen.findByTestId('call-keep-video');
    expect(keep.getAttribute('aria-label')).toBe('Keep video on for both of you, even with the weak connection');
    fireEvent.click(keep);
    await waitFor(() => expect(screen.queryByTestId('call-weak-soon')).toBeNull());
    expect(screen.queryByTestId('call-keep-video')).toBeNull();
    expect(api.calls.find((c) => c.path === '/v1/now/calls/nwc_go1/connection')?.body).toEqual({ keep: true });
    await new Promise((r) => setTimeout(r, 4500));
    expect(screen.queryByTestId('call-weak-on')).toBeNull();
  });

  it('your weak connection: sound only for both, and Video again brings video back', async () => {
    const api = await openGo((a) => {
      a.goPeople = [kofi];
    });
    fireEvent.click(await screen.findByTestId('go-call-usr_x1'));
    fireEvent.click(await screen.findByTestId('go-call-now'));
    await screen.findByTestId('go-ringing');
    api.callNow = answered({ youWeakFrom: new Date(Date.now() - 1000).toISOString(), theyWeakFrom: null });
    expect((await screen.findByTestId('call-weak-on')).textContent).toBe('Sound only: your connection is weak');
    const again = screen.getByTestId('call-video-again');
    expect(again.getAttribute('aria-label')).toBe('Turn video back on for both of you');
    fireEvent.click(again);
    await waitFor(() => expect(screen.queryByTestId('call-weak-on')).toBeNull());
    expect(api.calls.find((c) => c.path === '/v1/now/calls/nwc_go1/connection')?.body).toEqual({ weak: false });
  });

  it('a call coming in shows as a banner with Answer and Decline', async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.callNow = { id: 'nwc_go2', kind: 'go', ringing: true, youCalled: false, answeredAt: null, startedAt: '2026-12-16T10:00:00.000Z', other: { ...kofi, languages: ['en'] }, youReady: true, theyReady: true, youBreak: false, theyBreak: false, videoSecondsLeft: null, ended: null, makesOffer: false };
    render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
    const sheet = await screen.findByTestId('go-incoming');
    expect(sheet.getAttribute('aria-label')).toBe('Kofi Boateng is calling');
    expect(sheet.textContent).toContain('Decline');
    fireEvent.click(screen.getByTestId('go-answer'));
    expect(plain((await screen.findByTestId('now-call', undefined, CALL_WAIT)).getAttribute('aria-label'))).toBe('YuhGo with Kofi Boateng');
  });
});

describe('G-YuhGo (owner 2026-12-16: "Own LiveKit server (Recommended)")', () => {
  const ana = { userId: 'usr_x2', displayName: 'Ana Souza', username: 'ana.s', country: 'BR' };
  async function openGroup(setup: (api: ReturnType<typeof fakeApi>) => void) {
    const api = fakeApi();
    api.signedIn = true;
    api.ageChecked = true;
    setup(api);
    render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
    await screen.findByTestId('tab-bar');
    fireEvent.click(screen.getByTestId('tab-create'));
    await screen.findByTestId('create');
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })));
    fireEvent.click(await screen.findByTestId('create-live-way-group'));
    fireEvent.click(screen.getByTestId('create-live-people'));
    return api;
  }

  it('ticks up to 9 people who keep up with you too, then rings them all at once', async () => {
    const api = await openGroup((a) => {
      a.goPeople = [kofi, ana];
    });
    expect((await screen.findByTestId('create-people-limit')).textContent).toBe('Choose up to 9 people who keep up with you too.');
    const start = screen.getByTestId('group-call-start');
    expect(start.textContent).toBe('Choose who to call');
    fireEvent.click(screen.getByTestId('group-choose-usr_x1'));
    fireEvent.click(screen.getByTestId('group-choose-usr_x2'));
    expect(screen.getByTestId('group-call-start').textContent).toBe('Call 2 people');
    fireEvent.click(screen.getByTestId('group-call-start'));
    expect((await screen.findByTestId('group-ringing')).textContent).toContain('Calling 2 people');
    expect(screen.getByTestId('group-tile-usr_x1').getAttribute('aria-label')).toBe('Kofi Boateng, Ringing…');
    // Leave, Report, Block, Mic, Camera and Sound one tap away; End for all only for the host.
    for (const id of ['group-leave', 'now-report', 'now-block', 'call-mic', 'call-camera', 'call-sound', 'group-end-all']) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.queryByTestId('now-next')).toBeNull();
    // Kofi joins: the room is on, his picture the same size as everyone's; the layout is your own choice.
    (api.room!.people as { userId: string; state: string }[])[1]!.state = 'in';
    await waitFor(() => expect(screen.queryByTestId('group-ringing')).toBeNull());
    expect(screen.getByTestId('group-who').getAttribute('aria-label')).toBe('G-YuhGo, 2 in the call');
    // On small screens and large text Layout sits in More, with Small player (rule 63).
    if (!screen.queryByTestId('group-layout')) fireEvent.click(screen.getByTestId('group-more'));
    fireEvent.click(await screen.findByTestId('group-layout'));
    expect(await screen.findByTestId('group-strip')).toBeTruthy();
  });

  it('offers writing to someone unavailable, and says who a call left out', async () => {
    // The test before left its call held by the app (rule 63), and this one has the same made-up address.
    endHeldGroup('ended');
    const api = await openGroup((a) => {
      a.goPeople = [kofi, ana, { userId: 'usr_x3', username: 'priya', displayName: 'Priya Nair', country: 'IN', away: true }];
      a.goneAway = ['usr_x2'];
    });
    expect((await screen.findByTestId('group-away-usr_x3')).textContent).toContain('Unavailable now');
    expect(screen.queryByTestId('group-choose-usr_x3')).toBeNull();
    expect(screen.getByTestId('go-write-usr_x3')).toBeTruthy();
    fireEvent.click(screen.getByTestId('group-choose-usr_x1'));
    fireEvent.click(screen.getByTestId('group-choose-usr_x2'));
    fireEvent.click(screen.getByTestId('group-call-start'));
    await screen.findByTestId('group-call');
    expect(await screen.findByText(`Unavailable now: ${ana.displayName}`)).toBeTruthy();
    expect((api.room!.people as unknown[]).length).toBe(2);
  });

  it('Send YuhGift in the call: the room (said before sending: all to the host when nobody else speaks) or one person', async () => {
    const api = await openGroup((a) => {
      a.goPeople = [kofi, ana];
      a.roomInvite = null;
    });
    fireEvent.click(await screen.findByTestId('group-choose-usr_x1'));
    fireEvent.click(screen.getByTestId('group-choose-usr_x2'));
    fireEvent.click(screen.getByTestId('group-call-start'));
    await screen.findByTestId('group-call');
    // You host; Kofi and Ana join. Nobody else is speaking.
    (api.room!.people as { userId: string; state: string }[])[1]!.state = 'in';
    (api.room!.people as { userId: string; state: string }[])[2]!.state = 'in';
    fireEvent.click(await screen.findByTestId('group-gift'));
    const sheet = await screen.findByTestId('group-gift-sheet');
    expect(within(sheet).getByTestId('group-gift-split').textContent).toBe('Choose who receives it. Nobody else is speaking.');
    fireEvent.click(within(sheet).getByTestId('group-gift-to-usr_x1'));
    expect(within(sheet).getByTestId('group-gift-split').textContent).toBe('All to Kofi Boateng.');
    fireEvent.click(within(sheet).getByTestId('gift-wingmedal'));
    const send = await within(sheet).findByText(/350 YuhPoints/);
    expect(send.textContent?.replace(/[\u2068\u2069]/g, '')).toBe('Send Wingmedal · 350 YuhPoints');
    fireEvent.click(within(sheet).getByTestId('gift-send'));
    // The note says "Getting the price…" while the server answers, then what was sent; under load the first can show first.
    await waitFor(() => expect(within(sheet).getByTestId('gift-send-note').textContent?.replace(/[\u2068\u2069]/g, '')).toBe('Sent Wingmedal to Kofi Boateng.'));
    expect(api.gifts.sent).toEqual([{ gift: 'wingmedal', place: 'group-call', placeId: 'rom_1', to: 'usr_x1' }]);
    // Send tapped before the price arrives: it says so, then sends by itself once the price comes (never stuck).
    let release: () => void = () => undefined;
    api.gifts.offerHold = new Promise<void>((r) => (release = r));
    fireEvent.click(within(sheet).getByTestId('gift-thanks'));
    fireEvent.click(within(sheet).getByTestId('gift-wingmedal'));
    fireEvent.click(within(sheet).getByTestId('gift-send'));
    expect(within(sheet).getByTestId('gift-send-note').textContent).toBe('Getting the price…');
    api.gifts.offerHold = null;
    release();
    await waitFor(() => expect(api.gifts.sent).toHaveLength(2));
    // The server has the send a moment before the screen has its answer: wait for the note itself (it raced on a busy runner).
    await waitFor(() => expect(within(sheet).getByTestId('gift-send-note').textContent?.replace(/[\u2068\u2069]/g, '')).toBe('Sent Wingmedal to Kofi Boateng.'));
    // Everyone in the call sees the moment, never a value.
    api.room = { ...api.room!, gifts: [{ sendId: 'gsd_1', gift: 'wingmedal', from: 'usr_me', to: ['usr_x1'], room: false, at: new Date().toISOString() }] };
    // (Shown for the one prompt timing; read out through the shared announcer.)
    await waitFor(() => expect(document.getElementById('yh-announce')?.textContent).toBe('You sent Kofi Boateng Wingmedal'));
  });

  it('Block someone takes you out of the room at once', async () => {
    const api = await openGroup((a) => {
      a.goPeople = [kofi, ana];
    });
    fireEvent.click(await screen.findByTestId('group-choose-usr_x1'));
    fireEvent.click(screen.getByTestId('group-call-start'));
    await screen.findByTestId('group-call');
    (api.room!.people as { userId: string; state: string }[])[1]!.state = 'in';
    fireEvent.click(await screen.findByTestId('group-tile-usr_x1'));
    const sheet = await screen.findByTestId('group-person-sheet');
    fireEvent.click(within(sheet).getByTestId('group-person-block'));
    await waitFor(() => expect(screen.queryByTestId('group-call')).toBeNull());
    expect(api.roomActions.at(-1)).toEqual({ action: 'block', body: { target: 'usr_x1' } });
    expect((await screen.findByTestId('create-live-call-note')).textContent).toContain('Blocked');
  });

  it('a group call coming in says who is calling and how many others, and Answer joins it', async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.roomInvite = { roomId: 'rom_9', host: kofi, others: 3 };
    render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
    const sheet = await screen.findByTestId('go-incoming');
    expect(sheet.getAttribute('aria-label')).toBe('Kofi Boateng is calling you to a group call');
    expect(sheet.textContent).toContain('with 3 other people');
    fireEvent.click(screen.getByTestId('go-answer'));
    expect(await screen.findByTestId('group-call')).toBeTruthy();
    expect(api.roomActions[0]!.action).toBe('join');
    // A member never gets End for all.
    expect(screen.queryByTestId('group-end-all')).toBeNull();
  });
});

describe('equal pictures', () => {
  it('chooses the columns that give every picture the most room', async () => {
    const { gridColumns } = await import('../src/calls/GroupStage');
    expect(gridColumns(1, 360, 500)).toBe(1);
    expect(gridColumns(2, 360, 600)).toBe(1);
    expect(gridColumns(4, 360, 500)).toBe(2);
    expect(gridColumns(10, 360, 500)).toBe(3);
    expect(gridColumns(4, 1200, 500)).toBe(4);
  });
});
