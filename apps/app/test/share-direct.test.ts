/** Share Out, posting straight (L22, owner 2026-12-24): parts sent one by one, TikTok's choices passed, an early stop, and the sheet's honest paths. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Api, ApiResult } from '../src/api';
import { connectAccount, finished, postDirect } from '../src/share-direct';

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data });
const stub = (over: Partial<Api> = {}): Api & { sent: string[] } => {
  const sent: string[] = [];
  return {
    sent,
    get: async () => ok({}) as never,
    post: async () => ok({ url: 'https://www.tiktok.com/v2/auth/authorize/?state=s1' }) as never,
    put: async () => ok({}) as never,
    del: async () => ok({}) as never,
    upload: async (path: string) => {
      sent.push(path);
      return ok({ post: { id: `shp_${sent.length}` } }) as never;
    },
    ...over,
  };
};
const file = (n: string) => new File([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], n, { type: 'video/mp4' });

afterEach(() => vi.restoreAllMocks());

describe('posting straight to a platform', () => {
  it('sends each part with its number, the words and TikTok’s choices', async () => {
    const api = stub();
    const done: number[] = [];
    const r = await postDirect(api, { video: 'vid_1', destination: 'tiktok', files: [file('a.mp4'), file('b.mp4')], caption: 'Kente in Bonwire', tiktok: { privacy: 'SELF_ONLY', comments: true, duet: false, stitch: false } }, (k) => done.push(k));
    expect(r.every((x) => x.ok)).toBe(true);
    expect(done).toEqual([1, 2]);
    const q = new URL(api.sent[1]!, 'https://app.test').searchParams;
    expect(Object.fromEntries(q)).toMatchObject({ video: 'vid_1', destination: 'tiktok', part: '2', parts: '2', caption: 'Kente in Bonwire', privacy: 'SELF_ONLY', comments: '1', duet: '0', stitch: '0' });
  });

  it('stops at the first part refused, so nothing is posted half', async () => {
    const api = stub({ upload: async (path: string) => { api.sent.push(path); return { ok: false, status: 409, kind: 'refused', message: 'Connect TikTok first.' } as never; } });
    const r = await postDirect(api, { video: 'vid_1', destination: 'instagram-stories', files: [file('a.mp4'), file('b.mp4')], caption: '' });
    expect(r).toHaveLength(1);
    expect(api.sent).toHaveLength(1);
    expect(new URL(api.sent[0]!, 'https://app.test').searchParams.has('privacy')).toBe(false);
  });

  it('opens the sign-in window on the tap itself and sends it to the platform', async () => {
    const win = { location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(win as never);
    const r = await connectAccount(stub(), 'tiktok');
    expect(r.ok).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    expect(win.location.href).toContain('tiktok.com');
  });

  it('closes the window when the keys are not set up yet', async () => {
    const win = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(win as never);
    const r = await connectAccount(stub({ post: async () => ({ ok: false, status: 503, kind: 'server', message: 'Not set up yet' }) as never }), 'x');
    expect(r.ok).toBe(false);
    expect(win.close).toHaveBeenCalled();
  });

  it('knows which posts are still on their way', () => {
    const p = { id: 'shp_1', destination: 'tiktok', place: 'post', part: 1, parts: 1, link: null, problem: null };
    expect(finished({ ...p, state: 'processing' })).toBe(false);
    expect(['posted', 'failed', 'attention'].every((state) => finished({ ...p, state: state as never }))).toBe(true);
  });
});

describe('the Share out sheet', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'screens', 'Discover.tsx'), 'utf8');
  const sheet = src.slice(src.indexOf('export function ShareOutSheet('), src.indexOf('/** Save to phone from Your videos:'));
  it('posts straight only for your own videos, and keeps the share screen for everything else', () => {
    expect(sheet).toContain('const direct = own ? directFor(p) : null;');
    expect(sheet).toContain('const go = linked ?');
    expect(sheet).toContain('shareOut({');
    expect(sheet).toContain("w.t('share.direct.screenHint'");
  });
  it('waits for who can see it on TikTok, never choosing for the person', () => {
    expect(sheet).toContain("needs={[online(w, offline), (direct?.account === 'tiktok' && !privacy) && { say: w.t('need.seen')");
    expect(sheet).toContain('useState<string | null>(null)');
    expect(sheet).toContain("w.t('share.direct.chooseWho')");
  });
  it('never says YuhShi does not post for you once an account is connected', () => {
    expect(sheet).toContain("w.t(linked ? 'share.direct.markNote' : 'share.markNote')");
  });
});
