/**
 * YuhDrop in the app (open build list B8, B9; owner, 2026-12-23: option A; rule "yuhdrop"): each phone keeps only its
 * own person's recording, the starter is offered the drop, everyone else's clear picture leaves the phone only after
 * they say yes, Remove me forgets it, and a drop plays everyone's own picture in step.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@yuhshi/ui';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { DropHost } from '../src/calls/DropHost';
import { allKept, coverSize, forget, keep, keyOf, offsetMs, recordTypes, sendDropFile, type Kept } from '../src/calls/drop-record';
import { placeIn } from '../src/components/Drops';
import { CUT_SIZE, cutLengths, cutTiles } from '../src/calls/drop-cut';
import { peekCreateStart, requestCreate } from '../src/viewer-bus';
import { openDrop, openDropAsk } from '../src/drops';
import { fakeApi, fakeDevice } from './fakes';

afterEach(async () => {
  cleanup();
  for (const k of await allKept()) await forget(k.key);
});

async function withApp(ui: React.ReactNode, setup?: (api: ReturnType<typeof fakeApi>) => void, metered = false) {
  const api = fakeApi();
  api.signedIn = true;
  setup?.(api);
  const device = fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  if (metered) device.meteredData = () => true;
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

const recording = (over: Partial<Kept> = {}): Kept => ({
  key: keyOf('yuhgo', 'nwc_1'),
  kind: 'yuhgo',
  ref: 'nwc_1',
  clear: new Blob([new Uint8Array(3000)], { type: 'video/webm' }),
  cover: new Blob([new Uint8Array(400)], { type: 'video/webm' }),
  type: 'video/webm',
  atMs: 1200,
  seconds: 90,
  starter: true,
  keptAt: Date.now(),
  ...over,
});

const ask = { id: 'drp_9', code: 'q', kind: 'yuhgo', countries: ['GH', 'JP'], title: null, starter: { userId: 'usr_k', displayName: 'Kofi Boateng', username: 'kofi.b' }, still: null, seconds: 90, parts: 2, available: true, reason: null, you: { answer: 'asked', starter: false, call: 'nwc_1', clear: false, cover: false } };

describe('recording on this phone', () => {
  it('the blurred copy keeps the camera shape and is never over 240 on its long side', () => {
    expect(coverSize(1280, 720)).toEqual({ w: 240, h: 136 });
    expect(coverSize(720, 1280)).toEqual({ w: 136, h: 240 });
    expect(coverSize(160, 120)).toEqual({ w: 160, h: 120 });
    expect(Math.max(coverSize(0, 0).w, coverSize(0, 0).h)).toBeLessThanOrEqual(240);
  });

  it("lines a phone's recording up by the server's clock, never before the call's recording began", () => {
    const since = '2026-12-23T18:00:00.000Z';
    expect(offsetMs({ since, localStart: Date.parse(since) + 1500, skew: 0 })).toBe(1500);
    expect(offsetMs({ since, localStart: Date.parse(since) + 1500, skew: -500 })).toBe(1000);
    expect(offsetMs({ since, localStart: Date.parse(since) - 900, skew: 0 })).toBe(0);
  });

  it('records MP4 where the browser can, otherwise WebM, and nothing where it cannot', () => {
    expect(recordTypes((t) => t.startsWith('video/webm'))).toEqual({ clear: 'video/webm;codecs=vp9,opus', cover: 'video/webm;codecs=vp9' });
    expect(recordTypes((t) => t.startsWith('video/mp4'))!.clear).toBe('video/mp4;codecs=avc1.640028,mp4a.40.2');
    expect(recordTypes(() => false)).toBeNull();
  });

  it('a recording never dropped is forgotten after 30 days', async () => {
    await keep(recording({ keptAt: Date.now() - 31 * 86_400_000 }));
    await keep(recording({ key: keyOf('g-yuhgo', 'grm_1'), kind: 'g-yuhgo', ref: 'grm_1' }));
    expect((await allKept()).map((k) => k.key)).toEqual(['g-yuhgo:grm_1']);
  });

  it('sends a file in pieces with when it began, and stops at the first refusal', async () => {
    const sent: string[] = [];
    const api = {
      upload: vi.fn(async (path: string) => {
        sent.push(path);
        return path.includes('n=1') ? { ok: false as const, status: 422, kind: 'refused' as const, message: 'No' } : { ok: true as const, status: 200, data: { done: false } };
      }),
    } as never;
    const big = new Blob([new Uint8Array(3 * 8 * 1024 * 1024)]);
    const r = await sendDropFile(api, 'drp_1', 'clear', big, 700);
    expect(r.ok).toBe(false);
    expect(sent[0]).toMatch(/^\/v1\/drops\/drp_1\/files\/clear\?n=0&of=\d+&at=700$/);
    expect(sent.every((p) => !p.includes('n=2'))).toBe(true);
  });
});

describe('after the call', () => {
  it("offers its starter the drop; Drop it makes it and sends both of the starter's files", async () => {
    const asked: string[] = [];
    await keep(recording());
    await withApp(<DropHost />, (api) => {
      api.m2 = (method, path, body) => {
        asked.push(`${method} ${path.split('?')[0]}`);
        if (method === 'POST' && path === '/v1/drops') {
          expect(body).toEqual({ kind: 'yuhgo', ref: 'nwc_1', title: 'Cooking together', audience: 'keep-ups' });
          return [200, { id: 'drp_1', code: 'abc' }];
        }
        if (path.startsWith('/v1/drops/drp_1/files/')) return [200, { done: true }];
        if (path === '/v1/drops/asks') return [200, { drops: [] }];
        return null;
      };
    });
    await screen.findByTestId('drop-offer');
    fireEvent.change(screen.getByTestId('drop-title'), { target: { value: 'Cooking together' } });
    fireEvent.click(screen.getByTestId('drop-audience'));
    fireEvent.click(await screen.findByText('Keep ups only'));
    fireEvent.click(screen.getByTestId('drop-go'));
    await waitFor(() => expect(asked).toContain('POST /v1/drops/drp_1/files/clear'));
    expect(asked.indexOf('POST /v1/drops/drp_1/files/cover')).toBeLessThan(asked.indexOf('POST /v1/drops/drp_1/files/clear'));
    await waitFor(async () => expect(await allKept()).toEqual([]));
  });

  it('Not now forgets the recording; nothing is sent', async () => {
    const asked: string[] = [];
    await keep(recording());
    await withApp(<DropHost />, (api) => {
      api.m2 = (method, path) => {
        asked.push(`${method} ${path.split('?')[0]}`);
        return path.startsWith('/v1/drops/asks') ? [200, { drops: [] }] : null;
      };
    });
    fireEvent.click(await screen.findByTestId('drop-not-now'));
    await waitFor(async () => expect(await allKept()).toEqual([]));
    expect(asked.filter((a) => a.startsWith('POST'))).toEqual([]);
  });

  it('someone else in it sends the blurred copy at once; the clear one only after Show me clearly', async () => {
    const asked: string[] = [];
    await keep(recording({ starter: false }));
    await withApp(<DropHost />, (api) => {
      api.m2 = (method, path) => {
        asked.push(`${method} ${path.split('?')[0]}`);
        if (path === '/v1/drops/asks') return [200, { drops: [ask] }];
        if (path.startsWith('/v1/drops/drp_9/files/')) return [200, { done: true }];
        if (path === '/v1/drops/drp_9/yes') return [200, {}];
        return null;
      };
    });
    expect((await screen.findByTestId('drop-ask')).textContent).toContain('Kofi Boateng dropped your YuhGo');
    await waitFor(() => expect(asked).toContain('POST /v1/drops/drp_9/files/cover'));
    expect(asked).not.toContain('POST /v1/drops/drp_9/files/clear');
    fireEvent.click(screen.getByTestId('drop-yes'));
    await waitFor(() => expect(asked).toContain('POST /v1/drops/drp_9/yes'));
    expect(asked.indexOf('POST /v1/drops/drp_9/files/clear')).toBeLessThan(asked.indexOf('POST /v1/drops/drp_9/yes'));
  });

  it('after Later, its notice opens the question again; answered meanwhile, the drop itself opens', async () => {
    let open = true;
    await keep(recording({ starter: false }));
    await withApp(<DropHost />, (api) => {
      api.m2 = (_method, path) => (path === '/v1/drops/asks' ? [200, { drops: open ? [ask] : [] }] : path.startsWith('/v1/drops/drp_9/files/') ? [200, { done: true }] : null);
    });
    fireEvent.click(await screen.findByTestId('drop-later'));
    await waitFor(() => expect(screen.queryByTestId('drop-ask')).toBeNull());
    act(() => openDropAsk('drp_9'));
    expect(await screen.findByTestId('drop-ask')).toBeTruthy();
    fireEvent.click(screen.getByTestId('drop-later'));
    await waitFor(() => expect(screen.queryByTestId('drop-ask')).toBeNull());
    open = false;
    act(() => openDropAsk('drp_9'));
    expect(await screen.findByTestId('drop-player')).toBeTruthy();
  });

  it('on mobile data it asks before sending anything', async () => {
    const asked: string[] = [];
    await keep(recording({ starter: false }));
    await withApp(
      <DropHost />,
      (api) => {
        api.m2 = (method, path) => {
          asked.push(`${method} ${path.split('?')[0]}`);
          if (path === '/v1/drops/asks') return [200, { drops: [ask] }];
          if (path.startsWith('/v1/drops/drp_9/files/')) return [200, { done: true }];
          return null;
        };
      },
      true,
    );
    await screen.findByTestId('drop-metered');
    expect(asked.some((a) => a.includes('/files/'))).toBe(false);
    fireEvent.click(screen.getByTestId('drop-send-now'));
    await waitFor(() => expect(asked).toContain('POST /v1/drops/drp_9/files/cover'));
  });

  it('Remove me tells YuhShi and forgets the recording on this phone; a phone without it can only remove', async () => {
    const asked: string[] = [];
    await withApp(<DropHost />, (api) => {
      api.m2 = (method, path) => {
        asked.push(`${method} ${path.split('?')[0]}`);
        if (path === '/v1/drops/asks') return [200, { drops: [ask] }];
        if (path === '/v1/drops/drp_9/remove-me') return [200, {}];
        return null;
      };
    });
    await screen.findByTestId('drop-ask');
    expect(screen.queryByTestId('drop-yes')).toBeNull();
    fireEvent.click(screen.getByTestId('drop-remove-me'));
    await waitFor(() => expect(asked).toContain('POST /v1/drops/drp_9/remove-me'));
  });
});

describe('watching a drop', () => {
  it("each picture follows the drop's clock from when its phone began", () => {
    const p = { offsetMs: 2000, seconds: 10 };
    expect(placeIn(p, 1)).toEqual({ state: 'before' });
    expect(placeIn(p, 5)).toEqual({ state: 'at', at: 3 });
    expect(placeIn(p, 13)).toEqual({ state: 'after' });
  });

  it('opens from anywhere and shows who is blurred; a withdrawn drop says only that', async () => {
    await withApp(<DropHost />, (api) => {
      api.m2 = (method, path) => {
        if (path === '/v1/drops/asks') return [200, { drops: [] }];
        if (path === '/v1/drops/drp_5') return [200, { ...ask, id: 'drp_5', title: 'Kente weaving', you: { answer: 'starter', starter: true, call: 'nwc_1', clear: true, cover: true } }];
        if (path === '/v1/drops/drp_5/plan')
          return [200, { seconds: 90, people: [{ userId: 'usr_1', displayName: 'Ama Mensah', username: 'ama', country: 'GH', clear: true, heard: true, offsetMs: 0, seconds: 90, file: '/v1/drops/drp_5/people/usr_1/file' }, { userId: 'usr_k', displayName: 'Kofi Boateng', username: 'kofi.b', country: 'JP', clear: false, heard: false, offsetMs: 1500, seconds: 88, file: '/v1/drops/drp_5/people/usr_k/file' }] }];
        if (path === '/v1/drops/drp_6' || path === '/v1/drops/drp_6/plan') return [410, { message: 'This YuhDrop was withdrawn.' }];
        return null;
      };
    });
    openDrop('drp_5');
    await screen.findByTestId('drop-player');
    expect((await screen.findByTestId('drop-tile-1')).getAttribute('aria-label')).toBe('Blurred until Kofi Boateng says yes');
    expect(screen.getByTestId('drop-withdraw')).toBeTruthy();
    expect(screen.queryByTestId('drop-player-remove-me')).toBeNull();
    fireEvent.click(screen.getByTestId('drop-close'));
    openDrop('drp_6');
    expect(await screen.findByTestId('drop-gone-withdrawn')).toBeTruthy();
  });

  it('a cut is as long as its kind allows and never past the drop; everyone fits the upright picture', () => {
    expect(cutLengths('glints', 0, 600)).toEqual([15, 30, 60, 180]);
    expect(cutLengths('yarns', 0, 600)).toEqual([15, 30, 60, 300]);
    expect(cutLengths('glints', 580, 600)).toEqual([15]);
    expect(cutLengths('glints', 597, 600)).toEqual([]);
    for (const n of [1, 2, 3, 4, 10]) {
      for (const b of cutTiles(n)) {
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w).toBeLessThanOrEqual(CUT_SIZE.w + 0.5);
        expect(b.y + b.h).toBeLessThanOrEqual(CUT_SIZE.h + 0.5);
      }
    }
  });

  it('Cut is there only for people shown clearly, and says so honestly where the browser cannot make one', async () => {
    const people = { seconds: 90, people: [{ userId: 'usr_1', displayName: 'Ama Mensah', username: 'ama', country: 'GH', clear: true, heard: true, offsetMs: 0, seconds: 90, file: '/f1' }] };
    await withApp(<DropHost />, (api) => {
      api.m2 = (method, path) => {
        if (path === '/v1/drops/asks') return [200, { drops: [] }];
        if (path === '/v1/drops/drp_7') return [200, { ...ask, id: 'drp_7', you: { answer: 'yes', starter: false, call: 'nwc_1', clear: true, cover: true } }];
        if (path === '/v1/drops/drp_8') return [200, { ...ask, id: 'drp_8' }];
        if (path === '/v1/drops/drp_7/plan' || path === '/v1/drops/drp_8/plan') return [200, people];
        return null;
      };
    });
    openDrop('drp_8');
    await screen.findByTestId('drop-tile-0');
    expect(screen.queryByTestId('drop-cut')).toBeNull();
    fireEvent.click(screen.getByTestId('drop-close'));
    openDrop('drp_7');
    fireEvent.click(await screen.findByTestId('drop-cut'));
    expect(await screen.findByTestId('drop-cut-cant')).toBeTruthy();
  });

  it('a prepared cut opens ＋ straight on YuhStudio\'s screen', () => {
    requestCreate('glints', null, null, { post: true });
    expect(peekCreateStart().post).toBe(true);
    requestCreate('glints');
    expect(peekCreateStart().post).toBeUndefined();
  });
});
