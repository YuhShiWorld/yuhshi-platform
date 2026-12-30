import type { Metadata } from 'next';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { events as E } from '@yuhshi/registers/events';
import { PublicPage } from '../../../components/PublicPage';
import { EventCard, TopicLinks } from '../../../components/Events';
import { eventList, eventPath } from '../../../lib/events';
import { cardOf } from '../../../lib/card-link';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const url = `${ORIGIN}${siteFolder(lang)}/events`;
  return { metadataBase: new URL(ORIGIN), title: `YuhEvents · ${company.name}`, description: 'Public online events hosted by people on YuhShi, shown in your own time zone.', alternates: { canonical: url }, openGraph: { type: 'website', siteName: company.name, title: 'YuhEvents', url, images: cardOf(url), locale: lang } };
}

/** yuhshi.com/events (registers/events.v1.json publicPages): upcoming public events, by kind, in the reader's time zone. */
export default async function EventsHome({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { lang } = await params;
  const asked = (await searchParams).topic;
  // A kind of event from the address, only if it is one of the register's kinds.
  const topic = (E.topics as readonly string[]).find((t) => t === asked);
  const r = await eventList({ topic });
  const list = r?.data?.events ?? null;
  return (
    <PublicPage pageId="yuhevents" lang={lang} title="YuhEvents">
      <div className="blog stack">
        <p className="lead">Online events hosted by people on YuhShi: workshops, cultural nights, language practice and more. Every time is shown in your own time zone. Some are free; others have a ticket.</p>
        <TopicLinks lang={lang} chosen={topic} />
        {list === null ? (
          <p className="notice" role="status">YuhEvents can’t be reached right now. Try again in a moment.</p>
        ) : list.length === 0 ? (
          <p className="notice">{topic ? 'No upcoming public events of this kind yet.' : 'No upcoming public events yet. Hosts on YuhShi can make one public from World › YuhEvents.'}</p>
        ) : (
          <ul className="blog-list" aria-label="Upcoming events">
            {list.map((e) => (
              <li key={e.id}><EventCard e={e} lang={lang} /></li>
            ))}
          </ul>
        )}
        {list?.length ? (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify({ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: list.map((e, i) => ({ '@type': 'ListItem', position: i + 1, url: `${ORIGIN}${eventPath(e, lang)}` })) }).replace(/</g, '\\u003c') }}
          />
        ) : null}
      </div>
    </PublicPage>
  );
}
