'use client';

import { useEffect, useState } from 'react';
import type { LetterMine, LetterStart } from '../lib/letter';

const cap = (d: string) => d[0]!.toUpperCase() + d.slice(1);

/** YuhLetter's choices: topics, day, hour and time zone. Works without scripts; with them your time zone is filled in. */
export function LetterForm({ lang, start, zones, mine, privateKey }: { lang: string; start: LetterStart; zones: string[]; mine?: LetterMine; privateKey?: string }) {
  const [zone, setZone] = useState(mine?.timeZone ?? 'UTC');
  useEffect(() => {
    if (mine) return;
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (here && zones.includes(here)) setZone(here);
  }, [mine, zones]);
  return (
    <form className="pledge" method="post" action="/api/letter">
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="step" value={mine ? 'change' : 'start'} />
      {privateKey ? <input type="hidden" name="key" value={privateKey} /> : null}
      {mine ? null : (
        <div className="field">
          <label htmlFor="letter-email">Your email</label>
          <input id="letter-email" name="email" type="email" required maxLength={254} autoComplete="email" aria-describedby="letter-email-hint" />
          <p id="letter-email-hint" className="hint">We send one email to confirm. Nothing else comes until you do.</p>
        </div>
      )}
      <fieldset className="letter-topics">
        <legend>What you want to hear about</legend>
        {start.topics.map((t) => (
          <label key={t.id} className="check">
            <input type="checkbox" name="topics" value={t.id} defaultChecked={mine ? mine.topics.includes(t.id) : true} />
            <span>{t.name}</span>
          </label>
        ))}
        <p className="hint">Safety news always comes, whatever you choose.</p>
      </fieldset>
      <div className="field">
        <label htmlFor="letter-day">Day</label>
        <select id="letter-day" name="day" defaultValue={mine?.day ?? 'monday'}>
          {start.days.map((d) => <option key={d} value={d}>{cap(d)}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="letter-hour">Time</label>
        <select id="letter-hour" name="hour" defaultValue={String(mine?.hour ?? 8)}>
          {start.hours.map((h) => <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="letter-zone">Time zone</label>
        <select id="letter-zone" name="timeZone" value={zone} onChange={(e) => setZone(e.target.value)}>
          {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
        </select>
      </div>
      <div>
        <button type="submit" className="primary">{mine ? 'Save' : 'Get YuhLetter'}</button>
      </div>
    </form>
  );
}

