import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { words, type WordKey } from '@yuhshi/i18n';
import { formatMoney, href, ORIGIN } from '@yuhshi/registers';
import { ads as R, byKinds, topicWord, type AdReport, type ByKind } from '@yuhshi/registers/ads';
import { isCode } from '@yuhshi/registers/links';
import { ItemFrame } from '../../../../components/ItemFrame';
import page from '../../../../components/learn.module.css';
import styles from '../../../../components/ad-report.module.css';
import { languageName } from '../../../../components/Learn';
import { PrintButton } from '../../../../components/PrintButton';
import { away, publicFetch } from '../../../../lib/addresses';
import { formatWord, placeWords } from '../../../../lib/ads';
import { saidCard } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };

const DESCRIPTION = 'What an ad on YuhShi brought, in totals.';
export const metadata: Metadata = { metadataBase: new URL(ORIGIN), title: 'YuhAds report', description: DESCRIPTION, robots: { index: false, follow: false }, referrer: 'no-referrer', openGraph: { title: 'YuhAds report', description: DESCRIPTION, images: saidCard('ad-report') } };

/** yuhshi.com/ad-report/{code} (registers/ads.v1.json results.report): totals as they were, while the link works. */
export default async function AdReportPage({ params }: Props) {
  const { lang, code } = await params;
  const r = isCode(code) ? await publicFetch<{ report?: AdReport; until?: string }>(`/v1/public/ad-reports/${code}`) : { status: 404, data: null };
  const x = r?.data?.report;
  if (!x) {
    const off = away(r);
    return (
      <ItemFrame lang={lang} title={off ? 'We can’t show this right now' : 'No report shows here'}>
        <div className={page.page}>
          <p>{off ? 'YuhShi can’t answer at the moment. Please open this page again in a few minutes.' : 'The address may be mistyped, or the link has ended. Ask whoever sent it for a new one.'}</p>
          <p className="links"><a href={href('yuhads', lang)}>YuhAds library</a></p>
        </div>
      </ItemFrame>
    );
  }
  const w = words(lang);
  const f = x.facts;
  const day = (d: string) => w.date(d.length === 10 ? `${d}T12:00:00.000Z` : d, { dateStyle: 'long', timeZone: 'UTC' });
  const hour = (h: number) => w.date(`2026-01-01T${String(h % 24).padStart(2, '0')}:00:00.000Z`, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  const n = (v: number | null) => (v === null ? w.t('ads.few', { n: w.number(R.few) }) : w.number(v));
  const share = (v: number) => w.number(v, { style: 'percent', maximumFractionDigits: 0 });
  const name = (kind: ByKind, key: string): string =>
    kind === 'place' ? (placeWords([key])[0] ?? w.t('ads.mineSaved')) : kind === 'country' ? w.country(key) : kind === 'language' ? (languageName(key, lang) ?? key) : kind === 'device' ? w.t(`ads.device.${key}` as WordKey)
      : kind === 'hour' ? w.t('ads.see.hours', { from: hour(Number(key)), to: hour(Number(key) + R.results.by.hourBlock) }) : topicWord(x.format, key) ? w.t(topicWord(x.format, key) as WordKey) : `#${key}`;
  const seen = (v: { views: number; clicks: number }) => `${w.tn('ads.views', v.views, { count: w.number(v.views) })} · ${w.tn('ads.taps', v.clicks, { count: w.number(v.clicks) })}`;
  const facts: Array<[string, string]> = [
    [w.t('ads.viewsWord'), n(f.views)], [w.t('ads.clicks'), n(f.clicks)], ...(f.watched === null ? [] : [[w.t('ads.r.watched'), n(f.watched)] as [string, string]]),
    ...((['done', 'leads', 'messages', 'installs'] as const).filter((k) => f[k] !== null).map((k) => [w.t(k === 'done' ? 'ads.finished' : `ads.r.${k}`), n(f[k])] as [string, string])),
    ...(f.has.map((k) => [w.t(`ads.r.${k}`), n(f[k])] as [string, string])), ...(f.returned === 0 ? [] : [[w.t('ads.see.returned'), n(f.returned)] as [string, string]]),
    ...(f.offer ? [[`${w.t('ads.see.offer')} (${f.offer.code})`, n(f.offer.count)] as [string, string]] : []), [w.t('ads.spent'), formatMoney(f.spentCents, 'USD', w.lang as never)],
  ];
  return (
    <ItemFrame lang={lang} title={x.name}>
      <div className={page.page}>
        <p><strong><bdi>{x.business}</bdi></strong> · {formatWord(x.format)} · {x.from === x.to ? day(x.to) : w.t('ads.see.range', { from: day(x.from), to: day(x.to) })}</p>
        <Table label="Totals" rows={facts} />
        {f.video ? <><h2>{w.t('ads.see.video')}</h2><Table label={w.t('ads.see.video')} rows={f.video.map((v, i) => [w.t(`ads.see.v.${i}` as WordKey), `${n(v)} · ${share(f.video![0] ? v / f.video![0]! : 0)}`])} /></> : null}
        {byKinds.map((k) => {
          const b = x.by[k];
          const title = w.t(`ads.see.by.${k}` as WordKey);
          return b ? <div key={k} className={page.group}><h2>{title}</h2><Table label={title} rows={[...b.rows.map((v) => [<bdi key="n">{name(k, v.key)}</bdi>, seen(v)] as [ReactNode, string]), ...(b.others ? [[w.t('ads.see.others'), seen(b.others)] as [string, string]] : [])]} /></div> : null;
        })}
        <p>{w.t('ads.r.salesHint', { days: w.number(x.salesDays), back: w.number(x.returnDays) })} {w.t('ads.see.othersHint', { n: w.number(R.few) })}{f.offer ? ' Orders with the code were counted by the business itself.' : ''}</p>
        <p>YuhShi made this report on {day(x.madeAt)}, and it hasn’t changed since. The link works until {day(r!.data!.until!)}.</p>
        <PrintButton />
      </div>
    </ItemFrame>
  );
}

function Table({ label, rows }: { label: string; rows: ReadonlyArray<readonly [ReactNode, string]> }) {
  return (
    <dl className={styles.table} data-part="card" aria-label={label}>
      {rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}
