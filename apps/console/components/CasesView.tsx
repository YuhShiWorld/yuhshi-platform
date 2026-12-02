'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { call } from '../lib/api';

/** One open case from mail, a notice form or the system (registers/cases.v1.json). */
export interface CaseItem {
  id: string;
  kind: string;
  source: string;
  urgent: boolean;
  overdue: boolean;
  receivedAt: string;
  dueAt: string;
  memberFound: boolean;
  where: string | null;
  contact: string | null;
  details: Record<string, unknown>;
  outcomes: string[];
  repeatInfringer: boolean;
}

const KIND: Record<string, string> = {
  'safety-mail': 'Mail to safety@',
  'appeal-mail': 'Mail to appeals@',
  'law-enforcement': 'Law-enforcement request',
  'copyright-notice': 'Copyright notice',
  'counter-notice': 'Counter-notice',
  'trademark-claim': 'Trademark claim',
  'brand-report': 'Brand report',
  'name-review': 'Username to review',
};
const OUTCOME: Record<string, string> = {
  handled: 'Handled',
  'made-a-report': 'Made an in-app report',
  'no-action': 'No action needed',
  'sent-to-appeal': 'Sent to the appeal queue',
  'no-decision-found': 'No decision found',
  'disclosed-with-valid-process': 'Disclosed with valid legal process',
  'emergency-disclosure': 'Emergency disclosure',
  'asked-for-valid-process': 'Asked for valid legal process',
  refused: 'Refused',
  removed: 'Remove the content',
  incomplete: 'Incomplete: ask for the missing details',
  'no-breach': 'No breach',
  'restore-after-wait': 'Put back after the waiting period',
  'claimant-went-to-court': 'Claimant went to court: keep removed',
  'name-held-for-owner': "Hold the username for the mark's owner",
  allowed: 'Allow the username',
};
const FIELD: Record<string, string> = {
  subject: 'Subject',
  text: 'Message',
  attachments: 'Attachments (open them with the email partner)',
  work: 'Work',
  name: 'Name',
  signature: 'Signed',
  goodFaith: 'Good-faith statement',
  accurate: 'Accuracy statement',
  mistake: 'Removed by mistake statement',
  consent: 'Consent to jurisdiction',
  explanation: 'Explanation',
  mark: 'Mark',
  registration: 'Registration',
  country: 'Country',
  what: 'What they saw',
};
const HIDDEN = new Set(['to', 'where', 'notice', 'allowedFor']);

/**
 * Long addresses, usernames and links break only after a full stop, underscore, @, slash or hyphen (rule 13),
 * and photo ids show their last six characters (the case already points at the photo).
 */
export function breakable(text: string): string {
  return text.replace(/pho_[0-9A-HJKMNP-TV-Z]{26}/g, (id) => `photo ending ${id.slice(-6)}`).replace(/([._@/-])/g, '$1\u200B');
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Cases for one role: Safety (mail, appeals mail, brand reports, usernames) or Legal (copyright, trademark, law enforcement). */
export function CasesView({ role, announce }: { role: 'safety' | 'legal'; announce: (words: string) => void }) {
  const [items, setItems] = useState<CaseItem[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<{ items: CaseItem[] }>('GET', `/internal/v1/cases?role=${role}`);
    if (r.ok) setItems(r.items);
    else setError(r.message);
  }, [role]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack">
      <div className="intro">
        <h1>{role === 'legal' ? 'Legal cases' : 'Safety cases'}</h1>
        <p className="muted">
          {role === 'legal'
            ? 'Copyright notices and counter-notices, trademark claims and law-enforcement requests. Member data, and real names above all, go out only with valid legal process or in an emergency.'
            : 'Mail to safety@ and appeals@, brand reports and usernames waiting for a look. Urgent first, then the soonest due.'}
        </p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : items === null ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : items.length === 0 ? (
        <div className="empty" data-part="card">
          <p>
            <strong>No cases waiting.</strong>
          </p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Check again
          </button>
        </div>
      ) : (
        <ul className="cards" aria-label={role === 'legal' ? 'Legal cases' : 'Safety cases'}>
          {items.map((it) => (
            <CaseCard key={it.id} item={it} onDone={(w) => { announce(w); void load(); }} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CaseCard({ item, onDone }: { item: CaseItem; onDone: (words: string) => void }) {
  const ids = { outcome: useId(), note: useId() };
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const decide = async () => {
    if (!outcome) return setProblem('Choose an outcome.');
    setBusy(true);
    setProblem('');
    const r = await call('POST', `/internal/v1/cases/${item.id}/decide`, { outcome, note: note.trim() || undefined });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onDone(`Decided: ${OUTCOME[outcome] ?? outcome}.`);
  };
  // A username to review is already shown under Where.
  const details = Object.entries(item.details).filter(([k, v]) => !HIDDEN.has(k) && !(item.kind === 'name-review' && k === 'name') && v !== '' && v !== null && v !== undefined);

  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className={`state ${item.urgent ? 'attention' : ''}`}>{item.urgent ? 'Urgent' : 'Standard'}</span>
          {item.overdue ? <span className="state attention">Past its time</span> : null}
          {item.repeatInfringer ? <span className="state attention">Third strike: consider Removal</span> : null}
          <span className="name">{KIND[item.kind] ?? item.kind}</span>
        </div>
        <p className="muted small">
          Received {when(item.receivedAt)} · due {when(item.dueAt)}
        </p>
        {item.where ? (
          <p>
            <span className="muted small block">Where</span>
            <span dir="auto" className="break block">{breakable(item.where)}</span>
            <span className="muted small block">{item.memberFound ? 'Member found' : 'No member found'}</span>
          </p>
        ) : null}
        {item.contact ? (
          <p>
            <span className="muted small block">Contact</span>
            <span dir="ltr" className="break">{breakable(item.contact)}</span>
          </p>
        ) : null}
        {details.length ? (
          <dl className="facts">
            {details.map(([k, v]) => (
              <div key={k}>
                <dt>{FIELD[k] ?? k}</dt>
                <dd dir="auto" className="break">{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : breakable(String(v))}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      <fieldset className="picker">
        <legend id={ids.outcome}>Outcome</legend>
        {item.outcomes.map((o) => (
          <label key={o} className="check">
            <input type="radio" name={`outcome-${item.id}`} value={o} checked={outcome === o} onChange={() => setOutcome(o)} />
            <span>{OUTCOME[o] ?? o}</span>
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={ids.note}>Note for the record</label>
        <textarea id={ids.note} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      </div>
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="row">
        <button type="button" className="button primary" disabled={busy} onClick={() => void decide()}>
          {busy ? 'Working' : 'Decide'}
        </button>
      </div>
    </li>
  );
}
