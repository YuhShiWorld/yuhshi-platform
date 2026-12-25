import type { Metadata } from 'next';
import { basicPhone as R } from '@yuhshi/registers/basic-phone';
import { PublicPage } from '../../../components/PublicPage';
import { basicPlaces } from '../../../lib/basic-phones';
import { metadataFor } from '../../../lib/seo';
import '../support/support.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('basic-phones', (await params).lang);
}
const WAY = { dial: 'Dial', text: 'Text', call: 'Call' } as const;
const COST = { free: 'free', usual: 'your network’s usual price' } as const;

/** yuhshi.com/basic-phones (registers/basic-phone.v1.json): what works on a phone that can’t run apps, and where. */
export default async function BasicPhones({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const places = (await basicPlaces())?.data?.places ?? null;
  const name = new Intl.DisplayNames([lang], { type: 'region' });
  const list = places?.map((p) => ({ ...p, name: name.of(p.country) ?? p.country })).sort((a, b) => a.name.localeCompare(b.name, lang));
  return (
    <PublicPage pageId="basic-phones" lang={lang} title="Basic phones">
      <p className="lead">YuhShi also works on phones that can’t run apps. Dial a code, text a word, or have the menu read to you.</p>
      <section className="help-group" aria-labelledby="bp-where">
        <h2 id="bp-where">Your country</h2>
        {!list ? (
          <p className="notice" role="status">The numbers can’t be reached right now. Try again in a moment.</p>
        ) : list.length ? (
          <ul className="fact-list">
            {list.map((p) => (
              <li key={p.country}>
                <strong>{p.name}</strong>
                {p.ways.map((x) => <span key={x.way}> · {WAY[x.way]} <bdi dir="ltr"><strong>{x.number}</strong></bdi>, {COST[x.cost]}</span>)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="notice">No country has its code or number yet. They show here as each one opens.</p>
        )}
      </section>
      <section className="help-group" aria-labelledby="bp-any">
        <h2 id="bp-any">For anyone, without an account</h2>
        <ul className="fact-list">
          <li>The phrase of the day, and good morning in many languages.</li>
          <li>The emergency number and a free line to talk. YuhShi never notes that you looked.</li>
          <li>Reporting a problem or a person. A person at YuhShi reads every report.</li>
        </ul>
      </section>
      <section className="help-group" aria-labelledby="bp-linked">
        <h2 id="bp-linked">With a phone linked to your account</h2>
        <p>Link it in YuhShi: Settings, Basic phone. You choose a {R.code.digits}-digit phone code there.</p>
        <ul className="fact-list">
          <li>See what kind of thing is waiting for you, and the YuhEvents you are going to.</li>
          <li>“I lost my phone” signs out every device and holds payouts for {R.lost.holdHours} hours.</li>
          <li>Texts only for what you switched on, at most {R.texts.perDay} a day. YuhShi pays for them.</li>
        </ul>
      </section>
      <section className="help-group" aria-labelledby="bp-words">
        <h2 id="bp-words">Words you can text</h2>
        <ul className="fact-list">
          {([['PHRASE', 'the phrase of the day'], ['NEW', 'whether something is waiting for you'], ['HELP', 'numbers to call now'], ['REPORT', 'and then what happened, to tell YuhShi'], ['STOP', 'to end every text from YuhShi']] as const).map(([k, v]) => <li key={k}><strong>{k}</strong> {v}</li>)}
        </ul>
        <p className="note">Others may read a basic phone. YuhShi never shows a message’s words or how many there are, and says who wrote only if you switch that on.</p>
      </section>
    </PublicPage>
  );
}
