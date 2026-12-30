'use client';

import { useCallback, useEffect, useState } from 'react';
import { kindRule, type KindRule } from '@yuhshi/registers/kind-words';
import { call } from '../lib/api';
import { Go } from './Go';
import type { SpaceWhy } from '@yuhshi/registers/violations';
import { bringsWords, countWords, ruleName, spaceWhy, type Brings } from './RuleCounts';

type Person = { userId: string; displayName: string | null; username: string | null };
type Waiting = { kind: string; id: string; rule: KindRule; guideline: string; level: number; held: boolean; words: string; at: string; overdue: boolean; person: Person; brings: Brings };
type Closing = { id: string; rule: string; what: string | null; askedAt: string; earlier: number; person: Person };
type SpaceItem = { id: string; name: string; about: string | null; rule: string; why: SpaceWhy; words: string | null; earlier: number; at: string; ask: 'close' | 'appeal'; note: string | null; overdue: boolean };
const WHERE: Record<string, string> = { comment: 'YuhComment', 'kin-post': 'YuhKin post', 'kin-reply': 'YuhKin reply', 'space-post': 'YuhSpace post', 'space-discussion': 'YuhSpace discussion', 'space-reply': 'YuhSpace reply', 'space-message': 'YuhSpace chat', 'pub-line': 'YuhPub chat' };
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const Who = ({ p }: { p: Person }) => (
  <p>
    <strong>{p.displayName ?? 'No display name'}</strong>
    {p.username ? <span className="muted" dir="ltr"> @{p.username.replace(/([._])/g, '$1\u200B')}</span> : null}
  </p>
);

/**
 * Short lists above the reports: accounts and YuhSpace decisions that need a second person, and public words
 * that may hurt (Kind Words). Each shows only while something waits. Hurtful words stay covered until they are opened.
 */
export function SafetyWaiting({ announce }: { announce: (words: string) => void }) {
  const [words, setWords] = useState<Waiting[]>([]);
  const [closings, setClosings] = useState<Closing[]>([]);
  const [spaces, setSpaces] = useState<SpaceItem[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([call<{ items: Waiting[] }>('GET', '/internal/v1/safety/words'), call<{ items: Closing[] }>('GET', '/internal/v1/safety/closings'), call<{ items: SpaceItem[] }>('GET', '/internal/v1/safety/spaces')]);
    if (a.ok) setWords(a.items);
    if (b.ok) setClosings(b.items);
    if (c.ok) setSpaces(c.items);
    setError(a.ok ? (b.ok ? (c.ok ? '' : c.message) : b.message) : a.message);
  }, []);
  useEffect(() => void load(), [load]);
  const done = (said: string) => {
    announce(said);
    void load();
  };
  return (
    <>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {closings.length ? (
        <section className="stack" aria-label="Accounts to close">
          <h2>Accounts to close</h2>
          <p className="muted">A colleague asked. The account is paused until you answer.</p>
          <ul className="cards">{closings.map((c) => <ClosingCard key={c.id} c={c} done={done} />)}</ul>
        </section>
      ) : null}
      {spaces.length ? (
        <section className="stack" aria-label="YuhSpace decisions">
          <h2>YuhSpace decisions</h2>
          <p className="muted">Asked to close, or appealed by those who run it. You didn’t decide these before.</p>
          <ul className="cards">{spaces.map((x) => <SpaceCard key={x.id} x={x} done={done} />)}</ul>
        </section>
      ) : null}
      {words.length ? (
        <section className="stack" aria-label="Words that may hurt">
          <h2>Words that may hurt</h2>
          <p className="muted">Anyone could read these. Threats come first and are held until you answer.</p>
          <ul className="cards">{words.map((x) => <WordsCard key={`${x.kind}:${x.id}`} x={x} done={done} />)}</ul>
        </section>
      ) : null}
    </>
  );
}

function ClosingCard({ c, done }: { c: Closing; done: (said: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const answer = async (yes: boolean) => {
    setBusy(true);
    const r = await call('POST', `/internal/v1/safety/closings/${c.id}`, { yes });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    done(yes ? 'The account is closed. They can appeal.' : 'The account isn’t closed. It stays paused for 30 days.');
  };
  return (
    <li className="card review" data-part="card" data-testid={`closing-${c.id}`}>
      <div className="stack-sm">
        <Who p={c.person} />
        <p>{ruleName(c.rule)}</p>
        <p className="muted small">Asked {when(c.askedAt)} · {c.earlier ? `${c.earlier} other violation${c.earlier === 1 ? '' : 's'} in 12 months` : 'no other violations'}</p>
      </div>
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      <div className="row">
        <button type="button" className="button secondary" disabled={busy} onClick={() => void answer(false)}>Keep it paused</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => void answer(true)}>Close the account</button>
      </div>
    </li>
  );
}

function SpaceCard({ x, done }: { x: SpaceItem; done: (said: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const answer = async (body: { close: boolean } | { appeal: 'upheld' | 'overturned' }, said: string) => {
    setBusy(true);
    const r = await call('POST', `/internal/v1/safety/spaces/${x.id}`, body);
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    done(said);
  };
  return (
    <li className="card review" data-part="card" data-testid={`space-${x.id}`}>
      <div className="stack-sm">
        <div className="title">
          <span className={`state ${x.ask === 'close' ? 'attention' : ''}`}>{x.ask === 'close' ? 'To close' : 'Appeal'}</span>
          {x.overdue ? <span className="state attention">Past its time</span> : null}
          <span className="name break" dir="auto">{x.name}</span>
        </div>
        {x.about ? <p dir="auto" className="muted break">{x.about}</p> : null}
        <p>{ruleName(x.rule)}: {spaceWhy[x.why]}</p>
        {x.words ? <blockquote className="quote"><p className="muted small">What it was</p><p dir="auto" className="break">{x.words}</p></blockquote> : null}
        {x.note ? <blockquote className="quote"><p className="muted small">Their appeal</p><p dir="auto" className="break">{x.note}</p></blockquote> : null}
        <p className="muted small">Asked {when(x.at)} · {x.earlier ? `${x.earlier} other violation${x.earlier === 1 ? '' : 's'} in 12 months` : 'no other violations'}</p>
      </div>
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      <div className="row">
        {x.ask === 'close' ? (
          <>
            <button type="button" className="button secondary" disabled={busy} onClick={() => void answer({ close: false }, 'The YuhSpace isn’t closed. It stays paused for 30 days.')}>Keep it paused</button>
            <button type="button" className="button danger" disabled={busy} onClick={() => void answer({ close: true }, 'The YuhSpace is closed. Those who ran it can appeal.')}>Close the YuhSpace</button>
          </>
        ) : (
          <>
            <button type="button" className="button secondary" disabled={busy} onClick={() => void answer({ appeal: 'upheld' }, 'The decision stays. They will be told.')}>The decision was right</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => void answer({ appeal: 'overturned' }, 'Taken back. Everything is on again.')}>Take the decision back</button>
          </>
        )}
      </div>
    </li>
  );
}

function WordsCard({ x, done }: { x: Waiting; done: (said: string) => void }) {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const act = async (did: 'clear' | 'keep' | 'violation') => {
    setBusy(true);
    const r = await call('POST', `/internal/v1/safety/words/${x.kind}/${x.id}`, { did });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    done(did === 'clear' ? 'Fine. Everyone reads it as written.' : did === 'keep' ? 'It stays covered and doesn’t count.' : 'Taken away and counted. They will be told.');
  };
  return (
    <li className="card review" data-part="card" data-testid={`words-${x.id}`}>
      <div className="stack-sm">
        <div className="title">
          <span className={`state ${x.held ? 'attention' : ''}`}>{x.held ? 'Held' : 'Covered'}</span>
          {x.overdue ? <span className="state attention">Past its time</span> : null}
          <span className="name">{kindRule(x.rule).words.en}</span>
        </div>
        <Who p={x.person} />
        <p className="muted small">{WHERE[x.kind] ?? x.kind} · {when(x.at)}</p>
        {shown ? <blockquote className="quote"><p dir="auto" className="break">{x.words}</p></blockquote> : <button type="button" id={`show-${x.id}`} className="button secondary" onClick={() => setShown(true)}>Show the words</button>}
        <p className="small" data-testid={`words-brings-${x.id}`}><strong>If it breaks “{ruleName(x.guideline)}”:</strong> {bringsWords(x.brings)} <span className="muted">{countWords(x.brings)}.</span></p>
      </div>
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      <div className="row">
        {([['clear', 'It’s fine', 'secondary'], ['keep', 'Keep it covered', 'secondary'], ['violation', 'It breaks the rule', 'danger']] as const).map(([did, label, look]) => (
          <Go key={did} look={look} busy={busy} needs={[[shown, 'Read the words before you decide.', `show-${x.id}`]]} onClick={() => void act(did)}>{label}</Go>
        ))}
      </div>
    </li>
  );
}
