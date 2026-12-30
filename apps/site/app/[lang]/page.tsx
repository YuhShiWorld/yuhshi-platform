import { countriesAlphabetical } from '@yuhshi/geo';
import type { Metadata } from 'next';
import { href, places } from '@yuhshi/registers';
import { PassportMap, YuhShiStory } from '../../components/HomeStory';
import { PledgeForm } from '../../components/PledgeForm';
import { Footer } from '../../components/Footer';
import { metadataFor, structuredData } from '../../lib/seo';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return metadataFor('home', lang);
}

const steps = [
  { name: 'Discover', text: 'Find people, countries and cultures you have never met.' },
  { name: 'Exchange', text: 'Share one small thing from your world. Discover one from theirs. A YuhShi takes about a minute.' },
  { name: 'Collect', text: `Earn a stamp in your passport for every real exchange. All ${places.length} countries and territories count equally.` },
  { name: 'Share', text: 'Keep your Fusion keepsake, and share it only when you both agree.' },
  { name: 'Return', text: 'Learn a word, make a friend, and discover something new tomorrow.' },
];

const promises = [
  { title: 'Safe by design', text: 'Adults only, verified privately. Every step closer needs a yes from both of you. Leave, block or report in one tap.' },
  { title: 'Built for every phone', text: 'Works on low-cost phones and weak connections, with a light version and offline use.' },
  { title: 'No popularity contest', text: 'No follower counts, no rankings, no streaks. Just people.' },
  { title: 'Free to start', text: 'Exchanges, your passport and your phrasebook are free. Always.' },
];

export default async function Home({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  // Names only in the list (owner, 2026-12-08: no emoji flags; a list box cannot show YuhShi's own flags).
  const countries = countriesAlphabetical(lang).map((c) => ({ code: c.code, name: c.name }));
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top" data-part="top-bar">
        <a href={href('home', lang)} aria-label="YuhShi, home">
          <picture>
            <source srcSet="/brand/yuhshi-logo-dark.svg" media="(prefers-color-scheme: dark)" />
            <img src="/brand/yuhshi-logo-light.svg" alt="YuhShi" height={36} />
          </picture>
        </a>
        <a className="secondary" href="#pledge">
          Get your free passport
        </a>
      </header>

      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <p className="eyebrow">Coming country by country</p>
          <h1 id="hero-title"><span style={{ display: 'block' }}>The world is waiting.</span> {places.length} countries and territories. Each one you meet leaves a stamp in your YuhPassport.</h1>
          <p className="lead">Meet real people through one-minute cultural exchanges. Share a word, a sound or a breakfast from your world and discover theirs.</p>
          <a className="primary" href="#pledge">
            Get your free passport
          </a>
          <div className="fusion" aria-hidden="true" />
        </section>

        <YuhShiStory lang={lang} />

        <PassportMap lang={lang} />

        <section aria-labelledby="how-title" className="band">
          <h2 id="how-title">How YuhShi works</h2>
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={s.name} data-part="card">
                <span className="num" aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{s.name}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="pledge" aria-labelledby="pledge-title" className="pledge-band">
          <h2 id="pledge-title">Bring YuhShi to your country</h2>
          <p className="lead">YuhShi opens country by country, when it is ready to be safe there. Pledge for yours, and we will email you on its opening day.</p>
          <PledgeForm countries={countries} />
        </section>

        <section aria-labelledby="promise-title" className="band">
          <h2 id="promise-title">Our promise</h2>
          <ul className="promises">
            {promises.map((p) => (
              <li key={p.title} data-part="card">
                <h3>{p.title}</h3>
                <p>{p.text}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <Footer lang={lang} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData('home', lang)) }} />
    </>
  );
}
