/** Who made this Android phone, as far as the browser tells; worked out on the device and never sent (NOTICE 115). */
import { makerOf, type Maker } from '@yuhshi/registers/notice';

type Told = { android: boolean; maker: Maker | null; /** What has to stay awake for alerts to come: the browser. Null: it isn't known by name. */ app: string | null };
export async function phoneHere(): Promise<Told> {
  const fixed = (globalThis as { __yuhPhone?: Told }).__yuhPhone;
  if (fixed) return fixed;
  if (typeof navigator === 'undefined' || !/Android/.test(navigator.userAgent)) return { android: false, maker: null, app: null };
  const ua = navigator.userAgent;
  const data = (navigator as { userAgentData?: { getHighEntropyValues?: (x: string[]) => Promise<{ model?: string }> } }).userAgentData;
  const model = await data?.getHighEntropyValues?.(['model']).then((x) => x.model, () => '');
  const app = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox/.test(ua) ? 'Firefox' : /EdgA/.test(ua) ? 'Edge' : /OPR/.test(ua) ? 'Opera' : /Chrome/.test(ua) ? 'Chrome' : null;
  return { android: true, maker: makerOf(model || (/Android[^;)]*; ([^;)]+)/.exec(ua)?.[1] ?? '')), app };
}
