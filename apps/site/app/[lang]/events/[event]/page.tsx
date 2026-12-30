import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { PublicPage } from '../../../../components/PublicPage';
import { eventLine, hostName, priceLine } from '../../../../components/Events';
import { LocalTime } from '../../../../components/LocalTime';
import { away } from '../../../../lib/addresses';
import { eventIdFrom, eventOne, eventPath, inApp, slugOf } from '../../../../lib/events';
import { cardOf } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';

async function load(segment: string) {
  const id = eventIdFrom(segment);
  return id ? eventOne(id) : null;
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string; event: string }> }): Promise<Metadata> {
  const { lang, event } = await params;
  const e = (await load(event))?.data?.event;
  if (!e) return { metadataBase: new URL(ORIGIN), title: `YuhEvents · ${company.name}`, robots: { index: false } };
  const url = `${ORIGIN}${eventPath(e, lang)}`;
  return {
    metadataBase: new URL(ORIGIN),
    title: `${e.title} · YuhEvents`,
    description: e.about ?? `An online event on YuhShi, hosted by ${hostName(e)}.`,
    alternates: { canonical: url },
    robots: e.ended ? { index: false } : undefined,
    openGraph: { type: 'website', siteName: company.name, title: e.title, description: e.about ?? undefined, url, images: cardOf(url), locale: lang },
  };
}

/** One public event (registers/events.v1.json publicPages): when, in your time zone; who hosts; Open in YuhShi; Add to calendar. */
export default async function EventPublicPage({ params }: { params: Promise<{ lang: string; event: string }> }) {
  const { lang, event } = await params;
  if (!eventIdFrom(event)) notFound();
  const r = await load(event);
  if (r?.status === 410) {
    return (
      <PublicPage pageId="yuhevents" lang={lang} title="This event was cancelled" inside>
        <p className="notice" role="status">The host cancelled this event. <a href={`${siteFolder(lang)}/events`}>See other events</a>.</p>
      </PublicPage>
    );
  }
  if (r && r.status !== 200 && !away(r)) notFound();
  const e = r?.data?.event;
  if (!e) {
    return (
      <PublicPage pageId="yuhevents" lang={lang} title="YuhEvents">
        <p className="notice" role="status">This event can’t be reached right now. Try again in a moment.</p>
      </PublicPage>
    );
  }
  // One address for each event: an old or shortened title in the address goes to the current one.
  if (!event.startsWith(`${slugOf(e.title)}-`)) redirect(eventPath(e, lang));
  const url = `${ORIGIN}${eventPath(e, lang)}`;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.title,
    description: e.about ?? undefined,
    startDate: e.startsAt,
    endDate: new Date(new Date(e.startsAt).getTime() + e.minutes * 60_000).toISOString(),
    eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
    eventStatus: 'https://schema.org/EventScheduled',
    location: { '@type': 'VirtualLocation', url },
    organizer: { '@type': 'Person', name: hostName(e), ...(e.host?.username ? { url: `${ORIGIN}/@${e.host.username}` } : {}) },
    isAccessibleForFree: !e.priceCents,
    offers: { '@type': 'Offer', url, price: ((e.priceCents ?? 0) / 100).toFixed(2), priceCurrency: 'USD', ...(e.ended ? { availability: 'https://schema.org/SoldOut' } : {}) },
    inLanguage: e.language ?? undefined,
    url,
  };
  return (
    <PublicPage pageId="yuhevents" lang={lang} title={e.title} inside>
      <div className="blog stack">
        {e.live ? <p className="notice" role="status"><strong>Live now.</strong> Open it in YuhShi to join.</p> : e.ended ? <p className="notice" role="status">This event has ended.</p> : null}
        <p className="lead"><LocalTime iso={e.startsAt} minutes={e.minutes} lang={lang} /></p>
        <p className="blog-meta">{eventLine(e, lang)} · {priceLine(e, lang)}</p>
        <p>Hosted by {e.host?.username ? <a href={`/@${e.host.username}`}>{hostName(e)}</a> : hostName(e)}</p>
        {e.about ? e.about.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>) : null}
        {e.ended ? null : (
          <div className="row">
            <a className="button primary" href={inApp(e)}>Open in YuhShi</a>
            <a className="button secondary" href={`${eventPath(e, lang)}/calendar`} download>Add to calendar</a>
          </div>
        )}
        <p className="blog-meta">
          {e.priceCents
            ? 'You buy the ticket in YuhShi, with an account that has finished the age check. In some countries it costs less. If the host cancels, you get all your money back.'
            : 'Going is free with a YuhShi account (adults who finished the age check).'}{' '}
          Only the host sees how many are going.
        </p>
        <p><a href={`${siteFolder(lang)}/events`}>More events</a></p>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />
      </div>
    </PublicPage>
  );
}
