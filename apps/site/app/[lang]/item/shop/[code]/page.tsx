import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ORIGIN, siteFolder } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import { EventCard } from '../../../../../components/Events';
import { About, LearnCard, PAGE } from '../../../../../components/Learn';
import page from '../../../../../components/learn.module.css';
import { PublicPage } from '../../../../../components/PublicPage';
import { ShopCardView } from '../../../../../components/Shop';
import { jsonLd } from '../../../../../lib/learn';
import { itemMetadata } from '../../../../../lib/learn-meta';
import { sellerShop, sellerThings } from '../../../../../lib/seller';
import { inApp, makerName } from '../../../../../lib/shop';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, code } = await params;
  const r = isCode(code) ? await sellerShop(code) : null;
  const s = r?.data?.private ? undefined : r?.data?.shop;
  return itemMetadata({ lang, what: 'shop on YuhShi', item: r?.data ?? null, about: s ? s.line || s.about : null, by: s ? makerName(s.by) : null, picture: null });
}

/** One shop (yuhshi.com/shop/{name}-{code}; registers/shops.v1.json onSite). */
export default async function ShopPage({ params }: Props) {
  const { lang, code } = await params;
  if (!isCode(code)) notFound();
  const r = await sellerShop(code);
  if (r && r.status !== 200 && r.status < 500) notFound();
  const s = r?.data?.shop;
  if (!s || r?.data?.private)
    return (
      <PublicPage pageId="yuhmarket" className={PAGE} lang={lang} title="A shop on YuhShi">
        <div className={page.page}>
          <p className="notice" role="status">{r?.data ? 'This shop isn’t open to everyone right now.' : 'This shop can’t be reached right now. Try again in a moment.'}</p>
          <p><a href={`${siteFolder(lang)}/market`}>See YuhMarket</a></p>
        </div>
      </PublicPage>
    );
  const t = await sellerThings(code);
  const country = s.by?.country ? new Intl.DisplayNames([lang], { type: 'region', fallback: 'code' }).of(s.by.country) : null;
  const part = (title: string, list: Array<[string, ReactNode]>) =>
    list.length ? (
      <section className={page.page} key={title}>
        <h2>{title}</h2>
        <ul className={page.cards}>{list.map(([k, card]) => <li key={k}>{card}</li>)}</ul>
      </section>
    ) : null;
  const things = [
    part('Digital things to get', (t.market ?? []).map((x) => [x.code, <ShopCardView key={x.code} kind="market" x={x} lang={lang} />])),
    part('Apps', (t.app ?? []).map((x) => [x.code, <ShopCardView key={x.code} kind="app" x={x} lang={lang} />])),
    part('Services', (t.work ?? []).map((x) => [x.code, <ShopCardView key={x.code} kind="work" x={x} lang={lang} />])),
    part('Courses', (t.courses ?? []).map((x) => [x.code, <LearnCard key={x.code} x={x} lang={lang} />])),
    part('Events', (t.events ?? []).map((e) => [e.id, <EventCard key={e.id} e={e} lang={lang} />])),
  ].filter(Boolean);
  const missing = Object.values(t).some((x) => x === null);
  return (
    <PublicPage pageId="yuhmarket" className={PAGE} lang={lang} title={s.name} inside>
      <div className={page.page}>
        <div className={`${page.group} ${page.links}`}>
          {s.line ? <p className="lead" dir="auto">{s.line}</p> : null}
          <p>Shop by {s.by?.username ? <a href={`/@${s.by.username}`}><bdi>{makerName(s.by)}</bdi></a> : <bdi>{makerName(s.by)}</bdi>}{country ? ` · ${country}` : ''}</p>
        </div>
        <div className={page.group}>
          <a className="button primary" href={`${inApp('market').replace(/\/market$/, '/market/shop')}?id=${code}`}>Open in YuhShi</a>
          <p className="blog-meta">YuhShi shows the price where you live before you buy anything. There may be more in the shop there.</p>
        </div>
        <About text={s.about} />
        {things.length ? things : missing ? null : <p className="notice">Nothing here yet. People choose what shows on yuhshi.com.</p>}
        {missing ? <p className="notice" role="status">Some of this shop can’t be reached right now. Try again in a moment.</p> : null}
        <p><a href={`${siteFolder(lang)}/market`}>See YuhMarket</a></p>
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ '@context': 'https://schema.org', '@type': 'OnlineStore', name: s.name, description: s.line || s.about || undefined, url: `${ORIGIN}${siteFolder(lang)}${r!.data!.canonical}`, founder: { '@type': 'Person', name: makerName(s.by) } })} />
      </div>
    </PublicPage>
  );
}
