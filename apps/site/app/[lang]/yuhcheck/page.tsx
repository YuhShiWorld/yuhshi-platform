import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { checksIn, yuhcheck, type CheckId } from '@yuhshi/registers/yuhcheck';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';
import '../support/support.css';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('yuhcheck', (await params).lang);
}

const GROUPS = { things: 'What people share', live: 'While you’re live', people: 'Who people are' } as const;
/** Every check on the register has its words here: a new one doesn't build without them. */
const WORDS: Record<CheckId, [name: string, looks: string, then: string]> = {
  links: ['Links', 'Every address that leaves YuhShi, before it opens.', 'You see the site and what YuhCheck says. A harmful one doesn’t open.'],
  files: ['Files', 'Viruses in files from YuhMarket, YuhWork and mini apps, and in a file you check yourself.', 'Nobody can open a harmful file, and whoever has it is told.'],
  pictures: ['Pictures', 'Every picture, before other people see it.', 'A harmful picture isn’t shown. If YuhCheck isn’t sure, a person looks.'],
  videos: ['Videos', 'Every video, before other people see it.', 'A harmful video doesn’t go up. Its creator is told why, and can ask for a person.'],
  sound: ['Music and sound', 'Songs that belong to someone else.', 'The creator sees which part it is, and can mute, replace or cut it.'],
  words: ['Words', 'Contact and payment details, and words that may land hard.', 'Details aren’t sent. For the rest the writer is asked once, and chooses.'],
  sale: ['Things for sale and ads', 'Items, apps, services, paid YuhCourses, ads and surveys.', 'Nothing shows until a person has said yes.'],
  'check-ins': ['Check-ins in calls', 'How a live call is going for you.', 'You’re asked now and then. No always offers Report and Leave, and your answer isn’t kept.'],
  calls: ['The picture in YuhHop', 'Nudity, on your own phone.', 'The picture blurs, camera and sound go off, and Report opens. No picture is sent unless you report.'],
  age: ['Age', 'Whether someone is an adult.', 'Nobody can meet, call or write to someone before it’s done.'],
  names: ['Usernames', 'Offensive words, and names made to look like someone else’s.', 'The name isn’t given, or a person looks first.'],
  sellers: ['People who are paid', 'Who a seller is, and that their account is their own.', 'Nothing is sold for money before it’s done.'],
};

/** YuhCheck for everyone (registers/yuhcheck.v1.json): also the page a site's owner finds when YuhCheck has looked at their site. */
export default async function YuhCheckPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  return (
    <PublicPage pageId="yuhcheck" lang={lang} title="YuhCheck">
      <p className="lead">YuhCheck is everything YuhShi checks, so people can feel safe here.</p>
      <p className="notice">YuhCheck finds a lot, but never everything. It can’t promise that something is safe, so trust your own feeling too.</p>
      {yuhcheck.groups.map((g) => (
        <section key={g} className="help-group" aria-labelledby={`yuhcheck-${g}`}>
          <h2 id={`yuhcheck-${g}`}>{GROUPS[g]}</h2>
          {[...checksIn(g)].sort((a, b) => WORDS[a.id][0].localeCompare(WORDS[b.id][0], 'en')).map((c) => (
            <details key={c.id} id={c.id}>
              <summary>{WORDS[c.id][0]}</summary>
              <p>{WORDS[c.id][1]}</p>
              <p>{WORDS[c.id][2]}</p>
            </details>
          ))}
        </section>
      ))}
      <p className="note">Some checks start when their partner is connected. In the app, Settings, Safety, YuhCheck always shows which ones are running.</p>
      <section className="help-group" aria-labelledby="yuhcheck-kept">
        <h2 id="yuhcheck-kept">What is kept</h2>
        <p>What YuhCheck says about an address is kept for a short time, without who asked. A file you check yourself is read once and deleted. Nothing YuhCheck finds is used for ads, matching or recommendations.</p>
      </section>
      <section className="help-group" aria-labelledby="yuhcheck-owners">
        <h2 id="yuhcheck-owners">If this is your site</h2>
        <p>When someone on YuhShi opens an address, YuhCheck may ask that site where the address goes. It calls itself YuhShiCheck, sends no cookies and reads no more than it needs.</p>
        <p>Did YuhCheck stop your site or file by mistake? <a href={`${siteFolder(lang)}/support`}>Write to YuhSupport</a>. A person looks at it.</p>
      </section>
    </PublicPage>
  );
}
