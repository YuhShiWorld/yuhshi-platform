import { href, type Language } from '@yuhshi/registers';
import { dayDate, yuhshiDay } from '@yuhshi/registers/yuhshi-day';
import { parts } from '@yuhshi/tokens';

/** The next twenty years' dates, worked out from the one rule while the site is built. */
const DATES = Array.from({ length: 20 }, (_, i) => dayDate(yuhshiDay.when.firstYear + i));
/**
 * Runs before anything is drawn, so the line is there from the first moment and nothing on the page jumps: `soon` from
 * 30 days before, `on` on the day itself, by the reader's own calendar.
 */
export const dayScript = `(function(){var n=new Date(),a=Date.UTC(n.getFullYear(),n.getMonth(),n.getDate());${JSON.stringify(DATES)}.forEach(function(d){var k=(Date.parse(d)-a)/864e5;if(k>=0&&k<=${yuhshiDay.before.siteBannerDays})document.documentElement.setAttribute('data-day',k?'soon':'on')})})()`;

/** YuhShi Day's one line at the top of yuhshi.com (Master Blueprint L37), only in its 30 days and on the day. */
export function DayBanner({ lang }: { lang: string }) {
  const D = parts.day;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: dayScript }} />
      <aside className="day-line" aria-label="YuhShi Day" style={{ backgroundColor: D.sky, backgroundImage: D.skyImage, color: D.title }}>
        <a href={href('yuhshi-day', lang as Language)}>
          <span className="day-soon"><strong>YuhShi Day</strong> is the second Saturday of October</span>
          <span className="day-on"><strong>It is YuhShi Day.</strong> Meet anyone, anywhere</span>
        </a>
      </aside>
    </>
  );
}
