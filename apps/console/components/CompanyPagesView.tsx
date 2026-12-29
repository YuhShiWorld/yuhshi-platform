'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import type { Check } from '@yuhshi/registers/blog';
import { companyChecks, companyPages as R, HOURS_WORDS, type CompanyDraft, type CompanyKind, type Hours } from '@yuhshi/registers/company-pages';
import { Act } from './Act';
import { call } from '../lib/api';
import { timesAround } from '../lib/blog';
import { countryName } from '../lib/model';
import { ALL_COUNTRIES } from '../lib/places';
import { breakable } from './CasesView';

/**
 * Open roles and newsroom stories on yuhshi.com (registers/company-pages.v1.json): one person writes, a second one
 * approves, and readers see only approved words.
 */
type Item = { id: string; kind: CompanyKind; slug: string | null; draft: CompanyDraft; live: CompanyDraft | null; state: 'draft' | 'review' | 'approved'; at: string; shownAt: string | null; down: boolean; closed: boolean; checks: Check[]; mine: boolean };
type Loaded = { items: Item[]; steps: Array<{ title: string; did: keyof typeof DID; note: string | null; by: string | null; at: string }>; id?: string };
const DID = { send: 'Sent for approval', approve: 'Approved', return: 'Sent back', 'take-down': 'Taken down', delete: 'Deleted' } as const;
const KIND = { role: 'Role', story: 'Story' } as const;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const L = R.limits;
/** What a datetime-local box holds, on this computer's own clock. */
const local = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');

function stands(i: Item): string {
  const seen = !i.live ? null : i.down ? 'taken down' : i.shownAt && new Date(i.shownAt) > new Date() ? `goes out ${when(i.shownAt)}` : i.closed ? 'closed' : 'on yuhshi.com';
  const next = i.state === 'review' ? 'waiting for a second person' : i.state === 'draft' ? (i.live ? 'with changes not sent yet' : 'draft') : null;
  return [KIND[i.kind], seen, next].filter(Boolean).join(', ');
}

export function CompanyPagesView({ announce }: { announce: (words: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError('');
    const r = await call<Loaded>('GET', '/internal/v1/company-pages');
    if (r.ok) setData(r);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const create = async (kind: CompanyKind) => {
    const r = await call<Loaded>('POST', '/internal/v1/company-pages', { kind });
    if (!r.ok) return announce(r.message);
    setData(r);
    setOpen(r.id ?? null);
  };
  const item = data?.items.find((i) => i.id === open);
  if (item) return <Editor key={`${item.id}-${item.at}`} item={item} announce={announce} onChange={setData} onClose={() => setOpen(null)} />;
  return (
    <div className="stack">
      <div className="intro">
        <h1>Careers and news</h1>
        <p className="muted">The open roles and the news on yuhshi.com. A second person approves every word before anyone reads it.</p>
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
          <div className="row">
            <button type="button" className="button secondary" onClick={() => void create('role')}>
              New role
            </button>
            <button type="button" className="button secondary" onClick={() => void create('story')}>
              New story
            </button>
          </div>
          {data.items.length ? (
            <ul className="cards">
              {data.items.map((i) => (
                <li key={i.id} data-part="card" className="card review stack">
                  <h2>{i.draft.title.trim() || 'Untitled'}</h2>
                  <p className="muted">{stands(i)}{i.state === 'review' && !i.mine ? '. You can approve it.' : ''}</p>
                  <div>
                    <button type="button" className="button secondary" aria-label={`Open ${i.draft.title.trim() || 'untitled'}`} onClick={() => setOpen(i.id)}>
                      Open
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="message good">Nothing here yet. yuhshi.com says that no roles are open and that there is no news.</p>
          )}
          {data.steps.length ? (
            <details>
              <summary>What happened</summary>
              <ul>
                {data.steps.map((s, n) => (
                  <li key={n}>
                    {DID[s.did]}: {s.title}
                    {s.note ? ` (${s.note})` : ''}
                    {s.by ? <>, <span dir="ltr" className="break">{breakable(`@${s.by}`)}</span></> : null}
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

function Editor({ item: i, announce, onChange, onClose }: { item: Item; announce: (words: string) => void; onChange: (d: Loaded) => void; onClose: () => void }) {
  const uid = useId();
  const [d, setD] = useState(i.draft);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (patch: Partial<CompanyDraft>) => setD((x) => ({ ...x, ...patch }));
  const dirty = JSON.stringify(d) !== JSON.stringify(i.draft);
  const checks = companyChecks(i.kind, d, new Date());
  const stop = checks.some((c) => c.blocks);
  const reviewer = i.state === 'review' && !i.mine;
  const run = async (method: 'PUT' | 'POST', path: string, body: object, said: string, leave = false) => {
    setBusy(true);
    setProblem('');
    const r = await call<Loaded>(method, `/internal/v1/company-pages/${i.id}${path}`, { ...body, at: i.at });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onChange(r);
    announce(said);
    if (leave) onClose();
  };
  const act = (did: string, said: string, leave = false) => run('POST', '/do', { did, note }, said, leave);
  const field = (key: 'title' | 'team' | 'place' | 'pay', label: string, hint: string, max: number) => (
    <div className="field">
      <label htmlFor={`${uid}-${key}`}>{label}</label>
      <input id={`${uid}-${key}`} value={d[key]} onChange={(e) => change({ [key]: e.target.value })} maxLength={max} autoComplete="off" aria-describedby={`${uid}-${key}-h`} />
      <p id={`${uid}-${key}-h`} className="muted">{hint}</p>
    </div>
  );
  return (
    <div className="stack">
      <div className="intro">
        <p>
          <button type="button" className="button secondary" onClick={() => (dirty ? setProblem('Save or undo your changes first.') : onClose())}>
            Back to the list
          </button>
        </p>
        <h1 className="name-title">{d.title.trim() || 'Untitled'}</h1>
        <p className="muted">{stands(i)}{i.slug ? <>, <span dir="ltr" className="break">{breakable(`/${i.kind === 'role' ? 'careers' : 'newsroom'}/${i.slug}`)}</span></> : null}</p>
      </div>
      <div className="card review stack" data-part="card">
        {field('title', 'Title', `${d.title.trim().length} of ${L.titleMax}, in sentence case`, L.titleMax * 2)}
        <div className="field">
          <label htmlFor={`${uid}-s`}>Summary</label>
          <textarea id={`${uid}-s`} rows={3} value={d.summary} onChange={(e) => change({ summary: e.target.value })} maxLength={400} />
          <p className="muted">One or two sentences, for the list, search and sharing.</p>
        </div>
        {i.kind === 'role' ? (
          <>
            {field('team', 'Team', 'Like Safety or Languages.', L.teamMax)}
            {field('place', 'Where the work is done', 'Like “From home, in any country” or a city.', L.placeMax)}
            <label className="check">
              <input type="checkbox" checked={d.remote} onChange={(e) => change({ remote: e.target.checked })} /> <span>It is done from home</span>
            </label>
            <div className="field">
              <label htmlFor={`${uid}-c`}>Countries the person can live in</label>
              <select id={`${uid}-c`} value="" onChange={(e) => e.target.value && change({ countries: [...new Set([...d.countries, e.target.value])].sort() })}>
                <option value="">Add a country</option>
                {ALL_COUNTRIES.filter((c) => !d.countries.includes(c)).map((c) => (
                  <option key={c} value={c}>
                    {countryName(c)}
                  </option>
                ))}
              </select>
              {d.countries.length ? (
                <ul className="muted">
                  {d.countries.map((c) => (
                    <li key={c}>
                      {countryName(c)}{' '}
                      <button type="button" className="button quiet" aria-label={`Take out ${countryName(c)}`} onClick={() => change({ countries: d.countries.filter((x) => x !== c) })}>
                        Take out
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">None chosen: anywhere.</p>
              )}
            </div>
            <div className="field">
              <label htmlFor={`${uid}-h`}>Hours</label>
              <select id={`${uid}-h`} value={d.hours} onChange={(e) => change({ hours: e.target.value as Hours })}>
                {(R.hours as Hours[]).map((h) => (
                  <option key={h} value={h}>
                    {HOURS_WORDS[h]}
                  </option>
                ))}
              </select>
            </div>
            {field('pay', 'What it pays', 'The real pay or its range, with the currency and for how long.', L.payMax)}
            <div className="field">
              <label htmlFor={`${uid}-e`}>Last day to apply (optional)</label>
              <input id={`${uid}-e`} type="date" value={d.closes ?? ''} onChange={(e) => change({ closes: e.target.value || null })} />
              <p className="muted">It closes by itself when that day has ended everywhere.</p>
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor={`${uid}-w`}>Show it from (optional)</label>
              <input id={`${uid}-w`} type="datetime-local" value={local(d.showAt)} onChange={(e) => change({ showAt: e.target.value ? new Date(e.target.value).toISOString() : null })} />
              <p className="muted">{d.showAt ? timesAround(new Date(d.showAt)).join(' · ') : 'As soon as it is approved.'}</p>
            </div>
            <div className="field">
              <label htmlFor={`${uid}-p`}>YuhBlog post about it (optional)</label>
              <input id={`${uid}-p`} value={d.post ?? ''} onChange={(e) => change({ post: e.target.value.trim().split('/').pop() || null })} autoComplete="off" spellCheck={false} />
              <p className="muted">The last part of the post’s address, after /blog/.</p>
            </div>
          </>
        )}
        <div className="field">
          <label htmlFor={`${uid}-t`}>Words</label>
          <textarea id={`${uid}-t`} rows={14} value={d.words} onChange={(e) => change({ words: e.target.value })} maxLength={L.wordsMax} />
          <ul className="muted">
            <li><code>##</code> and <code>###</code> start a heading, <code>-</code> a list, <code>&gt;</code> a quote</li>
            <li><code>[words]</code> then <code>(https://…)</code>, written together, makes a link</li>
          </ul>
        </div>
      </div>
      <section className="card review stack" data-part="card" aria-labelledby={`${uid}-k`}>
        <h2 id={`${uid}-k`}>{checks.length ? 'Before it can go out' : 'Everything checks out'}</h2>
        {checks.length ? (
          <ul>
            {checks.map((c) => (
              <li key={c.id}>
                <strong>{c.blocks ? 'Fix: ' : 'Note: '}</strong>
                {c.words}
              </li>
            ))}
          </ul>
        ) : null}
        {i.live && dirty ? <p className="muted">Readers keep the approved words until the new ones are approved.</p> : null}
        {reviewer || (i.live && !i.down) ? (
          <div className="field">
            <label htmlFor={`${uid}-n`}>{reviewer ? 'What to change, to send it back' : 'Why it is taken down (optional)'}</label>
            <input id={`${uid}-n`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={L.noteMax} />
          </div>
        ) : null}
        {i.state === 'review' && i.mine ? <p className="muted">Waiting for someone else: not who wrote it, and not who sent it.</p> : null}
        {problem ? (
          <p className="error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="row">
          {dirty ? (
            <>
              <button type="button" className="button primary" disabled={busy} onClick={() => void run('PUT', '', d, 'Saved.')}>
                Save
              </button>
              <button type="button" className="button secondary" disabled={busy} onClick={() => { setD(i.draft); setProblem(''); }}>
                Undo changes
              </button>
            </>
          ) : (
            <>
              {i.state === 'draft' ? (
                <Act type="button" className="button primary" needs={[stop && 'Put the marked lines right first. They are listed on this page.']} disabled={busy} onClick={() => void act('send', 'Sent. A second person approves it.')}>
                  Send for approval
                </Act>
              ) : null}
              {reviewer ? (
                <>
                  <Act type="button" className="button primary" needs={[stop && 'Put the marked lines right first. They are listed on this page.']} disabled={busy} onClick={() => void act('approve', 'Approved.')}>
                    Approve
                  </Act>
                  <button type="button" className="button secondary" disabled={busy} onClick={() => void act('return', 'Sent back.')}>
                    Send back
                  </button>
                </>
              ) : null}
              {i.live && !i.down ? (
                <button type="button" className="button danger" disabled={busy} onClick={() => void act('take-down', 'Taken down. Nobody can read it now.')}>
                  Take down
                </button>
              ) : null}
              {i.live || i.state === 'review' ? null : (
                <button type="button" className="button danger" disabled={busy} onClick={() => void act('delete', 'Deleted.', true)}>
                  Delete
                </button>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
