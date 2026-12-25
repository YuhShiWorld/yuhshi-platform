/** An answer that breaks off on the way is never taken for an empty one (weak connections). */
import { describe, expect, it } from 'vitest';
import { createApi } from '../src/api';

const api = (answer: () => Response) => createApi({ base: '', token: () => null, fetch: (async () => answer()) as typeof fetch });
const cut = () => new Response(new ReadableStream({ start: (c) => { c.enqueue(new TextEncoder().encode('{"ok":true,"se')); c.error(new Error('gone')); } }), { status: 200 });

describe('answers', () => {
  it('one that broke off is no answer', async () => {
    expect(await api(cut).get('/v1/videos/sets')).toMatchObject({ ok: false, kind: 'offline' });
  });
  it('a page that is not YuhShi’s own answer is no answer either', async () => {
    expect(await api(() => new Response('<html>Sign in to the Wi-Fi</html>', { status: 200 })).get('/v1/passport')).toMatchObject({ ok: false, kind: 'server' });
  });
  it('an empty answer to a change is fine', async () => {
    expect(await api(() => new Response(null, { status: 204 })).post('/v1/x')).toMatchObject({ ok: true });
  });
});
