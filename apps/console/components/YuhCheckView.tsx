'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { yuhcheck, type CheckId } from '@yuhshi/registers/yuhcheck';
import { call } from '../lib/api';

/**
 * YuhCheck for YuhShi's safety team (registers/yuhcheck.v1.json): how each check is doing, sites people reported, and the
 * sites YuhShi blocks or trusts. One person blocks a site at once; trusting one, or undoing a block, needs a second.
 * Nothing here says who checked or opened a link, or who reported a site.
 */
type Queue = { waiting: number; oldest: string | null; stopped: number };
type Site = { host: string; verdict: 'blocked' | 'trusted' | null; why: string; at: string; ask: 'trusted' | 'off' | null; ask_why: string | null };
type Desk = {
  running: Record<CheckId, boolean>;
  files: Queue & { service: string | null; unsure: number; day: number };
  pictures: Queue;
  videos: Queue;
  links: { partner: boolean; day: number; blocked: number };
  reported: { host: string; urls: string[]; people: number; at: string; verdict: string | null }[];
  sites: Site[];
};
type Does = 'block' | 'ask-trust' | 'ask-off' | 'agree' | 'refuse' | 'leave';
const NAMES: Record<CheckId, string> = { links: 'Links', files: 'Files', pictures: 'Pictures', videos: 'Videos', sound: 'Music and sound', words: 'Words', sale: 'Things for sale and ads', 'check-ins': 'Check-ins in calls', calls: 'The picture in YuhHop', age: 'Age', names: 'Usernames', sellers: 'People who are paid' };
const NEEDS = { scanner: 'its virus check server or a MetaDefender key', sites: 'the Google Web Risk key (Partners)', age: 'the age-check partner', sellers: 'the identity partner' } as const;
const SERVICE: Record<string, string> = { clamav: 'YuhShi’s own server (ClamAV)', metadefender: 'MetaDefender Cloud', test: 'a test service' };
const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const DONE: Record<Does, string> = { block: 'Blocked, from now on and everywhere in YuhShi.', 'ask-trust': 'A second person now has to agree.', 'ask-off': 'A second person now has to agree.', agree: 'Done.', refuse: 'The change was refused.', leave: 'Marked as looked at.' };

export function YuhCheckView({ announce }: { announce: (words: string) => void }) {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError('');
    const r = await call<Desk>('GET', '/internal/v1/yuhcheck');
    if (r.ok) setDesk(r);
    else setError(r.message);
  }, []);
  useEffect(() => void load(), [load]);
  const act = async (site: string, does: Does, why = ''): Promise<string | null> => {
    const r = await call('POST', '/internal/v1/yuhcheck/sites', { site, does, why });
    if (!r.ok) return r.message;
    announce(DONE[does]);
    await load();
    return null;
  };
  const again = async () => {
    setBusy(true);
    const r = await call<{ again: number }>('POST', '/internal/v1/yuhcheck/files/again');
    setBusy(false);
    if (!r.ok) return setError(r.message);
    announce(r.again ? 'They are looked at again now.' : 'Nothing to look at again.');
    void load();
  };
  const queue = (q: Queue) => `Waiting: ${q.waiting}${q.oldest ? `, the oldest since ${when(q.oldest)}` : ''}`;
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">YuhCheck</h1>
        <p className="muted">Everything YuhShi checks, how it is doing, and the sites YuhShi blocks or trusts. Nobody can see who checked or opened a link.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert">
          <p>{error}</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Try again</button>
        </div>
      ) : null}
      {!desk ? (error ? null : <p role="status" className="muted">Loading</p>) : (
        <>
          <section className="stack" aria-labelledby="yc-checks">
            <h2 id="yc-checks">The checks</h2>
            {yuhcheck.checks.some((c) => !desk.running[c.id]) ? (
              <div className="message attention">
                <p>Not running yet:</p>
                <ul>{yuhcheck.checks.filter((c) => !desk.running[c.id]).map((c) => <li key={c.id}>{c.id === 'links' ? 'Links, the list of known harmful sites' : NAMES[c.id]}: waits for {NEEDS[c.needs ?? 'age']}</li>)}</ul>
              </div>
            ) : <p className="message good">Every check is running.</p>}
            <ul className="cards">
              <li className="card review stack" data-part="card" data-testid="yc-files">
                <h3>Files</h3>
                <p className="muted">{desk.files.service ? `Checked by ${SERVICE[desk.files.service] ?? desk.files.service}` : 'No service connected'}</p>
                <p className="muted">{queue(desk.files)}. Checked in the last day: {desk.files.day}. Harmful: {desk.files.stopped}. Couldn’t look inside: {desk.files.unsure}.</p>
                {desk.files.unsure && desk.files.service ? <div className="row"><button type="button" className="button secondary" disabled={busy} onClick={() => void again()}>Look at those again</button></div> : null}
              </li>
              <li className="card review stack" data-part="card">
                <h3>Links</h3>
                <p className="muted">{desk.links.partner ? 'YuhShi’s own checks and Google Web Risk' : 'YuhShi’s own checks'}</p>
                <p className="muted">Different addresses in the last day: {desk.links.day}. Stopped: {desk.links.blocked}.</p>
              </li>
              <li className="card review stack" data-part="card">
                <h3>Pictures</h3>
                <p className="muted">{queue(desk.pictures)}. For a person: {desk.pictures.stopped}.</p>
              </li>
              <li className="card review stack" data-part="card">
                <h3>Videos</h3>
                <p className="muted">{queue(desk.videos)}. For a person: {desk.videos.stopped}.</p>
              </li>
            </ul>
          </section>
          <section className="stack" aria-labelledby="yc-reported">
            <h2 id="yc-reported">Sites people reported</h2>
            {desk.reported.length ? <ul className="cards">{desk.reported.map((r) => <Reported key={r.host} r={r} act={act} />)}</ul> : <p className="message good">No reported site waits.</p>}
          </section>
          <AddSite act={act} />
          <section className="stack" aria-labelledby="yc-sites">
            <h2 id="yc-sites">Blocked and trusted sites</h2>
            {desk.sites.length ? <ul className="cards">{desk.sites.map((s) => <SiteCard key={`${s.host}-${s.ask}-${s.verdict}`} s={s} act={act} />)}</ul> : <p className="muted">None yet.</p>}
          </section>
        </>
      )}
    </div>
  );
}

/** An address breaks only after a slash, a full stop, a hyphen or a sign between its parts. */
const address = (s: string) => s.split(/(?<=[/.?&=-])/).flatMap((part, i) => (i ? [<wbr key={i} />, part] : [part]));
type Act = (site: string, does: Does, why?: string) => Promise<string | null>;
/** Why, then the buttons; one box for every card. */
function Decide({ site, choices, act }: { site: string; choices: { does: Does; label: string; main?: boolean; plain?: boolean }[]; act: Act }) {
  const id = useId();
  const [why, setWhy] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (does: Does, plain?: boolean) => {
    if (!plain && !why.trim()) return setProblem('Say why in a few words. The other staff read this.');
    setBusy(true);
    setProblem((await act(site, does, why.trim())) ?? '');
    setBusy(false);
  };
  const asks = choices.some((c) => !c.plain);
  return (
    <>
      {asks ? (
        <div className="field">
          <label htmlFor={id}>Why</label>
          <input id={id} value={why} maxLength={300} onChange={(e) => { setWhy(e.target.value); setProblem(''); }} aria-invalid={!!problem} aria-describedby={problem ? `${id}-p` : undefined} />
        </div>
      ) : null}
      {problem ? <p id={`${id}-p`} className="error" role="alert">{problem}</p> : null}
      <div className="row">{choices.map((c) => <button key={c.does} type="button" className={c.main ? 'button primary' : 'button secondary'} disabled={busy} onClick={() => void go(c.does, c.plain)}>{c.label}</button>)}</div>
    </>
  );
}
function Reported({ r, act }: { r: Desk['reported'][number]; act: Act }) {
  return (
    <li className="card review stack" data-part="card">
      <h3 className="break" dir="ltr">{address(r.host)}</h3>
      <p className="muted">{r.people === 1 ? 'One person' : `${r.people} people`}, first on {when(r.at)}{r.verdict ? `. Now ${r.verdict}.` : ''}</p>
      {/* Words, never links: nobody opens a reported site by a slip. */}
      <ul className="country-list">{r.urls.map((u) => <li key={u} className="break small" dir="ltr">{address(u)}</li>)}</ul>
      <Decide site={r.host} act={act} choices={[{ does: 'block', label: 'Block it', main: true }, { does: 'leave', label: 'Nothing wrong', plain: true }]} />
    </li>
  );
}
function AddSite({ act }: { act: Act }) {
  const id = useId();
  const [site, setSite] = useState('');
  return (
    <section className="card review stack" data-part="card" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Add a site</h2>
      <div className="field">
        <label htmlFor={id}>Site</label>
        <p id={`${id}-hint`} className="hint">Like example.com. Everything under it counts too.</p>
        <input id={id} value={site} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby={`${id}-hint`} onChange={(e) => setSite(e.target.value)} />
      </div>
      <Decide site={site} act={async (s, d, w) => { const p = await act(s, d, w); if (!p) setSite(''); return p; }} choices={[{ does: 'block', label: 'Block it', main: true }, { does: 'ask-trust', label: 'Ask to trust it' }]} />
    </section>
  );
}
function SiteCard({ s, act }: { s: Site; act: Act }) {
  return (
    <li className="card review stack" data-part="card">
      <h3 className="break" dir="ltr">{address(s.host)}</h3>
      {s.verdict ? <p className="muted">{s.verdict === 'blocked' ? 'Blocked' : 'Trusted'} since {when(s.at)}: <span dir="auto">{s.why}</span></p> : null}
      {s.ask ? (
        <>
          <p className="message attention">Asked: {s.ask === 'off' ? `take it off the ${s.verdict} list` : 'trust this site'}. <span dir="auto">{s.ask_why}</span></p>
          <Decide site={s.host} act={act} choices={[{ does: 'agree', label: 'Agree', main: true, plain: true }, { does: 'refuse', label: 'Refuse', plain: true }]} />
        </>
      ) : <Decide site={s.host} act={act} choices={[{ does: 'ask-off', label: 'Ask to take it off' }]} />}
    </li>
  );
}
