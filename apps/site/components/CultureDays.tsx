import { words } from '@yuhshi/i18n';
import { cultureDaysAhead, dateIn } from '@yuhshi/registers/culture-days';

const MOST = 6;
/** A place's coming culture days on its page (registers/culture-days.v1.json): the date, the day and what it means. */
export function CultureDays({ place, zone, lang }: { place: string; zone: string | undefined; lang: string }) {
  const w = words(lang);
  const days = cultureDaysAhead(place, dateIn(zone, new Date())).slice(0, MOST);
  if (!days.length) return null;
  return (
    <>
      <h2>{w.t('cultureDays.ui.title')}</h2>
      <ul className="fact-list">
        {days.map((x) => (
          <li key={x.day.id}>
            <strong>{w.t(`cultureDays.${x.day.words}` as never)}</strong> · <time dateTime={x.date}>{w.date(`${x.date}T12:00:00Z`, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</time>
            <br />
            {w.t(`cultureDays.${x.day.words}.about` as never, { country: w.country(place) } as never)}
            {x.day.mayMove ? <span className="blog-meta"> {w.t('cultureDays.ui.mayMove')}</span> : null}
          </li>
        ))}
      </ul>
    </>
  );
}
