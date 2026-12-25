'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { safety } from '@yuhshi/registers';
import type { Question } from '@yuhshi/registers/insights';
import { call } from '../lib/api';
import { breakable } from './CasesView';

/**
 * YuhSurvey for staff (registers/insights.v1.json): every survey before people see it, open ones people reported, and
 * answers that need a person. Whose answers they are is never shown, and nobody decides about a business they are in.
 */
type Item = {
  id: string; kind: 'survey' | 'test'; address: string | null; pictures: Array<{ id: string; status: string; width: number; height: number }>; at: string; state: 'team' | 'open'; business: string; businessKind: string; businessCountry: string | null; lowFee: boolean; registered: string; maker: string | null; title: string; purpose: string; lang: string; countries: string[]; questions: Question[]; minutes: number; payCents: number; hourCents: number; people: number; sentAt: string | null;
  flags: string[]; reports: Array<{ reason: string; note: string | null }>; canAct: boolean;
};
type AnswerSet = { id: string; title: string; business: string; state: 'look' | 'appealed'; signs: string[]; seconds: number; minutes: number; payCents: number; reason: string | null; appeal: string | null; answers: Array<{ ask: string; said: string | null }>; canAct: boolean };
type Loaded = { items: Item[]; answers: AnswerSet[]; reasons: string[]; refuse: string[]; steps: Array<{ id: string; did: keyof typeof DID; reason: string | null; note: string | null; by: string | null; at: string }> };
const DID = { approve: 'Survey approved', decline: 'Survey declined', stop: 'Survey stopped', pay: 'Answers paid', refuse: 'Answers refused' } as const;
const FLAG: Record<string, string> = { unsafe: 'a task may ask people to sign in, pay, install something or say who they are', identity: 'a question may ask who or where someone is', sensitive: 'health, sex, politics or religion' };
const SIGN: Record<string, string> = { fast: 'Sent much faster than the questions can be read', same: 'The same answer to every question', reported: 'The business asked us to look' };
const REASON: Record<string, string> = {
  unsafe: 'Asks people to sign in, pay, install something or say who they are',
  identity: 'Asks who or where someone is', sensitive: 'Health, sex, politics or religion', misleading: 'What it is for isn’t clear or true', length: 'Takes longer than it says', unclear: 'Questions are hard to understand', words: 'Breaks Kind Words',
  notRead: 'The questions weren’t read', nonsense: 'The words don’t answer the questions', unkind: 'Breaks Kind Words in the answers',
};
const KIND: Record<string, string> = { one: 'choose one', several: 'choose several', scale: '1 to 5', words: 'their own words', task: 'a task to do' };
const usd = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const place = (c: string) => new Intl.DisplayNames('en', { type: 'region' }).of(c) ?? c;
const language = (l: string) => new Intl.DisplayNames('en', { type: 'language' }).of(l) ?? l;
const byName = (a: string, b: string) => (REASON[a] ?? a).localeCompare(REASON[b] ?? b);

export function SurveysView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/surveys');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>Surveys</h1>
        <p className="muted">New surveys and user tests from businesses, open ones people reported, and answers that need a person. Answer within 24 hours.</p>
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
          {!data.items.length && !data.answers.length ? <p className="message good">Nothing needs you.</p> : null}
          {data.items.map((i) => <SurveyCard key={`${i.id}-${i.at}`} item={i} reasons={data.reasons} onChange={setData} announce={announce} />)}
          {data.answers.map((a) => <AnswerCard key={a.id} item={a} reasons={data.refuse} onChange={setData} announce={announce} />)}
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

/** The reason and, for a survey, what to change: asked for before a no is sent. */
function No({ reasons, reason, setReason, note, setNote }: { reasons: string[]; reason: string; setReason: (v: string) => void; note?: string; setNote?: (v: string) => void }) {
  const uid = useId();
  return (
    <>
      <div className="field">
        <label htmlFor={`${uid}-r`}>Reason</label>
        <select id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Choose one</option>
          {[...reasons].sort(byName).map((r) => (
            <option key={r} value={r}>
              {REASON[r] ?? r}
            </option>
          ))}
        </select>
      </div>
      {setNote ? (
        <div className="field">
          <label htmlFor={`${uid}-n`}>What to change (the business reads this)</label>
          <textarea id={`${uid}-n`} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      ) : null}
    </>
  );
}

function SurveyCard({ item: i, reasons, onChange, announce }: { item: Item; reasons: string[]; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [low, setLow] = useState(i.lowFee);
  const [saying, setSaying] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const open = i.state === 'open';
  const mayBeLow = !open && (i.businessKind === 'nonprofit' || i.businessKind === 'education');
  const act = async (did: 'approve' | 'decline') => {
    if (did === 'decline' && !reason) return setProblem('Choose the reason. The business reads it.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/surveys/${encodeURIComponent(i.id)}`, { did, at: i.at, ...(did === 'decline' ? { reason, note: note.trim() } : mayBeLow ? { lowFee: low } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'approve' ? (open ? 'It stays open.' : 'Approved. The business can pay for it and open it.') : open ? 'Closed. Everyone who answered is still paid.' : 'Declined. The business gets a notice.');
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`} dir="auto">
          {i.title}
        </h2>
        <p className="muted">
          {i.kind === 'test' ? 'User test. ' : ''}
          {`In ${language(i.lang)}, for `}
          <strong dir="auto">{i.business}</strong>
          {i.businessCountry ? ` (${place(i.businessCountry)})` : ''}
          {i.maker ? <>, by <span dir="ltr" className="break">{breakable(`@${i.maker}`)}</span></> : null}
          {i.sentAt ? `, ${when(i.sentAt)}` : ''}
        </p>
      </div>
      <p dir="auto" style={{ whiteSpace: 'pre-line' }}>{i.purpose}</p>
      {i.address ? (
        <p>
          {'People try this page. Open it and go through every task first: '}
          <a href={i.address} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" className="break">
            {i.address}
          </a>
        </p>
      ) : null}
      {i.pictures.length ? (
        <div className="row">
          {i.pictures.map((p, n) => (
            <img key={p.id} src={`/internal/v1/surveys/${encodeURIComponent(i.id)}/pictures/${encodeURIComponent(p.id)}?w=1280`} alt={`Picture ${n + 1} of ${i.pictures.length} people try`} style={{ maxWidth: '100%', maxHeight: 480, objectFit: 'contain' }} />
          ))}
        </div>
      ) : null}
      <ol dir="auto">
        {i.questions.map((q, n) => (
          <li key={n}>
            {q.ask}
            <span className="muted">{` (${KIND[q.kind]}${q.skip ? ', may be skipped' : ''})`}</span>
            {q.options.length ? <span className="muted">{`: ${q.options.join(' · ')}`}</span> : null}
          </li>
        ))}
      </ol>
      <p>{`${many(i.people, 'person', 'people')}, ${many(i.minutes, 'minute')}, ${usd(i.payCents)} each (${usd(i.hourCents)} an hour). ${i.countries.length ? i.countries.map(place).join(', ') : 'Every country'}.`}</p>
      {i.flags.length ? <p className="message attention">{`Look closely: ${i.flags.map((f) => FLAG[f] ?? f).join('; ')}.`}</p> : null}
      {i.reports.length ? (
        <div className="message attention">
          <p>{`Open, and reported by ${many(i.reports.length, 'person', 'people')}:`}</p>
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
          {mayBeLow ? (
            <div className="stack">
              <p>{i.registered ? <>It says it is registered: <strong dir="auto">{i.registered}</strong>. Look it up in that register first.</> : 'It gave no registration, so it pays the usual fee of 35%.'}</p>
              {i.registered || low ? (
                <label className="check">
                  <input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} /> I found it in the register: a registered non-profit or a university (25%)
                </label>
              ) : null}
            </div>
          ) : null}
          {saying ? <No reasons={reasons} reason={reason} setReason={setReason} note={note} setNote={setNote} /> : null}
          {problem ? (
            <p className="error" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="row">
            {saying ? (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('decline')}>
                  {open ? 'Close it' : 'Decline'}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => { setSaying(false); setProblem(''); }}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('approve')}>
                  {open ? 'It’s fine' : 'Approve'}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setSaying(true)}>
                  {open ? 'Close it' : 'Decline'}
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function AnswerCard({ item: a, reasons, onChange, announce }: { item: AnswerSet; reasons: string[]; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  const [saying, setSaying] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (did: 'pay' | 'refuse') => {
    if (did === 'refuse' && !reason) return setProblem('Choose the reason. The person reads it.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/surveys/answers/${encodeURIComponent(a.id)}`, { did, ...(did === 'refuse' ? { reason } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'pay' ? 'Paid.' : a.state === 'appealed' ? 'Not paid. The answers are deleted.' : 'Not paid. They can ask someone else to look within 7 days.');
  };
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`}>{a.state === 'appealed' ? 'Asked again: someone’s answers' : 'Someone’s answers'}</h2>
        <p className="muted">
          <span dir="auto">{a.title}</span>
          {`, for `}
          <strong dir="auto">{a.business}</strong>
          {`. Sent after ${a.seconds < 90 ? many(a.seconds, 'second') : many(Math.round(a.seconds / 60), 'minute')} of ${many(a.minutes, 'minute')}. Pay: ${usd(a.payCents)}.`}
        </p>
      </div>
      {a.signs.length ? <p className="message attention">{`${a.signs.map((s) => SIGN[s] ?? s).join('. ')}.`}</p> : null}
      <dl dir="auto">
        {a.answers.map((x, n) => (
          <div key={n}>
            <dt className="muted">{x.ask}</dt>
            <dd>{x.said ?? 'Skipped'}</dd>
          </div>
        ))}
      </dl>
      {a.appeal ? (
        <div className="message">
          <p>{`Refused before: ${(REASON[a.reason ?? ''] ?? a.reason ?? '').toLowerCase()}. They say:`}</p>
          <p dir="auto">{a.appeal}</p>
        </div>
      ) : null}
      {!a.canAct ? (
        <p className="muted">Someone else decides this one.</p>
      ) : (
        <>
          {saying ? <No reasons={reasons} reason={reason} setReason={setReason} /> : null}
          {problem ? (
            <p className="error" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="row">
            {saying ? (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('refuse')}>
                  Don’t pay
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => { setSaying(false); setProblem(''); }}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button type="button" className="button primary" disabled={busy} onClick={() => void act('pay')}>
                  {`Pay ${usd(a.payCents)}`}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setSaying(true)}>
                  Don’t pay
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
