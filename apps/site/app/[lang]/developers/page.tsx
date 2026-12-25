import type { Metadata } from 'next';
import { ecosystemNames, ecosystemPrices } from '@yuhshi/contracts';
import { href, ORIGIN } from '@yuhshi/registers';
import { freeCalls, freeChars, OPEN_ORIGIN, yuhdev as R } from '@yuhshi/registers/yuhdev';
import { Code } from '../../../components/Code';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import styles from '../../../components/developers.module.css';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('yuhdev', (await params).lang);
}
const P = ecosystemPrices.dev;
const n = (x: number) => x.toLocaleString('en');
const usd = (cents: number) => `US$${cents % 100 ? (cents / 100).toFixed(2) : n(cents / 100)}`;

/** yuhshi.com/developers (registers/yuhdev.v1.json): the guide. Keys are made in the app, where YuhShi knows it is really you. */
export default async function DevelopersPage({ params }: Props) {
  const { lang } = await params;
  const app = `https://app.${new URL(ORIGIN).host}/developers`;
  return (
    <PublicPage pageId="yuhdev" className={PAGE} lang={lang} title="YuhDev">
      <div className={page.page}>
        <p className="lead">Show what is on yuhshi.com on your own site or app, translate words, and make apps that people find in YuhShi.</p>
        <div className={page.group}>
          <a className="button primary" href={app}>Get a key in YuhShi</a>
          <a className="button secondary" href={href('yuhapi', lang)}>See every address</a>
        </div>
        <h2>What you can build with</h2>
        <ul className={page.cards}>
          <li className="blog-card" data-part="card"><h3>YuhAPI</h3><p>Events, courses, lessons, shops, items, services, apps and posts that people put on yuhshi.com themselves. Languages and places too.</p></li>
          <li className="blog-card" data-part="card"><h3>Translation</h3><p>Up to {n(R.limits.translateMax)} characters at a time, into every language YuhShi is made for. Words are passed on to be translated and not kept.</p></li>
          <li className="blog-card" data-part="card"><h3><a href={href('developers-continue', lang)}>Continue with YuhShi</a></h3><p>Let people sign up or sign in to your app or site with their YuhShi account. Free, with standard OpenID Connect.</p></li>
          <li className="blog-card" data-part="card"><h3>YuhStore apps</h3><p>Make an app people open inside YuhShi, or connect your own. You keep {100 - P.appSales.sharePercent}% of every sale. A person checks each one. Start from Your apps in YuhDev.</p></li>
        </ul>
        <h2>Start in three steps</h2>
        <ol className={styles.steps}>
          <li><p><strong>Open a developer account</strong> in YuhShi, for yourself or for your business.</p></li>
          <li><p><strong>Make a test key.</strong> It answers with samples, is never counted and costs nothing. You see it once, so keep it on your server.</p></li>
          <li>
            <p><strong>Make your first call:</strong></p>
            <Code>{`curl ${OPEN_ORIGIN}/events \\\n  -H "Authorization: Bearer yk_test_…"`}</Code>
            <p>When your test works, change to a live key.</p>
          </li>
        </ol>
        <h2>Translate words</h2>
        <Code>{`curl ${OPEN_ORIGIN}/translate \\\n  -H "Authorization: Bearer yk_live_…" \\\n  -H "Content-Type: application/json" \\\n  -d '{"text": "Good morning", "to": "fr"}'`}</Code>
        <h2>What it costs</h2>
        <ul className={page.cards}>
          <li className="blog-card" data-part="card"><h3>{ecosystemNames.dev.free}</h3><p>{n(freeCalls)} calls and {n(freeChars)} translated characters each month, up to {R.limits.perMinute.free} calls a minute.</p></li>
          <li className="blog-card" data-part="card"><h3>Beyond that</h3><p>{usd(P.perThousandCalls)} for {n(R.money.callsStep)} calls, and {usd(P.perMillionTranslationChars)} for a million characters. You add money first; nothing is ever charged after.</p></li>
          <li className="blog-card" data-part="card"><h3>{ecosystemNames.dev.pro}</h3><p>{usd(P.pro.monthly)} a month for {n(P.pro.apiCalls)} calls, up to {R.limits.perMinute.pro} a minute. It renews only if you switch that on.</p></li>
          <li className="blog-card" data-part="card"><h3>{ecosystemNames.dev.enterprise}</h3><p>For more than that. <a href={href('yuhsupport', lang)}>Write to us</a>.</p></li>
        </ul>
        <p>Calls and {ecosystemNames.dev.pro} cost less in countries where prices are lower; YuhDev shows yours. Translation costs the same everywhere. Money you don’t use can go back within {R.money.backDays} days.</p>
        <h2>The rules</h2>
        <ul>
          <li>Keep keys on your own server, never in an app or a web page. If one gets out, end it in YuhDev and make another.</li>
          <li>When an answer says something is gone, take it out of your copy within a day.</li>
          <li>Say that it comes from YuhShi and link to its page. Never look like YuhShi itself.</li>
          <li>Never sell what YuhAPI gives you on its own.</li>
          <li>Never collect, rank or follow people, and never train an AI on what they made.</li>
        </ul>
        <h2>What YuhAPI never gives</h2>
        <p>Profiles, pictures, real names or countries of people; messages, calls or anything shown to some people only; counts, ranks, or who watched or bought. There is no address to ask for them.</p>
        <h2>When something changes</h2>
        <p>{R.open.changes}</p>
      </div>
    </PublicPage>
  );
}
