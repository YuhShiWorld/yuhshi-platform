import { countriesAlphabetical } from '@yuhshi/geo';
import type { Metadata } from 'next';
import { href, places } from '@yuhshi/registers';
import { HelloSlider, OpenPassport, PassportMap, YuhShiStory } from '../../components/HomeStory';
import home from '../../components/home.module.css';
import { Reveal } from '../../components/Reveal';
import { StampChoice } from '../../components/YourStamp';
import { PledgeForm } from '../../components/PledgeForm';
import { Footer } from '../../components/Footer';
import { metadataFor, structuredData } from '../../lib/seo';
import { passportVars, quietIcon } from '../../lib/stamps';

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
  { icon: 'safety', title: 'Safe by design', text: 'Adults only, verified privately. Every step closer needs a yes from both of you. Leave, block or report in one tap.' },
  { icon: 'weak-connection', title: 'Built for every phone', text: 'Works on low-cost phones and weak connections, with a light version and offline use.' },
  { icon: 'friends', title: 'No popularity contest', text: 'No follower counts, no rankings, no streaks. Just people.' },
  { icon: 'passport', title: 'Free to start', text: 'Exchanges, your passport and your phrasebook are free. Always.' },
] as const;

/** More of YuhShi, A to Z. Each one says what its own page says (lib/services-people.ts). */
const more = [
  { page: 'phrasebook', icon: 'phrasebook', name: 'Phrasebook', text: 'A few sentences that open doors, and the ones you gather yourself.' },
  { page: 'translation', icon: 'translate', name: 'Translation', text: 'You don’t need a language in common. YuhShi translates between you, and always says that it did.' },
  { page: 'yuhchat', icon: 'text', name: 'YuhChat', text: 'Private messages between people who keep up with each other.' },
  { page: 'yuhexplore', icon: 'map', name: 'YuhExplore', text: 'Live experiences with someone who shows you their city, craft or kitchen. You join from home.' },
  { page: 'yuhlearn', icon: 'learn', name: 'YuhLearn', text: 'A language, a dish, a craft or music, from people who know it.' },
  { page: 'discover', icon: 'video', name: 'YuhVids', text: 'Videos from people all over the world, in sets that have an end.' },
] as const;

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

      <main id="main" className={home.home} style={passportVars}>
        <section className={`hero ${home.open}`} aria-labelledby="hero-title">
          <div className={home.say}>
            <p className="eyebrow">Coming country by country</p>
            <h1 id="hero-title">Meet people from {places.length} countries and territories. <span>Stamp your YuhPassport.</span></h1>
            <p className="lead">Share something from your world in one minute and discover something from theirs. Every country you meet leaves a stamp in your free YuhPassport.</p>
            <a className="primary" href="#pledge">
              Get your free passport
            </a>
          </div>
          <div className={home.passport}>
            <OpenPassport lang={lang} />
            <StampChoice countries={countries} />
          </div>
          <div className="fusion" aria-hidden="true" />
        </section>

        <HelloSlider lang={lang} />

        <YuhShiStory lang={lang} />

        <PassportMap lang={lang} />

        <section aria-labelledby="how-title">
          <h2 id="how-title">How YuhShi works</h2>
          <Reveal><ol className={home.steps}>
            {steps.map((s, i) => (
              <li key={s.name} style={{ '--n': i } as React.CSSProperties}>
                <span className="num" aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{s.name}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol></Reveal>
        </section>

        <section aria-labelledby="more-title" className="band">
          <h2 id="more-title">And when you want more</h2>
          <Reveal><ul className={home.more}>
            {more.map((m, i) => (
              <li key={m.page} style={{ '--n': i } as React.CSSProperties}>
                <a href={href(m.page, lang)}>
                  <span className={home.icon} dangerouslySetInnerHTML={quietIcon(m.icon)} />
                  <h3>{m.name}</h3>
                  <p>{m.text}</p>
                </a>
              </li>
            ))}
          </ul></Reveal>
        </section>

        <section aria-labelledby="promise-title" className={home.sides}>
          <div className={home.say}>
            <h2 id="promise-title">Our promise</h2>
            <p className="lead">What stays true, whatever we build next.</p>
          </div>
          <Reveal><ul className={home.promises}>
            {promises.map((p, i) => (
              <li key={p.title} style={{ '--n': i } as React.CSSProperties}>
                <span className={home.icon} dangerouslySetInnerHTML={quietIcon(p.icon)} />
                <h3>{p.title}</h3>
                <p>{p.text}</p>
              </li>
            ))}
          </ul></Reveal>
        </section>

        <section id="pledge" aria-labelledby="pledge-title" className={`band ${home.sides} ${home.last}`}>
          <div className={home.say}>
            <h2 id="pledge-title">Bring YuhShi to your country</h2>
            <p className="lead">YuhShi opens country by country, when it is ready to be safe there. Pledge for yours, and we will email you on its opening day.</p>
          </div>
          <PledgeForm countries={countries} />
        </section>
      </main>
      <noscript><style>{'[data-needs-script]{display:none}'}</style></noscript>

      <Footer lang={lang} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData('home', lang)) }} />
    </>
  );
}
