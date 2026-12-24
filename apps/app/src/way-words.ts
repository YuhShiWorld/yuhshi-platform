import type { useApp } from './context';
import type { PayWay } from './pay';
import { isolate } from './text-breaks';

type W = ReturnType<typeof useApp>['w'];
/** "Visa ending in 4242", or plain words when the partner didn't say which card it is. */
export const wayWords = (w: W, x: Pick<PayWay, 'brand' | 'last4'>): string =>
  x.last4 ? w.t('paying.ending', { brand: isolate(x.brand ?? w.t('paying.card')), last4: isolate(x.last4) }) : isolate(x.brand ?? w.t('paying.kept'));
/** "2030-04" as a month in the reader's language. */
export const monthWords = (w: W, month: string): string => new Intl.DateTimeFormat(w.lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T00:00:00Z`));
