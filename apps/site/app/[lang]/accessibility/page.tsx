import type { Metadata } from 'next';
import { href } from '@yuhshi/registers';
import styles from '../../../components/company.module.css';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { Mail } from '../../../components/Mail';
import { mailbox } from '../../../lib/company';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('accessibility', (await params).lang);
}

const WORKS = [
  ['Seeing', ['Text up to twice its size, with nothing cut off or hidden.', 'High contrast, light and dark, and more space between letters and lines.', 'Every button has a name that a screen reader says.', 'Colour is never the only sign. There is always a word or an icon too.']],
  ['Hearing', ['Captions under videos, and live captions in calls where the device can make them.', 'A way to share in sign language, as your own words.', 'Everything that makes a sound also shows it.', 'Alert sounds chosen for people who hear less.']],
  ['Moving', ['Everything works with a keyboard alone, and you always see where you are.', 'Buttons are easy to hit, and every swipe has a button too.', 'Speak instead of typing, where your device can turn speech into words.', 'No moving pictures you didn’t ask for: with reduced motion, things change at once.']],
  ['Reading and understanding', ['Short sentences and plain words.', 'What’s this? says in a sentence what a screen is for.', 'Listen to a screen, read aloud by your own device.', 'Simple mode shows fewer things at a time.']],
] as const;

/** yuhshi.com/accessibility: what is built and checked, and what is not. The full statement is reviewed by counsel (claude docs). */
export default async function Accessibility({ params }: Props) {
  const { lang } = await params;
  return (
    <PublicPage pageId="accessibility" className={PAGE} lang={lang} title="Accessibility">
      <div className={`${page.page} ${styles.page}`}>
        <p className="lead">YuhShi is for people who see, hear, move and read in different ways. Here is what works, and what doesn’t yet.</p>
        <p>We aim for the Web Content Accessibility Guidelines (WCAG) 2.2, level AA, in the app, in YuhShi Lite and on this site.</p>
        <h2>What you can count on</h2>
        <ul className={styles.pair}>
          {WORKS.map(([h, points]) => (
            <li key={h} className="blog-card" data-part="card">
              <h3>{h}</h3>
              <ul>{points.map((p) => <li key={p}>{p}</li>)}</ul>
            </li>
          ))}
        </ul>
        <p>In the app, most of it is in Settings › Appearance. YuhShi also follows what you have already set on your device.</p>
        <h2>How we check</h2>
        <p>Every screen is checked before it changes: small and large, light and dark, at twice the text size, right to left, with reduced motion and with a keyboard, in three kinds of browser. A change that breaks one of these doesn’t go in.</p>
        <h2>What we know is missing</h2>
        <ul>
          <li>People who use screen readers and other aids every day have not tested YuhShi yet. That happens before it opens.</li>
          <li>The phone apps have not been checked on real phones yet.</li>
          <li>Captions and translations are made by machine, and start with a few languages.</li>
          <li>We can’t promise that everything members make is easy to use for everyone. We ask them for captions and descriptions.</li>
        </ul>
        <h2>Tell us</h2>
        <p>Is something hard to use? Say where you were, what you wanted to do and what you use, such as a screen reader. A person reads it.</p>
        <div className={styles.links}>
          <a href={href('yuhsupport', lang)}>Write to YuhSupport</a>
          {mailbox('accessibility') ? <Mail id="accessibility" /> : null}
          <a href={href('basic-phones', lang)}>YuhShi on basic phones</a>
        </div>
      </div>
    </PublicPage>
  );
}
