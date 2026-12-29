'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { violations } from '@yuhshi/registers/violations';
import { safety } from '@yuhshi/registers';
import { call } from '../lib/api';
import { breakable } from './CasesView';
import { Go } from './Go';

/**
 * YuhAds for staff (registers/ads.v1.json): the ads the checks could not be sure of, and running ads people reported.
 * A person approves or declines with a reason the business reads. A rule the checks are sure of can't be waived here,
 * and nobody decides about a business they are in.
 */
type Check = { id: string; state: 'ok' | 'fix' | 'team'; why?: string; said?: string };
type Item = {
  id: string; business: string; maker: string | null; name: string; format: string; headline: string; words: string; more?: string[]; ai?: boolean; rights?: Array<{ what: string; who: string; until: string | null }>; video: string | null; tag: string | null; reward: string; lang: string; subject: string | null; searchWords: string[]; link: string | null; thing: { kind: string; title: string } | null;
  countries: string[]; /** Left out, whatever was chosen. */ countriesOut?: string[]; towns?: string[]; devices?: string[]; topics: string[]; checks: Check[]; state: 'team' | 'running'; sentAt: string | null; picture: string | null; pictureHeld: boolean; reports: Array<{ reason: string; note: string | null }>; canAct: boolean; /** One ad over several formats: how many of them wait here, this one included. */ together?: number;
  cards: Array<{ id: string; headline: string; link: string | null; thing: { kind: string; title: string } | null; picture: string | null; pictureHeld: boolean }>; button: string | null; fields: string[]; questions: string[]; privacyUrl: string | null;
};
type Areas = { days: number; areas: Array<{ place: string; could: number; shown: number }> };
type Loaded = { /** Formats a check still held back when all were approved at once. */ notDone?: number; items: Item[]; running: number; reasons: string[]; steps: Array<{ id: string; did: 'approve' | 'decline' | 'stop'; reason: string | null; note: string | null; by: string | null; at: string }> };
const FORMAT: Record<string, string> = { listing: 'Promoted listing', event: 'Promoted event', lesson: 'Promoted YuhLesson or YuhShi Course', window: 'Country window', search: 'Search ad', break: 'Between YuhHop matches', glint: 'Sponsored YuhGlint', mission: 'Sponsored mission', vista: 'Promoted wide video', app: 'Promoted app', service: 'Promoted service', experience: 'Promoted experience', post: 'Promoted post', today: 'Phrase of the day sponsor', letter: 'YuhLetter sponsor',
  photo: 'Photo ad', video: 'Video ad', carousel: 'Carousel', collection: 'Collection', slideshow: 'Slideshow', boost: 'Boosted YuhGlint', shop: 'Shop ad', lead: 'Form ad', message: 'Conversation ad', yarn: 'Between YuhYarns', instream: 'In a long video' };
const FIELD: Record<string, string> = { name: 'name', email: 'email', phone: 'phone number', city: 'city', country: 'country', company: 'company', job: 'job title' };
const BUTTON: Record<string, string> = { learnMore: 'Learn more', shopNow: 'Shop now', signUp: 'Sign up', book: 'Book', getApp: 'Get the app', watchMore: 'Watch more', sendMessage: 'Send a message', seeMenu: 'See the menu', contactUs: 'Contact us', download: 'Download' };
const CHECK: Record<string, string> = { words: 'Kind Words', label: 'Says “Ad”', sizes: 'Sizes and lengths', scams: 'Scams', landing: 'What it opens', claims: 'Claims', countries: 'Country rules', audience: 'Audience' };
const WHY: Record<string, string> = { aiPicture: 'a picture made with AI beside something real', unfair: 'it shuts people out of a job or a home', rights: 'a right has ended', takenOut: 'the business took it out of its ads', takenOutByUs: 'YuhShi took it out of every ad', noAnswer: 'the page did not open three times in a row', askPrivate: 'it asks about something private', first: 'the first ad of this business', language: 'the word lists don’t cover this language', picture: 'the picture has to be looked at', newPage: 'a page YuhShi hasn’t seen before', moved: 'the page now leads somewhere else', closed: 'the page didn’t open', other: 'its subject is “Something else”', brand: 'it may look as if it comes from YuhShi', claim: 'a claim', reward: 'the reward of a mission has to be read' };
const REASON: Record<string, string> = { misleading: 'Not clear or not true', scam: 'Looks like a scam', landing: 'The page isn’t what the ad says, or isn’t safe', picture: 'The picture can’t be used', subject: 'A subject YuhShi doesn’t allow', country: 'Not allowed in a country it chose', words: 'Breaks Kind Words', brand: 'A name or logo that isn’t theirs' };
const PLACE: Record<string, string> = { market: 'YuhMarket', country: 'Country pages', events: 'YuhEvents', learn: 'YuhLearn', search: 'Search', hop: 'YuhHop', sets: 'YuhVids', missions: 'YuhMissions', watch: 'YuhVista', end: 'End of a set', home: 'YuhHome', store: 'YuhStore', work: 'YuhWork', explore: 'YuhExplore', kin: 'YuhKin', space: 'YuhSpace', today: 'Phrase of the day', letter: 'YuhLetter', yarns: 'Between YuhYarns', instream: 'Inside long videos' };
const DID = { approve: 'Approved', decline: 'Declined', stop: 'Stopped' } as const;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const place = (c: string) => new Intl.DisplayNames('en', { type: 'region' }).of(c) ?? c;
const language = (l: string) => new Intl.DisplayNames('en', { type: 'language' }).of(l) ?? l;

export function AdsView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/ads');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>YuhAds</h1>
        <p className="muted">Ads the checks aren’t sure of, and ads people reported. Answer within 24 hours.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : (
        <>
          <p className="muted">{data.running === 1 ? '1 ad is running.' : `${data.running} ads are running.`}</p>
          {data.items.length ? data.items.map((i) => <AdCard key={i.id} item={i} reasons={data.reasons} onChange={setData} announce={announce} />) : <p className="message good">Nothing needs you.</p>}
          <StopsPart announce={announce} onStopped={() => void load()} />
          <AreasPart />
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.steps.map((s, n) => (
                  <li key={n}>
                    {DID[s.did]}
                    {s.reason ? `: ${(REASON[s.reason] ?? s.reason).toLowerCase()}` : ''}
                    {s.by ? <span dir="auto">{`, ${s.by}`}</span> : null}
                    <span className="muted">{`, ${when(s.at)}, number ending in ${s.id.slice(-8)}`}</span>
                    {s.note ? <p dir="auto">{s.note}</p> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

type Stop = { id: string; word: string | null; thing: { title: string | null } | null; at: string; by: string | null; mayEnd: boolean };
/** One word out of every business's ads at once (registers/ads.v1.json running.stops): how many stop is said first; someone else allows it again. */
function StopsPart({ announce, onStopped }: { announce: (words: string) => void; onStopped: () => void }) {
  const uid = useId();
  const [stops, setStops] = useState<Stop[] | null>(null);
  const [word, setWord] = useState('');
  const [count, setCount] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setProblem('');
    const r = await call<{ stops: Stop[] }>('GET', '/internal/v1/ads/stops');
    if (r.ok) setStops(r.stops);
    else setProblem(r.message);
  }, []);
  const go = async (sure: boolean) => {
    setBusy(true);
    setProblem('');
    const r = await call<{ count?: number; stopped?: number; stops?: Stop[] }>('POST', '/internal/v1/ads/stops', { word, ...(sure ? { sure } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    if (!sure) return setCount(r.count ?? 0);
    setStops(r.stops ?? []);
    setCount(null);
    setWord('');
    announce(`Taken out. ${r.stopped === 1 ? '1 ad' : `${r.stopped ?? 0} ads`} stopped, and each business was told why.`);
    onStopped();
  };
  const allow = async (s: Stop) => {
    setBusy(true);
    setProblem('');
    const r = await call<{ stops: Stop[] }>('DELETE', `/internal/v1/ads/stops/${encodeURIComponent(s.id)}`);
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    setStops(r.stops);
    announce('Allowed again. Its ads go through the checks and run on by themselves.');
    onStopped();
  };
  return (
    <details onToggle={(e) => { if (e.currentTarget.open && !stops) void load(); }}>
      <summary>Take a word out of every ad</summary>
      <div className="stack">
        <p className="muted">For an emergency. Every ad of every business with these words stops at once, new ones too, until someone else allows it again.</p>
        <div className="field">
          <label htmlFor={`${uid}-w`}>A word or a few</label>
          <input id={`${uid}-w`} type="text" dir="auto" maxLength={60} value={word} onChange={(e) => { setWord(e.target.value); setCount(null); }} />
        </div>
        {count === null ? (
          <div className="row"><Go look="secondary" busy={busy} needs={[[word.trim().length > 1, 'Write the word first.', `${uid}-w`]]} onClick={() => void go(false)}>Find the ads</Go></div>
        ) : (
          <>
            <p role="status">{count === 0 ? 'No ad that is running has it. New ads with it would be stopped.' : count === 1 ? '1 ad would stop.' : `${count.toLocaleString('en-GB')} ads would stop.`}</p>
            <div className="row">
              <Go look="danger" busy={busy} needs={[]} onClick={() => void go(true)}>Take it out</Go>
              <Go look="secondary" busy={busy} needs={[]} onClick={() => setCount(null)}>Cancel</Go>
            </div>
          </>
        )}
        {problem ? <p className="error" role="alert">{problem}</p> : null}
        {stops?.length ? (
          <ul>
            {stops.map((s) => (
              <li key={s.id}>
                <strong dir="auto">{s.word ?? s.thing?.title ?? 'A product'}</strong>
                <span className="muted">{`, ${when(s.at)}`}{s.by ? <>, by <span dir="ltr" className="break">{breakable(`@${s.by}`)}</span></> : null}</span>
                {s.mayEnd ? <div className="row"><Go look="secondary" busy={busy} needs={[]} label={`Allow again: ${s.word ?? ''}`} onClick={() => void allow(s)}>Allow again</Go></div> : <p className="muted">You took it out, so someone else allows it again.</p>}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </details>
  );
}

/** How full each area is: two totals for each area and day, with nothing about a person (registers/ads.v1.json areas). */
function AreasPart() {
  const [d, setD] = useState<Areas | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Areas>('GET', '/internal/v1/ads/areas');
    if (r.ok) setD(r);
    else setError(r.message);
  }, []);
  return (
    <details onToggle={(e) => { if (e.currentTarget.open && !d) void load(); }}>
      <summary>How full each area is</summary>
      {error ? <p className="error" role="alert">{error}</p> : !d ? <p role="status" className="muted">Loading</p> : (
        <>
          <p className="muted">{`On average over the last ${d.days} full days, all businesses together. These are totals only: YuhShi keeps nothing here about who was looking.`}</p>
            <ul>
              {[...d.areas].sort((a, b) => (PLACE[a.place] ?? a.place).localeCompare(PLACE[b.place] ?? b.place)).map((a) => (
                <li key={a.place}>
                  <strong>{PLACE[a.place] ?? a.place}</strong>
                  {a.could ? `: room for ${a.could.toLocaleString('en-GB')} ${a.could === 1 ? 'ad' : 'ads'} a day, ${a.shown.toLocaleString('en-GB')} shown (${Math.round((a.shown / a.could) * 100)}%)` : ': nothing counted yet'}
                </li>
              ))}
            </ul>
        </>
      )}
    </details>
  );
}

function AdCard({ item: i, reasons, onChange, announce }: { item: Item; reasons: string[]; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [declining, setDeclining] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const running = i.state === 'running';
  const several = !running && (i.together ?? 0) > 1 ? i.together! : 0;
  const [all, setAll] = useState(true);
  const both = several > 0 && all;
  // Misleading ads, scams, banned things and someone else's brand can count; what only has to be put right never does.
  const [counts, setCounts] = useState(false);
  const canCount = Boolean((violations.adRules as Record<string, string | null>)[reason]);
  const act = async (did: 'approve' | 'decline') => {
    if (did === 'decline' && !reason) return setProblem('Choose the reason. The business reads it.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/ads/${encodeURIComponent(i.id)}`, { did, ...(did === 'decline' ? { reason, note: note.trim(), ...(canCount && counts ? { counts: true } : {}) } : {}), ...(both ? { together: true } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(r.notDone ? `Approved, except ${r.notDone === 1 ? '1 format a check holds back. It is' : `${r.notDone} formats a check holds back. They are`} still in the list.` : both ? (did === 'approve' ? `All ${several} formats approved. They can show now.` : `All ${several} formats declined. The business gets one notice.`) : did === 'approve' ? 'Approved. It can show now.' : 'Declined. The business gets a notice.');
  };
  const unsure = i.checks.filter((c) => c.state === 'team');
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`} dir="auto">
          {i.headline || i.thing?.title || i.name}
        </h2>
        {i.words ? <p dir="auto">{i.words}</p> : null}
        {i.more?.length ? <><p><strong>Its other words</strong></p><ul>{i.more.map((x) => <li key={x} dir="auto">{x}</li>)}</ul></> : null}
        {i.ai ? <p>The business says this picture was made with AI. Does it show the product, place or service as it is?</p> : null}
        {i.rights?.length ? <p>{`Rights: ${i.rights.map((r) => `${r.what} by ${r.who}${r.until ? `, until ${r.until}` : ''}`).join('; ')}`}</p> : null}
        <p className="muted">
          {`${FORMAT[i.format] ?? i.format}, in ${language(i.lang)}, for `}
          <strong dir="auto">{i.business}</strong>
          {i.maker ? <>, by <span dir="ltr" className="break">{breakable(`@${i.maker}`)}</span></> : null}
          {i.sentAt ? `, ${when(i.sentAt)}` : ''}
        </p>
      </div>
      {i.picture ? <img src={`/internal/v1/ads/${encodeURIComponent(i.id)}/picture`} alt={`The picture of the ad: ${i.headline}`} style={{ maxWidth: '100%', maxHeight: 360, objectFit: 'contain' }} /> : null}
      {i.video ? <video className="review-video" src={`/internal/v1/ads/${encodeURIComponent(i.id)}/video`} controls muted preload="metadata" aria-label="The video of the ad" /> : null}
      {i.tag ? <p dir="auto">{`Mission on the YuhTopic “${i.tag}”. Reward: ${i.reward}`}</p> : null}
      {i.pictureHeld ? <p className="message attention">The picture check wants a person to look at this picture. Approving the ad shows it.</p> : null}
      {i.link ? (
        <p>
          Opens{' '}
          <a href={i.link} target="_blank" rel="noopener noreferrer nofollow" className="break" dir="ltr">
            {i.link.replace(/([/.-])/g, '$1\u200b')}
          </a>
        </p>
      ) : i.thing ? (
        <p dir="auto">{`Opens the ${i.thing.kind === 'listing' ? 'listing' : i.thing.kind} “${i.thing.title}”`}</p>
      ) : null}
      {i.cards?.length ? (
        <ol className="stack" aria-label="Cards" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {i.cards.map((c, n) => (
            <li key={c.id} className="stack">
              <strong dir="auto">{`Card ${n + 1}: ${c.headline || c.thing?.title || 'no headline'}`}</strong>
              {c.picture ? <img src={`/internal/v1/ads/${encodeURIComponent(i.id)}/cards/${encodeURIComponent(c.id)}/picture`} alt={`The picture of card ${n + 1}: ${c.headline}`} style={{ maxWidth: '100%', maxHeight: 240, objectFit: 'contain' }} /> : null}
              {c.pictureHeld ? <p className="message attention">The picture check wants a person to look at this card’s picture.</p> : null}
              {c.link ? <a href={c.link} target="_blank" rel="noopener noreferrer nofollow" className="break" dir="ltr">{c.link.replace(/([/.-])/g, '$1\u200b')}</a> : c.thing ? <p className="muted">{`Opens ${c.thing.title}`}</p> : null}
            </li>
          ))}
        </ol>
      ) : null}
      {i.fields?.length || i.questions?.length ? (
        <div className="stack">
          <p>{`The form asks for: ${[...(i.fields ?? []).map((f) => FIELD[f] ?? f), ...(i.questions ?? []).map((q) => `“${q}”`)].join(', ')}.`}</p>
          {i.privacyUrl ? <p>Privacy page: <a href={i.privacyUrl} target="_blank" rel="noopener noreferrer nofollow" className="break" dir="ltr" style={{ display: 'block' }}>{i.privacyUrl.replace(/([/.-])/g, '$1\u200b')}</a></p> : <p className="message attention">No privacy page.</p>}
        </div>
      ) : null}
      {i.button ? <p className="muted">{`Button: ${BUTTON[i.button] ?? i.button}`}</p> : null}
      <p className="muted">{`${i.countries.length ? i.countries.map(place).join(', ') : 'Everywhere YuhAds is open'}${i.countriesOut?.length ? `, but not ${i.countriesOut.map(place).join(', ')}` : ''}.${i.towns?.length ? ` Only beside something about ${i.towns.join(', ')}.` : ''}${i.devices?.length ? ` Only on: ${i.devices.join(', ')}.` : ''} Subject: ${i.subject ?? 'its own'}.${i.searchWords.length ? ` Search words: ${i.searchWords.join(', ')}.` : ''}`}</p>
      {unsure.length ? (
        <div className="message attention">
          <p>A person is asked because of:</p>
          <ul>
            {unsure.map((c) => (
              <li key={c.id}>{`${CHECK[c.id] ?? c.id}: ${WHY[c.why ?? ''] ?? c.why ?? 'not sure'}${c.said ? ` (${c.said})` : ''}`}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {i.reports.length ? (
        <div className="message attention">
          <p>{`Running, and reported by ${i.reports.length === 1 ? '1 person' : `${i.reports.length} people`}:`}</p>
          <ul>
            {i.reports.map((r, n) => (
              <li key={n} dir="auto">
                {safety.reasons.find((x) => x.id === r.reason)?.words.en ?? r.reason}
                {r.note ? `: ${r.note}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!i.canAct ? (
        <p className="muted">You are in this business, so someone else decides.</p>
      ) : (
        <>
          {declining ? (
            <>
              <div className="field">
                <label htmlFor={`${uid}-r`}>Reason</label>
                <select id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="">Choose one</option>
                  {[...reasons].sort((a, b) => (REASON[a] ?? a).localeCompare(REASON[b] ?? b)).map((r) => (
                    <option key={r} value={r}>
                      {REASON[r] ?? r}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${uid}-n`}>What to change (the business reads this)</label>
                <textarea id={`${uid}-n`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              {canCount ? (
                <label className="check">
                  <input type="checkbox" checked={counts} onChange={(e) => setCounts(e.target.checked)} />
                  <span>
                    It breaks the rules: count it as a violation for the business
                    <span className="muted small block">The first is a warning. After that its ads are off for longer each time. Leave this empty for an honest mistake.</span>
                  </span>
                </label>
              ) : null}
            </>
          ) : null}
          {several ? (
            <label className="check">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
              <span>{`Decide for all ${several} formats of this ad that wait here. They have the same maker and open the same thing.`}</span>
            </label>
          ) : null}
          <div className="row">
            {declining ? (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('decline')}>
                  {running ? 'Stop the ad' : both ? `Decline all ${several}` : 'Decline'}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => { setDeclining(false); setProblem(''); }}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('approve')}>
                  {running ? 'Keep it running' : both ? `Approve all ${several}` : 'Approve'}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setDeclining(true)}>
                  {running ? 'Stop it' : 'Decline'}
                </button>
              </>
            )}
          </div>
        </>
      )}
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
}
