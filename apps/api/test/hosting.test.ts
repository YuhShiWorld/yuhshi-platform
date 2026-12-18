/** Google Cloud hosting (registers/hosting.v1.json; rule 47): staging finds its own room server in the vault. */
import { describe, expect, it } from 'vitest';
import { MemoryVault } from '@yuhshi/providers';
import { calls } from '@yuhshi/registers/calls';
import { roomServer } from '../src/modules/rooms';
import type { AppContext } from '../src/server';

const ctxFor = (environment: 'test' | 'live', vault: MemoryVault) => ({ environment, vault }) as unknown as AppContext;

describe('hosting', () => {
  it('staging uses the room server deploy.sh names in the vault; live always the register', async () => {
    const vault = new MemoryVault();
    expect((await roomServer(ctxFor('test', vault)))?.url).toBe(calls.gyuhgo.server.url);
    await vault.put('rooms/test/url', 'wss://rooms.staging.yuhshi.com');
    expect((await roomServer(ctxFor('test', vault)))?.url).toBe('wss://rooms.staging.yuhshi.com');
    // Live needs its keys in the vault and never reads a url from it.
    expect(await roomServer(ctxFor('live', vault))).toBeNull();
    await vault.put('rooms/live/key', 'k');
    await vault.put('rooms/live/secret', 's');
    await vault.put('rooms/live/url', 'wss://elsewhere.example');
    expect((await roomServer(ctxFor('live', vault)))?.url).toBe(calls.gyuhgo.server.url);
  });
});
