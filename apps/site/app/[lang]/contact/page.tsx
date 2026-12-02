import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { contacts, href, isLive } from '@yuhshi/registers';
import { BackLink } from '../../../components/BackLink';
import { Breadcrumbs } from '../../../components/Breadcrumbs';
import { Footer } from '../../../components/Footer';
import { metadataFor, structuredData } from '../../../lib/seo';

const groups: Record<string, string> = {
  yuhshi: 'Yuhshi',
  company: 'CruxOmni Group',
};

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return metadataFor('contact', lang);
}

/**
 * The contact page (Master Blueprint L14). Every address is read from the contacts register;
 * only mailboxes in use are shown, and the page exists only once it is set live.
 */
export default async function Contact({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLive('contact')) notFound();
  const shown = contacts.contacts.filter(
    (c) => c.kind === 'mailbox' && c.status === 'in-use' && c.group in groups && c.seenOn !== 'Not shown publicly',
  );
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top" data-part="top-bar">
        <a href={href('home', lang)}>
          <img src="/brand/yuhshi-logo-light.svg" alt="Yuhshi" height={36} />
        </a>
      </header>
      <main id="main">
        <section className="facts" aria-labelledby="contact-title">
          <BackLink pageId="contact" lang={lang} />
          <Breadcrumbs pageId="contact" lang={lang} />
          <h1 id="contact-title">Contact Yuhshi</h1>
          {Object.entries(groups).map(([id, label]) => {
            const list = shown.filter((c) => c.group === id);
            if (list.length === 0) return null;
            return (
              <div key={id}>
                <h2>{label}</h2>
                <dl>
                  {list.map((c) => (
                    <div key={c.id}>
                      <dt>{c.purpose}</dt>
                      <dd>
                        <a href={`mailto:${c.address}`}>{c.address}</a>
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            );
          })}
        </section>
      </main>
      <Footer lang={lang} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData('contact', lang)) }} />
    </>
  );
}
