/** Opened inside another app, and phones that stop apps to save battery (registers/notice.v1.json inside and phones). */
import { describe, expect, it } from 'vitest';
import { insideApp, insideName, maker, makerOf, MAKERS } from '../src/notice';

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const DROID = 'Mozilla/5.0 (Linux; Android 15; TECNO CL8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/142.0.0.0 Mobile Safari/537.36';
describe('inside another app', () => {
  it('knows the apps people open links in, and one it has no name for', () => {
    const said = [`${IOS} Mobile/15E148 Instagram 405.0`, `${IOS} Mobile/15E148 [FBAN/FBIOS;FBAV/530.0]`, `${DROID} [FB_IAB/FB4A;FBAV/530.0]`, `${DROID} [FB_IAB/Messenger;FBAV/530.0]`, `${DROID} trill_400 AppName/trill BytedanceWebview/d8a21c6`, `${IOS} Mobile/15E148 Barcelona 405.0`, `${IOS} Mobile/15E148 MicroMessenger/8.0`, DROID, `${IOS} Mobile/15E148`].map(insideApp);
    expect(said).toEqual(['instagram', 'facebook', 'facebook', 'messenger', 'tiktok', 'threads', 'wechat', 'other', 'other']);
    expect([insideName('tiktok'), insideName('other')]).toEqual(['TikTok', null]);
  });
  it('never takes a browser for one', () => {
    for (const ua of [
      `${IOS} Version/26.1 Mobile/15E148 Safari/604.1`, `${IOS} CriOS/142.0 Mobile/15E148 Safari/604.1`, `${IOS} FxiOS/145.0 Mobile/15E148 Safari/605.1.15`,
      DROID.replace('; wv', '').replace('Version/4.0 ', ''), `${DROID.replace('; wv', '').replace('Version/4.0 ', '')} EdgA/142.0`, 'Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0',
      'Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 OPR/120.0',
    ]) expect(insideApp(ua), ua).toBeNull();
  });
});
describe('who made the phone', () => {
  it('is known from a name or a model, and otherwise not guessed', () => {
    const said = ['TECNO CL8', 'Infinix X6871', 'itel S685LN', 'Redmi Note 14 Pro', '24116RACCG', 'M2101K6G', 'SM-S928B', 'samsung samsung SM-A155F', 'HONOR 400', 'ELN-L29', 'CPH2689', 'RMX3999', 'OnePlus 13', 'V2430', 'Pixel 9', 'moto g85 5G', 'Nokia G42', 'K', ''].map(makerOf);
    expect(said).toEqual(['tecno', 'tecno', 'tecno', 'xiaomi', 'xiaomi', 'xiaomi', 'samsung', 'samsung', 'huawei', 'huawei', 'oppo', 'oppo', 'oppo', 'vivo', null, null, null, null, null]);
  });
  it('has two steps each', () => {
    for (const m of MAKERS) expect(maker(m).steps).toHaveLength(2);
    expect(MAKERS.at(-1)).toBe('other');
  });
});
