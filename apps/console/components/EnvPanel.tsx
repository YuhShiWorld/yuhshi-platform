'use client';

import { useId, useState } from 'react';
import { Act } from './Act';
import { call } from '../lib/api';
import { envSummary, type Connector, type Env } from '../lib/model';
import { namesOf } from '../lib/places';
import { CountryPicker } from './CountryPicker';

type Message = { tone: 'good' | 'attention' | 'progress'; words: string } | null;

/** One environment (test or live) of one partner. Every action answers in plain words. */
export function EnvPanel({ connector: c, env, me, refresh, announce }: { connector: Connector; env: Env; me: string; refresh: () => Promise<boolean>; announce: (w: string) => void }) {
  const state = c.environments[env];
  const testPassed = !!c.environments.test.lastTest?.ok;
  const summary = envSummary(c, state);
  const base = `/internal/v1/connections/${c.id}/${env}`;
  const uid = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [fieldError, setFieldError] = useState<{ field: string; words: string } | null>(null);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [unplugAsk, setUnplugAsk] = useState(false);
  const [contract, setContract] = useState({ reference: '', signedOn: '' });
  const today = new Date().toISOString().slice(0, 10);
  const title = env === 'test' ? 'Test environment' : 'Live';

  const run = async (key: string, fn: () => Promise<Message>) => {
    setBusy(key);
    setMessage(null);
    setFieldError(null);
    try {
      const m = await fn();
      setMessage(m);
      if (m) announce(`${c.name}, ${title}: ${m.words}`);
    } finally {
      setBusy(null);
    }
  };

  const saveKeys = () =>
    run('keys', async () => {
      const fields = Object.fromEntries(Object.entries(keys).filter(([, v]) => v.trim()));
      if (!Object.keys(fields).length) return { tone: 'attention', words: 'Paste at least one key.' };
      const res = await call<{ message: string }>('PUT', `${base}/keys`, { fields });
      if (!res.ok) {
        const field = (res as unknown as { field?: string }).field;
        if (field) setFieldError({ field, words: res.message });
        return { tone: 'attention', words: res.message };
      }
      setKeys({});
      await refresh();
      return { tone: 'good', words: res.message };
    });

  const runTest = () =>
    run('test', async () => {
      const res = await call<{ passed: boolean; message: string }>('POST', `${base}/test`, c.automaticTest ? {} : { confirmedByHand: confirmed });
      if (!res.ok) return { tone: 'attention', words: res.message };
      setConfirmed(false);
      await refresh();
      return { tone: res.passed ? 'good' : 'attention', words: res.message };
    });

  const saveCountries = (wanted: string[]) =>
    run('countries', async () => {
      const res = await call<{ countriesOn?: string[]; waitingForSecondStaff?: boolean; message?: string }>('PUT', `${base}/countries`, { countries: wanted });
      if (!res.ok) return { tone: 'attention', words: res.message };
      setEditing(false);
      await refresh();
      if (res.waitingForSecondStaff) return { tone: 'progress', words: res.message ?? 'A second staff member must approve before this goes live.' };
      return { tone: 'good', words: wanted.length ? `Switched on in ${namesOf(wanted)}.` : 'Every country is off.' };
    });

  const approve = (id: string) =>
    run(`approve-${id}`, async () => {
      const res = await call<{ countriesOn: string[] }>('POST', `/internal/v1/connections/approvals/${id}/approve`);
      if (!res.ok) return { tone: 'attention', words: res.message };
      await refresh();
      return { tone: 'good', words: `Approved. Live in ${namesOf(res.countriesOn)}.` };
    });

  const fileContract = () =>
    run('contract', async () => {
      const res = await call('PUT', `/internal/v1/connections/${c.id}/contract`, contract);
      if (!res.ok) {
        const field = (res as unknown as { field?: string }).field;
        if (field) setFieldError({ field, words: res.message });
        return { tone: 'attention', words: res.message };
      }
      setContract({ reference: '', signedOn: '' });
      await refresh();
      return { tone: 'good', words: 'Contract filed.' };
    });

  const unplug = () =>
    run('unplug', async () => {
      const res = await call<{ message: string }>('DELETE', base);
      setUnplugAsk(false);
      if (!res.ok) return { tone: 'attention', words: res.message };
      await refresh();
      return { tone: 'good', words: res.message };
    });

  const allKeys = c.fields.every((f) => state.fieldsFilled.includes(f.id));
  const keysPasted = Object.values(keys).some((v) => v.trim());

  return (
    <section className={`env ${env}`} aria-labelledby={`${uid}-h`}>
      <h3 id={`${uid}-h`}>
        {title} <span className={`state ${summary.tone}`}>{summary.words}</span>
      </h3>

      {message ? (
        <p className={`message ${message.tone}`} role={message.tone === 'attention' ? 'alert' : 'status'}>
          {message.words}
        </p>
      ) : null}

      {c.fields.length ? (
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void saveKeys();
          }}
        >
          <h4>Keys</h4>
          <p className="muted">Paste them once. They go straight to the vault and are never shown again; a saved key shows as Saved.</p>
          {c.fields.map((f) => {
            const id = `${uid}-${f.id}`;
            const saved = state.fieldsFilled.includes(f.id);
            const err = fieldError?.field === f.id ? fieldError.words : '';
            return (
              <div className="field" key={f.id}>
                <label htmlFor={id}>
                  {f.label} {saved ? <span className="chip good">Saved</span> : null}
                </label>
                <input
                  id={id}
                  type={f.secret ? 'password' : 'text'}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="off"
                  value={keys[f.id] ?? ''}
                  onChange={(e) => setKeys((k) => ({ ...k, [f.id]: e.target.value }))}
                  aria-invalid={err ? true : undefined}
                  aria-describedby={err ? `${id}-err` : f.hint || saved ? `${id}-hint` : undefined}
                />
                {f.hint || saved ? (
                  <p id={`${id}-hint`} className="hint">
                    {[f.hint, saved ? 'A key is saved. Paste a new key to replace it.' : null].filter(Boolean).join(' ')}
                  </p>
                ) : null}
                {err ? (
                  <p id={`${id}-err`} className="error">
                    {err}
                  </p>
                ) : null}
              </div>
            );
          })}
          <Act type="submit" className="button primary" needs={[!keysPasted && 'Paste every key first.']} disabled={busy !== null} aria-busy={busy === 'keys'}>
            {busy === 'keys' ? 'Working' : 'Save to the vault'}
          </Act>
        </form>
      ) : null}

      <div className="stack-sm">
        <h4>Test</h4>
        {state.lastTest ? (
          <p className="muted">
            Last test {new Date(state.lastTest.at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}: {state.lastTest.ok ? 'passed' : 'did not pass'}.{' '}
            {state.lastTest.message}
          </p>
        ) : (
          <p className="muted">Not tested yet.</p>
        )}
        {!allKeys ? <p className="muted">Save every key first.</p> : null}
        {!c.automaticTest && allKeys ? (
          <label className="check">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>I checked these keys in the {c.name} dashboard and they work.</span>
          </label>
        ) : null}
        <Act
          type="button"
          className="button secondary"
          onClick={() => void runTest()}
          needs={[!allKeys && 'Save the keys first.', !c.automaticTest && !confirmed && 'Tick that you tried it yourself.']} disabled={busy !== null}
          aria-busy={busy === 'test'}
        >
          {busy === 'test' ? 'Working' : c.automaticTest ? 'Run the test' : 'Mark as working'}
        </Act>
      </div>

      <div className="stack-sm">
        <h4>Countries</h4>
        <p className="muted">{state.countriesOn.length ? `On in ${namesOf(state.countriesOn)}.` : 'Off everywhere.'}</p>
        {env === 'live' && !testPassed ? <p className="muted">Pass the test environment first, then live.</p> : null}
        {env === 'live' && !state.contract ? <p className="muted">File the signed contract below before going live.</p> : null}
        {!state.lastTest?.ok ? <p className="muted">Run a passing test before switching countries on.</p> : null}
        {editing ? (
          <CountryPicker connector={c} env={env} initial={state.countriesOn} busy={busy === 'countries'} onSave={(w) => void saveCountries(w)} onCancel={() => setEditing(false)} />
        ) : (
          <Act type="button" className="button secondary" onClick={() => setEditing(true)} needs={[!state.lastTest?.ok && !state.countriesOn.length && 'Run the test first. It has to pass.']} disabled={busy !== null}>
            Choose countries
          </Act>
        )}
      </div>

      {state.waitingApprovals.length ? (
        <div className="stack-sm">
          <h4>Waiting for approval</h4>
          {state.waitingApprovals.map((a) => (
            <div key={a.id} className="approval">
              <p>
                Go live in {namesOf(a.countries)}. Asked {new Date(a.requestedAt).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}.
              </p>
              {a.requestedBy === me ? (
                <p className="muted">You asked for this. Another staff member must approve it.</p>
              ) : (
                <button type="button" className="button primary" onClick={() => void approve(a.id)} disabled={busy !== null} aria-busy={busy === `approve-${a.id}`}>
                  {busy === `approve-${a.id}` ? 'Working' : 'Approve going live'}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : null}

      {env === 'live' ? (
        <div className="stack-sm">
          <h4>Contract</h4>
          {state.contract ? (
            <p className="muted">
              Filed: {state.contract.reference}, signed {state.contract.signedOn}.
            </p>
          ) : (
            <form
              className="stack-sm"
              onSubmit={(e) => {
                e.preventDefault();
                void fileContract();
              }}
            >
              <div className="field">
                <label htmlFor={`${uid}-ref`}>Contract reference or filed copy</label>
                <input
                  id={`${uid}-ref`}
                  value={contract.reference}
                  maxLength={200}
                  onChange={(e) => setContract((x) => ({ ...x, reference: e.target.value }))}
                  aria-invalid={fieldError?.field === 'reference' ? true : undefined}
                  aria-describedby={fieldError?.field === 'reference' ? `${uid}-ref-err` : undefined}
                />
                {fieldError?.field === 'reference' ? (
                  <p id={`${uid}-ref-err`} className="error">
                    {fieldError.words}
                  </p>
                ) : null}
              </div>
              <div className="field">
                <label htmlFor={`${uid}-date`}>Date signed</label>
                <input
                  id={`${uid}-date`}
                  type="date"
                  max={today}
                  value={contract.signedOn}
                  onChange={(e) => setContract((x) => ({ ...x, signedOn: e.target.value }))}
                  aria-invalid={fieldError?.field === 'signedOn' ? true : undefined}
                  aria-describedby={fieldError?.field === 'signedOn' ? `${uid}-date-err` : undefined}
                />
                {fieldError?.field === 'signedOn' ? (
                  <p id={`${uid}-date-err`} className="error">
                    {fieldError.words}
                  </p>
                ) : null}
              </div>
              <Act type="submit" className="button secondary" needs={[!contract.reference.trim() && 'Write the contract’s reference.', !contract.signedOn && 'Choose the day it was signed.']} disabled={busy !== null} aria-busy={busy === 'contract'}>
                {busy === 'contract' ? 'Working' : 'File the contract'}
              </Act>
            </form>
          )}
        </div>
      ) : null}

      {state.fieldsFilled.length || state.countriesOn.length ? (
        <div className="stack-sm danger-zone">
          <h4>Unplug</h4>
          {unplugAsk ? (
            <>
              <p role="alert">
                Unplug {c.name} {env === 'test' ? 'test' : 'live'}? Its keys are removed from YuhShi and every country is switched off at once.
              </p>
              <div className="row">
                <button type="button" className="button danger" onClick={() => void unplug()} disabled={busy !== null} aria-busy={busy === 'unplug'}>
                  {busy === 'unplug' ? 'Working' : 'Yes, unplug'}
                </button>
                <button type="button" className="button quiet" onClick={() => setUnplugAsk(false)} disabled={busy !== null}>
                  Keep it
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="button quiet danger-text" onClick={() => setUnplugAsk(true)} disabled={busy !== null}>
              Unplug {env === 'test' ? 'test' : 'live'}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
