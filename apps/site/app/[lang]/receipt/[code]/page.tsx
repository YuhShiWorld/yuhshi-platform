import type { Metadata } from 'next';
import { words } from '@yuhshi/i18n';
import { formatMoney, href, ORIGIN } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import { ItemFrame } from '../../../../components/ItemFrame';
import styles from '../../../../components/receipt.module.css';
import page from '../../../../components/learn.module.css';
import { PrintButton } from '../../../../components/PrintButton';
import { away, publicFetch } from '../../../../lib/addresses';
import { saidCard } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };
type Item = { orderId: string; title: string; qty: number; option: string | null; amountMinor: number; taxMinor: number; back: boolean; seller: { username: string | null; displayName: string | null } | null };
type Receipt = { at: string; until: string; currency: string; test: boolean; amountMinor: number; backMinor: number; items: Item[] };

/** Nothing of the receipt is in what a chat shows of the address: only that it is one. */
export const metadata: Metadata = { metadataBase: new URL(ORIGIN), title: 'YuhShi receipt', description: 'A receipt from YuhShi.', robots: { index: false, follow: false }, referrer: 'no-referrer', openGraph: { title: 'YuhShi receipt', description: 'A receipt from YuhShi.', images: saidCard('receipt') } };

/** The order's number in groups of four, as in the app. */
const orderNumber = (id: string) => (id.replace(/^ord_/, '').match(/.{1,4}/g) ?? []).join(' ');

/** pay.yuhshi.com/r/{code} (registers/billing.v1.json receipts.link): what was paid for, to whom, how much and when. Never who bought it. */
export default async function ReceiptPage({ params }: Props) {
  const { lang, code } = await params;
  const r = isCode(code) ? await publicFetch<{ receipt?: Receipt }>(`/v1/public/receipts/${code}`) : { status: 404, data: null };
  const x = r?.data?.receipt;
  const about = `${ORIGIN}${href('yuhmpay', lang)}`;
  if (!x) {
    return (
      <ItemFrame lang={lang} title={away(r) ? 'We can’t show this right now' : 'No receipt shows here'}>
        <div className={page.page}>
          <p>{away(r) ? 'YuhShi can’t answer at the moment. Please open this page again in a few minutes.' : 'The address may be mistyped, it may have ended, or the person who shared it has stopped.'}</p>
          <p className="links"><a href={about}>How paying works</a></p>
        </div>
      </ItemFrame>
    );
  }
  const w = words(lang);
  const money = (minor: number) => <bdi>{minor ? formatMoney(minor, x.currency, lang as never) : w.t('receipts.free')}</bdi>;
  const day = (d: string) => w.date(d, { dateStyle: 'long', timeZone: 'UTC' });
  return (
    <ItemFrame lang={lang} title="A receipt from YuhShi">
      <div className={page.page}>
        {x.test ? <p className="notice">{w.t('receipts.test')}</p> : null}
        <div className={styles.paper} data-part="card">
          <p className={styles.quiet}>{day(x.at)}</p>
          <ul className={styles.items}>
            {x.items.map((i) => {
              const by = i.seller?.displayName ?? (i.seller?.username ? `@${i.seller.username}` : null);
              return (
                <li key={i.orderId}>
                  <span className={styles.what}>
                    <strong><bdi>{i.title}</bdi>{i.qty > 1 ? ` × ${w.number(i.qty)}` : ''}</strong>
                    {by ? <span>{w.t('cart.by', { name: `\u2068${by}\u2069` })}</span> : null}
                    {i.option ? <bdi>{i.option}</bdi> : null}
                    {i.back ? <span>{w.t('receipts.back')}</span> : null}
                    {i.taxMinor ? <span>{w.t('receipts.tax', { price: formatMoney(i.taxMinor, x.currency, lang as never) })}</span> : null}
                    <span>{w.t('receipts.order', { id: `\u2066${orderNumber(i.orderId)}\u2069` })}</span>
                  </span>
                  <span>{money(i.amountMinor)}</span>
                </li>
              );
            })}
          </ul>
          <p className={styles.total}><strong>{w.t('receipts.paid')}</strong><strong>{money(x.amountMinor)}</strong></p>
          {x.backMinor ? <p className={styles.total}><strong>{w.t('receipts.back')}</strong><strong>{money(x.backMinor)}</strong></p> : null}
        </div>
        <p>The person who paid shared this page. It doesn’t say who they are, and it closes on {day(x.until)}.</p>
        <div className={page.group}>
          <PrintButton />
          <p className={page.links}><a href={about}>How paying works</a></p>
        </div>
      </div>
    </ItemFrame>
  );
}
