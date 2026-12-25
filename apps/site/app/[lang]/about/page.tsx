import type { Metadata } from 'next';
import { TAGLINE } from '@yuhshi/contracts';
import { countryName } from '@yuhshi/geo';
import { company, href, names } from '@yuhshi/registers';
import styles from '../../../components/company.module.css';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { Mail } from '../../../components/Mail';
import { PublicPage } from '../../../components/PublicPage';
import { mailbox } from '../../../lib/company';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('about', (await params).lang);
}

const BELIEVE = [
  ['Everyone has equal dignity', 'No country, language or person counts for more than another.'],
  ['Curiosity before judgement', 'You come to learn how someone else lives, not to grade it.'],
  ['Taking part, not popularity', 'An exchange goes both ways. Nobody has to perform.'],
  ['Open to more people', 'YuhShi is built for simple phones, weak connections and different abilities.'],
] as const;

/** yuhshi.com/about: the Master Blueprint's mission, beliefs and promises (§2, §4, §21, §58, §61) in plain words; the company from its register. */
export default async function About({ params }: Props) {
  const { lang } = await params;
  const first = new Intl.ListFormat(lang, { type: 'conjunction' }).format(company.foundingExchange.map((c) => countryName(c, lang)).sort((a, b) => a.localeCompare(b, lang)));
  return (
    <PublicPage pageId="about" className={PAGE} lang={lang} title="About us">
      <div className={`${page.page} ${styles.page}`}>
        <p className={styles.big}>{TAGLINE}</p>
        <p>{company.summary}</p>
        <p>We think the world isn’t meant to be watched from a distance. A word you have never heard, a meal you have never tasted, a story you would never have found: the best way to meet them is through a person.</p>
        <p>You don’t need to be rich, famous or fluent to take part. Everyone has something worth sharing.</p>

        <h2>What you do here</h2>
        <p>The heart of it is a short exchange with someone from another country. We call it a YuhShi, said “{names.platform.spoken.respelling}”. You share something from your life, they share something from theirs, and you both try it.</p>
        <p>From there you can learn, make videos, join events, work and sell what you make. <a href={href('facts', lang)}>See everything YuhShi offers</a>.</p>

        <h2>What we believe</h2>
        <ul className={styles.pair}>
          {BELIEVE.map(([h, w]) => (
            <li key={h} className="blog-card" data-part="card">
              <h3>{h}</h3>
              <p>{w}</p>
            </li>
          ))}
        </ul>

        <h2>What we never do</h2>
        <ul>
          <li>Show how many likes, views or people someone has. Only they see their own numbers.</li>
          <li>Use streaks, countdowns or guilt to bring you back.</li>
          <li>Pay for popularity, or promise that you will earn.</li>
          <li>Choose ads by what we know about you. Every ad says that it is one.</li>
          <li>Let anyone meet or message others before their age is checked. YuhShi is for adults.</li>
        </ul>

        <h2>How YuhShi pays for itself</h2>
        <p>Being on YuhShi is free. The money comes from plans people choose, a small part of what is sold, and labelled ads. <a href={href('compare-plans', lang)}>See the prices</a>.</p>

        <h2>Who is behind it</h2>
        <p>{company.productOf}</p>
        {company.status === 'prelaunch' ? <p>{company.statusWords} The first countries planned are {first}.</p> : null}
        {mailbox('hello-company') ? <p>Questions about the company? Write to <Mail id="hello-company" />.</p> : null}
        <div className={styles.links}>
          <a href={href('careers', lang)}>Careers</a>
          <a href={href('press', lang)}>Newsroom</a>
          <a href={href('yuhsafe', lang)}>YuhSafe</a>
        </div>
      </div>
    </PublicPage>
  );
}
