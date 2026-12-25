/** NOTICE 55 to 57: whose steps are shown, and that every way has its steps in every language written so far. */
import { describe, expect, it } from 'vitest';
import { fixFor, fixPictures, notice as N, type BlockedWay, type NotSeenWay } from '../src/notice';

const UA = {
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0',
  safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  samsung: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
};
describe('whose steps', () => {
  it('are for this browser and this device', () => {
    expect(fixFor(UA.chrome)).toEqual({ blocked: 'chrome', notSeen: 'windows' });
    expect(fixFor(UA.edge)).toEqual({ blocked: 'edge', notSeen: 'windows' });
    expect(fixFor(UA.firefox)).toEqual({ blocked: 'firefox', notSeen: 'computer' });
    expect(fixFor(UA.safari)).toEqual({ blocked: 'safari', notSeen: 'mac' });
    expect(fixFor(UA.safari, 5)).toEqual({ blocked: 'ios', notSeen: 'ios' });
    expect(fixFor(UA.iphone, 5)).toEqual({ blocked: 'ios', notSeen: 'ios' });
    expect(fixFor(UA.samsung, 5)).toEqual({ blocked: 'samsung', notSeen: 'android' });
    expect(fixFor(UA.android, 5)).toEqual({ blocked: 'android-chrome', notSeen: 'android' });
    expect(fixFor(UA.androidFirefox, 5)).toEqual({ blocked: 'android-firefox', notSeen: 'android' });
    expect(fixFor('something new')).toEqual({ blocked: 'other', notSeen: 'computer' });
  });
  it('have three small pictures each, all of a kind that is drawn', () => {
    for (const kind of ['blocked', 'notSeen'] as const)
      for (const way of Object.keys(N.health[kind]) as (BlockedWay | NotSeenWay)[]) {
        const p = fixPictures(kind, way);
        expect(p, way).toHaveLength(3);
        for (const x of p) expect(N.health.pictures).toContain(x);
      }
  });
});
