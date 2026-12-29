import type { Metadata } from 'next';
import { countryName } from '@yuhshi/geo';
import { crisis, href, safety, type CrisisEntry } from '@yuhshi/registers';
import { violations } from '@yuhshi/registers/violations';
import styles from '../../../components/company.module.css';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { PublicPage } from '../../../components/PublicPage';
import { dateOf } from '../../../lib/blog';
import { metadataFor } from '../../../lib/seo';
import '../support/support.css';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('yuhsafe', (await params).lang);
}

const FOR = { all: 'Any emergency', police: 'Police', ambulance: 'Ambulance' } as const;

/** The numbers of one country, each checked against its source (registers/crisis.v1.json). */
function Numbers({ entry, lang }: { entry: CrisisEntry; lang: string }) {
  const spoken = new Intl.DisplayNames(lang, { type: 'language' });
  return (
    <ul className={styles.numbers}>
      {entry.emergency.map((e) => (
        <li key={e.dial}>
          <a href={`tel:${e.dial}`}>{FOR[e.for]}: {e.dial}</a>
          {e.note ? <p className="blog-meta">{e.note[0]!.toUpperCase() + e.note.slice(1)}</p> : null}
        </li>
      ))}
      {entry.lines.map((l) => (
        <li key={l.id}>
          <p><strong>{l.name}</strong></p>
          <div className={styles.links}>
            {l.call.map((c) => <a key={c.dial} href={`tel:${c.dial}`}>Call {c.display ?? c.dial}{c.free ? ', free' : ''}{c.note ? ` (${c.note})` : ''}</a>)}
            {l.text ? <a href={`sms:${l.text}`}>Text {l.text}</a> : null}
            {l.chat ? <a href={l.chat} rel="noopener noreferrer">Chat online</a> : null}
          </div>
          <p className="blog-meta">{l.hours === '24/7' ? 'Day and night' : l.hours}. {new Intl.ListFormat(lang, { type: 'conjunction' }).format(l.languages.map((x) => spoken.of(x) ?? x))}. Number checked on {dateOf(l.verifiedOn, lang)}.</p>
        </li>
      ))}
    </ul>
  );
}

/** yuhshi.com/safety: YuhSafe for everyone, also without an account. Every fact comes from the safety, crisis and YuhCheck registers. */
export default async function Safety({ params }: Props) {
  const { lang } = await params;
  const places = Object.entries(crisis.countries as Record<string, CrisisEntry>).map(([c, entry]) => ({ c, entry, name: countryName(c, lang) })).sort((a, b) => a.name.localeCompare(b.name, lang));
  return (
    <PublicPage pageId="yuhsafe" className={PAGE} lang={lang} title="YuhSafe">
      <div className={`${page.page} ${styles.page}`}>
        <p className="lead">YuhShi’s safety centre: get help, report someone, and know what happens next.</p>
        <section className="help-group" aria-labelledby="safe-now">
          <h2 id="safe-now">Get help now</h2>
          <p>If someone is in danger, call the emergency number first. The other lines are for anyone who is struggling or thinking about ending their life, or worried about someone who is.</p>
          {places.map((p) => (
            <details key={p.c}>
              <summary>{p.name}</summary>
              <Numbers entry={p.entry} lang={lang} />
            </details>
          ))}
          <p style={{ marginBlock: 'var(--yh-space-md) 0' }}>Somewhere else? <a href={crisis.directory.url} rel="noopener noreferrer">{crisis.directory.name}</a> lists free, confidential lines in many countries.</p>
        </section>

        <h2>Report or block someone</h2>
        <ul>
          <li><strong>In a call:</strong> Report and Block are always one tap away.</li>
          <li><strong>On a video, message, comment or profile:</strong> open its menu and choose Report or Block.</li>
          <li><strong>Can’t sign in, or not on YuhShi?</strong> <a href={href('yuhsupport', lang)}>Write to YuhSupport</a>.</li>
        </ul>
        <p>They are hidden from you at once, and they never learn who reported them. Blocking is silent and works both ways.</p>

        <h2>What happens after a report</h2>
        <ol>
          <li>A person looks at it. Danger, threats and anything about a child come first, day and night. The rest is looked at within a day.</li>
          <li>If a rule was broken, what broke it is taken away and it counts for 12 months. The first time is usually a warning. After that things are switched off, first for a day, then longer, up to {violations.closingAfterDays} days. Threats, hate, sexual content and scams switch things off from the first time.</li>
          <li>An account is closed only when two people at YuhShi agree.</li>
          <li>You are told what was decided. So is the person it is about.</li>
          <li>Either of you can ask for another look within {safety.appeals.days} days. Someone else decides then.</li>
        </ol>

        <h2>Children</h2>
        <p>YuhShi is for adults only. Nobody can meet, call or message others before their age is checked.</p>
        <p>We never allow anything that harms or sexualises a child. We remove it, close the account, keep the evidence and report it to the authorities as the law requires. If you see it, report it and don’t share it.</p>

        <h2>Stay safe with people you meet</h2>
        <ul>
          <li>Keep your address, workplace, phone number and documents to yourself.</li>
          <li>Never send money, gift cards or codes to someone you met here, whatever the story.</li>
          <li>Be careful when someone wants to move to another app. There we can’t help you.</li>
          <li>You can leave any call or chat at any time. You don’t owe a reason.</li>
          <li>YuhShi’s staff never ask for your password, a code or your card number.</li>
        </ul>

        <section className="help-group" aria-labelledby="safe-rules">
          <h2 id="safe-rules">The rules</h2>
          <details>
            <summary>See all {safety.guidelines.length}</summary>
            <ul className="fact-list">{safety.guidelines.map((g) => <li key={g.id}>{g.words.en}</li>)}</ul>
          </details>
        </section>

        <h2>What we check</h2>
        <p>Links, files, pictures, videos, ages and more are checked by YuhCheck. It finds a lot, but never everything. <a href={href('yuhcheck', lang)}>See every check</a>.</p>
      </div>
    </PublicPage>
  );
}
