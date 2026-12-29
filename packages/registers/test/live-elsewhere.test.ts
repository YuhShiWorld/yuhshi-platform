/** Also live on (registers/live-elsewhere.v1.json). */
import { describe, expect, it } from 'vitest';
import { hostOf, liveAddressesFor, liveAddressKinds, liveElsewhere as L, readOutside, streamServerProblem, streamUrl } from '../src/live-elsewhere';

describe('also live on', () => {
  it('takes only stream addresses, and joins the key to them the way recorders want it', () => {
    expect(streamServerProblem('rtmp://live.twitch.tv/app')).toBeNull();
    expect(streamServerProblem(' rtmps://live-upload.instagram.com:443/rtmp/ ')).toBeNull();
    expect([streamServerProblem(''), streamServerProblem('https://a.com'), streamServerProblem('rtmp://localhost/app'), streamServerProblem('rtmp://a b.com')]).toEqual(['empty', 'scheme', 'address', 'address']);
    expect(streamUrl('rtmps://live-upload.instagram.com:443/rtmp/', ' /key ')).toBe('rtmps://live-upload.instagram.com:443/rtmp/key');
    expect(hostOf('rtmps://A.rtmps.YouTube.com/live2/{x}')).toBe('a.rtmps.youtube.com');
    for (const k of liveAddressKinds) if (k.server) expect(streamServerProblem(k.server)).toBeNull();
  });
  it('shows nobody when the note is missing or broken', () => {
    expect([readOutside(null), readOutside(''), readOutside('{'), readOutside('{"other":1}'), readOutside('{"outside":{"shown":"all"}}')]).toEqual([null, null, null, null, null]);
    expect(readOutside('{"outside":{"shown":["a",2],"username":"ama","countries":["GH","x"]}}')).toEqual({ shown: ['a'], username: 'ama', countries: ['GH'], closing: false });
  });
  it('offers a platform only where it is open', () => {
    expect(liveAddressesFor('IN').some((k) => k.id === 'tiktok')).toBe(false);
    expect(liveAddressesFor('CM').some((k) => k.id === 'tiktok')).toBe(true);
    expect(L.closingSeconds).toBeGreaterThan(3);
  });
});
