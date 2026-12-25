'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { safety } from '@yuhshi/registers';
import { call } from '../lib/api';
import { breakable } from './CasesView';

/**
 * YuhAds for staff (registers/ads.v1.json): the ads the checks could not be sure of, and running ads people reported.
 * A person approves or declines with a reason the business reads. A rule the checks are sure of can't be waived here,
 * and nobody decides about a business they are in.
 */
type Check = { id: string; state: 'ok' | 'fix' | 'team'; why?: string; said?: string };
type Item = {
  id: string; business: string; maker: string | null; name: string; format: string; headline: string; words: string; video: string | null; tag: string | null; reward: string; lang: string; subject: string | null; searchWords: string[]; link: string | null; thing: { kind: string; title: string } | null;
  countries: string[]; topics: string[]; checks: Check[]; state: 'team' | 'running'; sentAt: string | null; picture: string | null; pictureHeld: boolean; reports: Array<{ reason: string; note: string | null }>; canAct: boolean;
  cards: Array<{ id: string; headline: string; link: string | null; thing: { kind: string; title: string } | null; picture: string | null; pictureHeld: boolean }>; button: string | null; fields: string[]; questions: string[]; privacyUrl: string | null;
};
type Loaded = { items: Item[]; running: number; reasons: string[]; steps: Array<{ id: string; did: 'approve' | 'decline' | 'stop'; reason: string | null; note: string | null; by: string | null; at: string }> };
const FORMAT: Record<string, string> = { listing: 'Promoted listing', event: 'Promoted event', lesson: 'Promoted YuhLesson or YuhCourse', window: 'Country window', search: 'Search ad', break: 'Between YuhHop matches', glint: 'Sponsored YuhGlint', mission: 'Sponsored mission', vista: 'Promoted wide video', app: 'Promoted app', service: 'Promoted service', experience: 'Promoted experience', post: 'Promoted post', today: 'Phrase of the day sponsor', letter: 'YuhLetter sponsor',
  photo: 'Photo ad', video: 'Video ad', carousel: 'Carousel', collection: 'Collection', slideshow: 'Slideshow', boost: 'Boosted YuhGlint', shop: 'Shop ad', lead: 'Form ad', message: 'Conversation ad', yarn: 'Between YuhYarns', instream: 'In a long video' };
const FIELD: Record<string, string> = { name: 'name', email: 'email', phone: 'phone number', city: 'city', country: 'country', company: 'company', job: 'job title' };
const BUTTON: Record<string, string> = { learnMore: 'Learn more', shopNow: 'Shop now', signUp: 'Sign up', book: 'Book', getApp: 'Get the app', watchMore: 'Watch more', sendMessage: 'Send a message', seeMenu: 'See the menu', contactUs: 'Contact us', download: 'Download' };
const CHECK: Record<string, string> = { words: 'Kind Words', label: 'Says “Ad”', sizes: 'Sizes and lengths', scams: 'Scams', landing: 'What it opens', claims: 'Claims', countries: 'Country rules', audience: 'Audience' };
const WHY: Record<string, string> = { first: 'the first ad of this business', language: 'the word lists don’t cover this language', picture: 'the picture has to be looked at', newPage: 'a page YuhShi hasn’t seen before', moved: 'the page now leads somewhere else', closed: 'the page didn’t open', other: 'its subject is “Something else”', brand: 'it may look as if it comes from YuhShi', claim: 'a claim', reward: 'the reward of a mission has to be read' };
const REASON: Record<string, string> = { misleading: 'Not clear or not true', scam: 'Looks like a scam', landing: 'The page isn’t what the ad says, or isn’t safe', picture: 'The picture can’t be used', subject: 'A subject YuhShi doesn’t allow', country: 'Not allowed in a country it chose', words: 'Breaks Kind Words', brand: 'A name or logo that isn’t theirs' };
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

function AdCard({ item: i, reasons, onChange, announce }: { item: Item; reasons: string[]; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [declining, setDeclining] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const running = i.state === 'running';
  const act = async (did: 'approve' | 'decline') => {
    if (did === 'decline' && !reason) return setProblem('Choose the reason. The business reads it.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/ads/${encodeURIComponent(i.id)}`, { did, ...(did === 'decline' ? { reason, note: note.trim() } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'approve' ? 'Approved. It can show now.' : 'Declined. The business gets a notice.');
  };
  const unsure = i.checks.filter((c) => c.state === 'team');
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`} dir="auto">
          {i.headline || i.thing?.title || i.name}
        </h2>
        {i.words ? <p dir="auto">{i.words}</p> : null}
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
      <p className="muted">{`${i.countries.length ? i.countries.map(place).join(', ') : 'Everywhere YuhAds is open'}. Subject: ${i.subject ?? 'its own'}.${i.searchWords.length ? ` Search words: ${i.searchWords.join(', ')}.` : ''}`}</p>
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
            </>
          ) : null}
          <div className="row">
            {declining ? (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('decline')}>
                  {running ? 'Stop the ad' : 'Decline'}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => { setDeclining(false); setProblem(''); }}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('approve')}>
                  {running ? 'Keep it running' : 'Approve'}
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
