import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { PublicPage } from '../../../components/PublicPage';
import styles from '../../../components/places.module.css';
import { PLACES, placesByLetter } from '../../../lib/places';
import { metadataFor } from '../../../lib/seo';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('countries', (await params).lang);
}

/** yuhshi.com/countries: every country and territory, A to Z, all the same size. */
export default async function Countries({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const letters = placesByLetter(lang);
  return (
    <PublicPage pageId="countries" lang={lang} title="Countries and territories">
      <p className="lead">All {PLACES.length} are here, and all count the same.</p>
      <nav aria-label="Jump to a letter" className={styles.jump}>
        {letters.map((l) => <a key={l.letter} href={`#letter-${l.letter}`}>{l.letter}</a>)}
      </nav>
      {letters.map((l) => (
        <section key={l.letter} aria-labelledby={`letter-${l.letter}`}>
          <h2 id={`letter-${l.letter}`}>{l.letter}</h2>
          <ul className={styles.list}>
            {l.places.map((p) => <li key={p.path}><a href={`${siteFolder(lang)}${p.path}`}>{p.name}</a></li>)}
          </ul>
        </section>
      ))}
    </PublicPage>
  );
}
