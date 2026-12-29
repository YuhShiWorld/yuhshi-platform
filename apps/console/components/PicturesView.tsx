'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { safety } from '@yuhshi/registers';
import { call } from '../lib/api';
import { Go } from './Go';

/**
 * Pictures and short videos a check wasn't sure of, before anyone sees them (registers/image-scan.v1.json). Staff see
 * the picture, what the check saw and where it is, never whose it is. Pictures in YuhChat never come here.
 */
type Held = { id: string; what: 'picture' | 'video'; kind: string; rule: string | null; found: string[]; at: string };
const PLACE: Record<string, string> = {
  profile: 'Profile photo', cover: 'Cover photo', exchange: 'In a YuhShi', comment: 'In a YuhComment or YuhSupport', logo: 'A business’s logo', blog: 'YuhBlog', event: 'A YuhEvent’s cover', live: 'A live’s picture', thumbnail: 'A video’s thumbnail', link: 'A link’s picture',
};
const SAW: Record<string, string> = {
  weapons: 'a weapon', drugs: 'drugs', violence: 'violence', gore: 'an injury or gore', 'hate-symbol': 'a hate symbol', child: 'a child', 'possible-impersonation': 'another member’s photo', copy: 'another seller’s picture', brand: 'the YuhShi logo', uncertain: 'something it wasn’t sure about',
};
const HINT: Record<string, string> = {
  'hate-symbol': 'A swastika is a sacred sign for Hindus, Buddhists and Jains, on temples, doorways, maps and at weddings. Refuse it only as a sign of hate.',
  child: 'YuhShi is for adults. A parent may show their child beside them; a photo of only a child can mean the account is a child’s.',
  'possible-impersonation': 'Two people can share a photo they are both in, or a drawing. Refuse it when one pretends to be the other.',
  weapons: 'Hunting, sport, history, films and cooking are fine. Threats and weapons for sale are not.',
};
const words = (id: string | null) => safety.guidelines.find((g) => g.id === id)?.words.en ?? null;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const list = (found: string[]) => found.map((f) => SAW[f] ?? f).join(' and ');

export function PicturesView({ announce }: { announce: (words: string) => void }) {
  const [items, setItems] = useState<Held[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<{ items: Held[] }>('GET', '/internal/v1/pictures');
    if (r.ok) setItems(r.items);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="intro">
        <h1>Pictures</h1>
        <p className="muted">Pictures a check wasn’t sure of. Nobody sees them until you decide. The oldest comes first, and yours go to someone else.</p>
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
        <p className="message good">Nothing needs you.</p>
      ) : (
        <ul className="cards" aria-label="Pictures to look at">
          {items.map((x) => (
            <Card
              key={x.id}
              item={x}
              onDone={(said) => {
                announce(said);
                setItems((all) => all?.filter((y) => y.id !== x.id) ?? null);
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Card({ item, onDone }: { item: Held; onDone: (words: string) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const [rule, setRule] = useState(item.rule && words(item.rule) ? item.rule : '');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const video = item.what === 'video';
  const src = `/internal/v1/pictures/${encodeURIComponent(item.id)}/file`;
  const saw = list(item.found);
  const decide = async (did: 'show' | 'refuse') => {
    setBusy(did);
    setProblem('');
    const r = await call('POST', `/internal/v1/pictures/${encodeURIComponent(item.id)}`, did === 'show' ? { did } : { did, rule });
    setBusy('');
    if (!r.ok) return setProblem(r.message);
    onDone(did === 'show' ? 'Shown.' : 'Refused and deleted.');
  };
  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className="name">{PLACE[item.kind] ?? 'Picture'}</span>
        </div>
        <p className="muted small">
          {video ? 'Short video' : 'Picture'} · sent {when(item.at)}
        </p>
        <p className="small">{saw ? `The check saw ${saw}. It can be wrong.` : 'The check wasn’t sure.'}</p>
        {item.found.map((f) => (HINT[f] ? <p key={f} className="small">{HINT[f]}</p> : null))}
        {!open ? (
          // Never shown by itself: whoever looks chooses the moment.
          <div className="row">
            <button type="button" className="button secondary" onClick={() => setOpen(true)}>
              {video ? 'Watch it' : 'Look at it'}
            </button>
          </div>
        ) : broken ? (
          <p className="error" role="alert">
            It couldn’t be opened. Load the page again.
          </p>
        ) : video ? (
          <video className="review-video" src={src} controls muted preload="metadata" onError={() => setBroken(true)} aria-label="The short video" />
        ) : (
          <img src={src} alt="The picture being checked" onError={() => setBroken(true)} style={{ maxInlineSize: 'min(100%, 24rem)', maxBlockSize: '60vh', objectFit: 'contain', alignSelf: 'flex-start', borderRadius: 'var(--yh-card-radius)' }} />
        )}
      </div>
      <div className="field">
        <label htmlFor={id}>Community Guidelines rule (to refuse)</label>
        <select id={id} value={rule} onChange={(e) => setRule(e.target.value)}>
          <option value="">Choose a rule</option>
          {safety.guidelines.map((g) => (
            <option key={g.id} value={g.id}>
              {g.words.en}
            </option>
          ))}
        </select>
      </div>
      {problem ? (
        <p className="error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="row">
        <Go busy={!!busy} needs={[[open && !broken, video ? 'Watch it first.' : 'Look at it first.']]} onClick={() => void decide('show')}>
          {busy === 'show' ? 'Working' : 'Show it'}
        </Go>
        <Go look="secondary" busy={!!busy} needs={[[open && !broken, video ? 'Watch it first.' : 'Look at it first.'], [!!rule, 'Choose the rule it breaks.']]} onClick={() => void decide('refuse')}>
          {busy === 'refuse' ? 'Working' : 'Refuse it'}
        </Go>
      </div>
    </li>
  );
}
