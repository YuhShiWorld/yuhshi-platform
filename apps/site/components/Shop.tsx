import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import { notFound } from 'next/navigation';
import { jsonLd } from '../lib/learn';
import { categoryLabel, inApp, makerName, pictureOf, shopItem, SHOPS, tabsFor, USES, type ShopCard, type ShopKind, type Tab, type Thing } from '../lib/shop';
import { About, PAGE } from './Learn';
import page from './learn.module.css';
import { PublicPage } from './PublicPage';
import s from './shop.module.css';

const names = (codes: string[], lang: string) => {
  const say = new Intl.DisplayNames([lang], { type: 'language', fallback: 'code' });
  return codes.map((c) => {
    try {
      return say.of(c) ?? c;
    } catch {
      return c;
    }
  });
};
const country = (code: string, lang: string) => new Intl.DisplayNames([lang], { type: 'region', fallback: 'code' }).of(code) ?? code;
/** What it is, whether it is free, and nothing about how many people have it. */
const facts = (kind: ShopKind, x: ShopCard) => [categoryLabel(kind, x.category), x.free === null ? null : x.free ? 'Free' : 'Paid'].filter(Boolean).join(' · ');

export function ShopCardView({ kind, x, lang }: { kind: ShopKind; x: ShopCard; lang: string }) {
  return (
    <article className="blog-card" data-part="card">
      {kind === 'app' && x.icon ? <img className={s.icon} src={pictureOf(kind, x.code, x.icon)} alt="" loading="lazy" decoding="async" /> : null}
      {kind !== 'app' && x.picture ? <img className={s.cover} src={pictureOf(kind, x.code, x.picture)} alt="" loading="lazy" decoding="async" /> : null}
      <h3><a href={`${siteFolder(lang)}${x.path}`} dir="auto">{x.title}</a></h3>
      {x.line ? <p dir="auto">{x.line}</p> : null}
      <p className="blog-meta">{facts(kind, x)}</p>
      <p className="blog-meta">By <bdi>{makerName(x.by)}</bdi></p>
    </article>
  );
}

const Chips = ({ label, all, tabs, chosen }: { label: string; all: string; tabs: Tab[]; chosen?: string }) => (
  <nav aria-label={label}>
    <ul className="blog-chips">
      <li><a href={all} aria-current={chosen ? undefined : 'page'}>All</a></li>
      {tabs.map((t) => <li key={t.id}><a href={t.href} aria-current={chosen === t.id ? 'page' : undefined}>{t.label}</a></li>)}
    </ul>
  </nav>
);

/** yuhshi.com/market, /apps and /work: what people chose to show here, by kind. */
export function ShopList({ kind, lang, list, title, chosen, shelf }: { kind: ShopKind; lang: string; list: ShopCard[] | null; title?: string; chosen?: string; shelf?: { all: string; tabs: Tab[]; chosen?: string } }) {
  const t = SHOPS[kind];
  return (
      <div className={page.page}>
        <p className="lead">{t.lead}</p>
        <Chips label="Kinds" all={`${siteFolder(lang)}${t.base}`} tabs={tabsFor(kind, lang)} chosen={chosen} />
        {shelf && shelf.tabs.length > 1 ? <Chips label={`Kinds of ${title}`} {...shelf} /> : null}
        {list === null ? (
          <p className="notice" role="status">{t.name} can’t be reached right now. Try again in a moment.</p>
        ) : list.length === 0 ? (
          <p className="notice">{chosen ? 'Nothing of this kind here yet.' : t.none}</p>
        ) : (
          <ul className={page.cards} aria-label={title ?? t.name}>{list.map((x) => <li key={x.code}><ShopCardView kind={kind} x={x} lang={lang} /></li>)}</ul>
        )}
        <p>{(['market', 'app', 'work'] as const).filter((k) => k !== kind).map((k, i) => <span key={k}>{i ? ' · ' : ''}<a href={`${siteFolder(lang)}${SHOPS[k].base}`}>See {SHOPS[k].name}</a></span>)}</p>
        {list?.length ? <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: list.map((x, i) => ({ '@type': 'ListItem', position: i + 1, url: `${ORIGIN}${siteFolder(lang)}${x.path}` })) })} /> : null}
      </div>
  );
}

const PAY: Record<ShopKind, (x: Thing) => string> = {
  market: (x) => (x.free ? 'Free with a YuhShi account.' : 'YuhShi shows the price where you live before you buy anything.'),
  app: (x) => (x.free ? 'Free with a YuhShi account.' : 'YuhShi shows the price where you live, and any free trial, before you pay anything.'),
  work: () => 'A quote is free. You pay only if you accept it, and your money is held until you have looked at the work.',
};
const OFFLINE: Record<string, string> = { true: 'Yes', yes: 'Yes', partly: 'Partly', no: 'No' };
function details(kind: ShopKind, x: Thing, lang: string): Array<[string, string]> {
  return ([
    x.languages.length ? ['Languages', new Intl.ListFormat(lang).format(names(x.languages, lang))] : null,
    x.files?.count ? ['Files', `${x.files.count} · ${x.files.types.map((t) => t.toUpperCase()).join(', ')}`] : null,
    x.offline !== undefined && x.offline !== false ? ['Works offline', OFFLINE[String(x.offline)] ?? 'No'] : null,
    x.appKind ? ['Kind of app', x.appKind === 'mini-app' ? 'Mini app: runs inside YuhShi' : 'Connected app: a site you link with Sign in with YuhShi'] : null,
    x.lite ? ['YuhShi Lite', 'Works'] : null,
    x.days ? ['Usually takes', `${x.days} day${x.days === 1 ? '' : 's'}`] : null,
  ] as Array<[string, string] | null>).filter((d): d is [string, string] => d !== null);
}

const DATA: Record<ShopKind, (x: Thing) => object> = {
  market: (x) => ({ '@type': 'Product', category: categoryLabel('market', x.category), brand: { '@type': 'Brand', name: makerName(x.by) } }),
  app: (x) => ({ '@type': 'SoftwareApplication', applicationCategory: categoryLabel('app', x.category), operatingSystem: 'YuhShi', isAccessibleForFree: x.free === true, author: { '@type': 'Person', name: makerName(x.by) } }),
  work: (x) => ({ '@type': 'Service', serviceType: categoryLabel('work', x.category), provider: { '@type': 'Person', name: makerName(x.by) } }),
};

/** One item, app or service. The proxy has already sent old names on and said a removed one is gone. */
export async function ShopItem({ kind, lang, code }: { kind: ShopKind; lang: string; code: string }) {
  if (!isCode(code)) notFound();
  const t = SHOPS[kind];
  const r = await shopItem(kind, code);
  if (r && r.status !== 200 && r.status < 500) notFound();
  const x = r?.data?.thing;
  if (!x || r?.data?.private)
    return (
      <PublicPage pageId={t.page} className={PAGE} lang={lang} title={`A ${t.one}`} inside>
        <div className={page.page}>
          <p className="notice" role="status">{r?.data ? `This ${t.one} isn’t open to everyone right now.` : `This ${t.one} can’t be reached right now. Try again in a moment.`}</p>
          {r?.data ? <div className="row"><a className="button primary" href={inApp(kind)}>Open YuhShi</a></div> : null}
          <p><a href={`${siteFolder(lang)}${t.base}`}>See {t.name}</a></p>
        </div>
      </PublicPage>
    );
  const url = `${ORIGIN}${siteFolder(lang)}${x.path}`;
  const rows = details(kind, x, lang);
  return (
    <PublicPage pageId={t.page} className={PAGE} lang={lang} title={x.title} inside>
      <div className={page.page}>
        {kind === 'app' && x.icon ? <img className={s.icon} src={pictureOf(kind, code, x.icon)} alt="" /> : null}
        <div className={`${page.group} ${page.links}`}>
          {x.line ? <p className="lead" dir="auto">{x.line}</p> : null}
          <p className="blog-meta">{facts(kind, x)}</p>
          <p>By {x.by?.username ? <a href={`/@${x.by.username}`}><bdi>{makerName(x.by)}</bdi></a> : <bdi>{makerName(x.by)}</bdi>}{x.by?.country ? ` · ${country(x.by.country, lang)}` : ''}</p>
          {x.shop ? <p><a href={`${siteFolder(lang)}${x.shop}`}>See the shop</a></p> : null}
        </div>
        <div className={page.group}>
          <a className="button primary" href={inApp(kind, x.id)}>{t.open}</a>
          <p className="blog-meta">{PAY[kind](x)}{x.clip ? ' You can play a preview there.' : ''}</p>
        </div>
        {x.sample ? <p className={s.sample} dir="auto">{x.sample}</p> : null}
        {x.pictures.length ? <ul className={s.pictures} aria-label="Pictures">{x.pictures.map((p, i) => <li key={p}><img src={pictureOf(kind, code, p)} alt={`Picture ${i + 1} of ${x.pictures.length}`} loading={i ? 'lazy' : 'eager'} decoding="async" /></li>)}</ul> : null}
        <About text={x.about || null} />
        {kind === 'app' ? <><h2>What it may ask for</h2>{x.uses?.length ? <ul>{x.uses.map((u) => <li key={u}>{USES[u] ?? u}</li>)}</ul> : <p>Nothing about you.</p>}<p className="blog-meta">Each one stays off until you switch it on. No app can reach your messages, calls, contacts, location or payment details.</p></> : null}
        {rows.length ? <><h2>Details</h2><ul>{rows.map(([k, v]) => <li key={k}><strong>{k}:</strong> {v}</li>)}</ul></> : null}
        <p><a href={`${siteFolder(lang)}${t.base}`}>More on {t.name}</a></p>
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ '@context': 'https://schema.org', name: x.title, description: x.line || x.about || undefined, url, inLanguage: x.languages.length ? x.languages : undefined, ...(x.picture ? { image: `${ORIGIN}${pictureOf(kind, code, x.picture)}` } : {}), ...DATA[kind](x), publisher: { '@type': 'Organization', name: company.name, url: company.url } })} />
      </div>
    </PublicPage>
  );
}
