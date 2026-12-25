import { siteFolder } from '@yuhshi/registers';
import { events as E } from '@yuhshi/registers/events';
import { countryName } from '@yuhshi/geo';
import { LocalTime } from './LocalTime';
import { eventPath, type PublicEvent } from '../lib/events';

/** The kinds of event, in plain words (the app's words for registers/events.v1.json topics). */
export const TOPIC_WORDS: Record<string, string> = {
  workshop: 'Workshop',
  'cultural-night': 'Cultural night',
  language: 'Language practice',
  music: 'Music',
  food: 'Food and cooking',
  talk: 'Talk',
  storytelling: 'Storytelling',
  celebration: 'Celebration',
};
const placeName = (code: string | null, lang: string) => (code ? countryName(code, lang) : null);

/** What it costs: the host's own price. Some people pay less, at the price level where they live. */
export const priceLine = (e: PublicEvent, lang: string) => (e.priceCents ? `Ticket ${new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD', minimumFractionDigits: e.priceCents % 100 ? 2 : 0 }).format(e.priceCents / 100)}` : 'Free');
/** Kind, place and length in one quiet line; never a count. */
export const eventLine = (e: PublicEvent, lang: string) => [TOPIC_WORDS[e.topic] ?? e.topic, placeName(e.place, lang), `${e.minutes} min`, 'online'].filter(Boolean).join(' · ');
export const hostName = (e: PublicEvent) => e.host?.displayName ?? (e.host?.username ? `@${e.host.username}` : 'Someone on YuhShi');

export function EventCard({ e, lang }: { e: PublicEvent; lang: string }) {
  return (
    <article className="blog-card" data-part="card">
      {e.live ? <p className="blog-meta"><strong>Live now</strong></p> : null}
      <h3><a href={eventPath(e, lang)}>{e.title}</a></h3>
      <p><LocalTime iso={e.startsAt} minutes={e.minutes} lang={lang} /></p>
      <p className="blog-meta">{eventLine(e, lang)} · {priceLine(e, lang)} · hosted by {hostName(e)}</p>
    </article>
  );
}

export function TopicLinks({ lang, chosen }: { lang: string; chosen?: string }) {
  return (
    <nav aria-label="Kinds of event">
      <ul className="blog-chips">
        <li><a href={`${siteFolder(lang)}/events`} aria-current={chosen ? undefined : 'page'}>All</a></li>
        {[...E.topics].sort((a, b) => (TOPIC_WORDS[a] ?? a).localeCompare(TOPIC_WORDS[b] ?? b, lang)).map((t) => (
          <li key={t}><a href={`${siteFolder(lang)}/events?topic=${t}`} aria-current={chosen === t ? 'page' : undefined}>{TOPIC_WORDS[t] ?? t}</a></li>
        ))}
      </ul>
    </nav>
  );
}
