'use client';

import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { safety } from '@yuhshi/registers';
import { call } from '../lib/api';
import { breakable } from './CasesView';

/**
 * Portfolios (registers/portfolios.v1.json): pictures the check wasn't sure of, before anyone sees them, and pieces people
 * reported. Nothing else in a portfolio is read here. Nobody decides about their own.
 */
type Shot = { id: string; title: string; why: string | null; owner: string | null; at: string; canAct: boolean };
type Piece = { title: string; part: string; year: number | null; about: string; pictures: string[]; on: keyof typeof ON | null };
type Reported = { id: string; owner: string | null; at: string; piece: Piece | null; words: { line: string; about: string } | null; reports: Array<{ reason: string; note: string | null }>; canAct: boolean };
type Loaded = { pictures: Shot[]; reported: Reported[]; reasons: string[]; steps: Array<{ did: keyof typeof DID; reason: string | null; by: string | null; at: string }> };
const DID = { keep: 'Reported, and fine', 'take-down': 'Taken down', 'show-picture': 'Picture shown', 'refuse-picture': 'Picture refused' } as const;
const ON = { video: 'Their video', listing: 'On YuhMarket', app: 'On YuhStore', service: 'On YuhWork', course: 'A YuhShi Course' } as const;
const REASON: Record<string, string> = {
  contact: 'Shares contact details, links or other apps', misleading: 'Isn’t true, or could mislead people', 'not-theirs': 'Uses someone else’s work, name or brand', unclear: 'We can’t tell what it is', unkind: 'Breaks the Community Guidelines',
};
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const Name = ({ name }: { name: string }) => <span dir="ltr" className="break">{breakable(`@${name}`)}</span>;
const Shown = ({ id, alt }: { id: string; alt: string }) => <img src={`/internal/v1/portfolios/pictures/${encodeURIComponent(id)}?w=640`} alt={alt} style={{ maxWidth: 'min(100%, 20rem)', height: 'auto', borderRadius: 'var(--yh-card-radius)' }} />;

export function PortfoliosView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/portfolios');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>Portfolios</h1>
        <p className="muted">Pictures the check wasn’t sure of, before anyone sees them, and pieces people reported. Answer within 24 hours.</p>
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
          {data.pictures.length || data.reported.length ? null : <p className="message good">Nothing needs you.</p>}
          {data.reported.map((x) => <ReportedCard key={`${x.id}-${x.at}`} item={x} reasons={data.reasons} onChange={setData} announce={announce} />)}
          {data.pictures.map((x) => <PictureCard key={x.id} shot={x} onChange={setData} announce={announce} />)}
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.steps.map((s, n) => (
                  <li key={n}>
                    {DID[s.did]}
                    {s.reason ? `: ${(REASON[s.reason] ?? s.reason).toLowerCase()}` : ''}
                    {s.by ? <>, <Name name={s.by} /></> : null}
                    <span className="muted">{`, ${when(s.at)}`}</span>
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

/** One card: what it is, whose, and what can be done, or that someone else has to. */
function Frame({ title, owner, line, children, canAct, problem, actions }: { title: string; owner: string | null; line: string; children: ReactNode; canAct: boolean; problem: string; actions: ReactNode }) {
  const uid = useId();
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`} dir="auto">
          {title}
        </h2>
        <p className="muted">
          {line}
          {owner ? <>, by <Name name={owner} /></> : null}
        </p>
      </div>
      {children}
      {!canAct ? (
        <p className="muted">This is your own portfolio, so someone else decides.</p>
      ) : (
        <>
          {problem ? (
            <p className="error" role="alert">
              {problem}
            </p>
          ) : null}
          {actions}
        </>
      )}
    </section>
  );
}

function PictureCard({ shot, onChange, announce }: { shot: Shot; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const act = async (did: 'show' | 'refuse') => {
    setBusy(true);
    const r = await call<Loaded>('POST', `/internal/v1/portfolios/pictures/${encodeURIComponent(shot.id)}`, { did });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'show' ? 'Shown.' : 'Refused. The owner gets a notice.');
  };
  return (
    <Frame title={shot.title} owner={shot.owner} line={`Picture to look at${shot.why ? ` (${shot.why})` : ''}, ${when(shot.at)}`} canAct={shot.canAct} problem={problem} actions={
      <div className="row">
        <button type="button" className="button primary" disabled={busy} onClick={() => void act('show')}>Show it</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void act('refuse')}>Refuse it</button>
      </div>
    }>
      <Shown id={shot.id} alt="The picture to look at" />
    </Frame>
  );
}

function ReportedCard({ item: x, reasons, onChange, announce }: { item: Reported; reasons: string[]; onChange: (d: Loaded) => void; announce: (words: string) => void }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  const [saying, setSaying] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (did: 'keep' | 'take-down') => {
    if (did === 'take-down' && !reason) return setProblem('Choose the reason. The owner reads it.');
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>('POST', `/internal/v1/portfolios/${encodeURIComponent(x.id)}`, { did, at: x.at, ...(did === 'take-down' ? { reason } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(did === 'keep' ? 'It stays as it is.' : 'Taken down. The owner gets a notice.');
  };
  const p = x.piece;
  return (
    <Frame title={p?.title ?? 'The words at the top'} owner={x.owner} line={p ? ['Reported piece', p.part, p.year, p.on ? ON[p.on] : null].filter(Boolean).join(' · ') : 'Reported portfolio'} canAct={x.canAct} problem={problem} actions={
      <>
        {saying ? (
          <div className="field">
            <label htmlFor={`${uid}-r`}>Reason (the owner reads this)</label>
            <select id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choose one</option>
              {[...reasons].sort((a, b) => (REASON[a] ?? a).localeCompare(REASON[b] ?? b)).map((r) => <option key={r} value={r}>{REASON[r] ?? r}</option>)}
            </select>
          </div>
        ) : null}
        <div className="row">
          <button type="button" className="button primary" disabled={busy} onClick={() => void act(saying ? 'take-down' : 'keep')}>{saying ? 'Take down' : 'It’s fine'}</button>
          <button type="button" className="button secondary" disabled={busy} onClick={() => { setSaying(!saying); setProblem(''); }}>{saying ? 'Cancel' : 'Take down'}</button>
        </div>
      </>
    }>
      {x.words?.line ? <p dir="auto"><strong>{x.words.line}</strong></p> : null}
      {(p?.about ?? x.words?.about) ? <p dir="auto" style={{ whiteSpace: 'pre-line' }}>{p?.about ?? x.words?.about}</p> : null}
      {p?.pictures.length ? <div className="row">{p.pictures.map((id, n) => <Shown key={id} id={id} alt={`Picture ${n + 1} of ${p.pictures.length}`} />)}</div> : null}
      <div className="message attention">
        <p>{`Reported by ${x.reports.length} ${x.reports.length === 1 ? 'person' : 'people'}:`}</p>
        <ul>
          {x.reports.map((r, n) => (
            <li key={n} dir="auto">
              {safety.reasons.find((y) => y.id === r.reason)?.words.en ?? r.reason}
              {r.note ? `: ${r.note}` : ''}
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}
