'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { safety } from '@yuhshi/registers';
import { Act } from './Act';
import { call } from '../lib/api';

export interface VideoItem {
  id: string;
  format: 'glints' | 'yarns';
  seconds: number;
  aspect: number;
  title: string | null;
  description: string | null;
  country: string | null;
  visibility: 'everyone' | 'connected' | 'only-me';
  why: 'first-public' | 'held' | 'look-again';
  rule: string | null;
  submittedAt: string;
  /** A text YuhYarn: its words on a colour card, no video. */
  card?: { words: string; card: string } | null;
}

const CARD = { spirit: 'Indigo', fusion: 'Indigo to violet', universe: 'Night', human: 'Teal', pulse: 'Coral', horizon: 'Amber', orbit: 'Blue' } as Record<string, string>;

const FORMAT = { glints: 'YuhGlints', yarns: 'YuhYarns' } as const;
const WHY = {
  held: { label: 'Held by a check', words: 'A frame looked like it may break a rule. Look closely before posting.' },
  'first-public': { label: 'First videos to everyone', words: "One of this account's first 3 videos to Everyone on YuhShi. Post it unless it breaks a rule." },
  'look-again': { label: 'Look again', words: 'The creator asked a person to look again at a removed video. Decide with fresh eyes; this is their only ask.' },
} as const;
const VISIBILITY = { everyone: 'Everyone on YuhShi', connected: 'Connected people', 'only-me': 'Only the creator' } as const;
const guidelineWords = (id: string) => safety.guidelines.find((g) => g.id === id)?.words.en ?? id;

function when(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Video review (L28): a new account's first 3 videos to Everyone, anything YuhShi's checks held, and look-again
 * requests. Held videos first, then the oldest. Reviewers see the video, its words and the country, never who made
 * it, and never their own videos. Removing needs a Community Guidelines rule from the translated list.
 */
export function VideosView({ announce }: { announce: (words: string) => void }) {
  const [items, setItems] = useState<VideoItem[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const r = await call<{ items: VideoItem[] }>('GET', '/internal/v1/videos/review');
    if (r.ok) setItems(r.items);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack">
      <div className="intro">
        <h1>Videos to review</h1>
        <p className="muted">Held videos first, then the oldest. You never see who made a video, and your own videos go to someone else.</p>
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
            <strong>No videos waiting.</strong>
          </p>
          <button type="button" className="button secondary" onClick={() => void load()}>
            Check again
          </button>
        </div>
      ) : (
        <ul className="cards" aria-label="Videos to review">
          {items.map((v) => (
            <VideoCard
              key={v.id}
              item={v}
              onDone={(words) => {
                announce(words);
                void load();
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function VideoCard({ item, onDone }: { item: VideoItem; onDone: (words: string) => void }) {
  const ids = { rule: useId() };
  const [rule, setRule] = useState(item.why === 'held' && item.rule ? item.rule : '');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [watched, setWatching] = useState(false);
  // A text YuhYarn is read right here, so it can be decided at once.
  const watching = watched || Boolean(item.card);
  const why = WHY[item.why];

  const decide = async (outcome: 'post' | 'remove') => {
    if (outcome === 'remove' && !rule) return setProblem('Choose the Community Guidelines rule it breaks.');
    setBusy(outcome);
    setProblem('');
    const r = await call('POST', `/internal/v1/videos/${item.id}/review`, outcome === 'post' ? { outcome } : { outcome, rule });
    setBusy('');
    if (!r.ok) return setProblem(r.message);
    onDone(outcome === 'post' ? 'Posted. The creator will see it as posted.' : `Removed under "${guidelineWords(rule)}". The creator will be told.`);
  };

  return (
    <li className="card review" data-part="card">
      <div className="stack-sm">
        <div className="title">
          <span className={`state ${item.why === 'held' ? 'attention' : ''}`}>{why.label}</span>
          <span className="name">{item.title ?? (item.card ? 'Text YuhYarn' : `Untitled ${FORMAT[item.format]}`)}</span>
        </div>
        <p className="muted small">
          {item.card ? 'Text YuhYarn' : FORMAT[item.format]} · {item.seconds} s · for {VISIBILITY[item.visibility]} · sent {when(item.submittedAt)}
          {item.country ? ` · ${item.country}` : ''}
        </p>
        <p className="small">{why.words}</p>
        {item.rule ? <p className="small">{item.why === 'look-again' ? 'Removed for' : 'Held for'}: {guidelineWords(item.rule)}</p> : null}
        {item.description ? (
          <blockquote className="quote">
            <p className="muted small">Description</p>
            <p>{item.description}</p>
          </blockquote>
        ) : null}
        {item.card ? (
          // A text YuhYarn has no video: the reviewer reads its words, exactly as they show on the card.
          <blockquote className="quote" data-testid="review-card">
            <p className="muted small">Words on the card · {CARD[item.card.card] ?? item.card.card}</p>
            <p className="card-words">{item.card.words.replace(/([._])(?=[^\s._])/gu, '$1\u200B')}</p>
          </blockquote>
        ) : watching ? (
          // Muted until the reviewer turns the sound on; never downloaded or kept on this device.
          <video className="review-video" src={`/internal/v1/videos/${item.id}/file`} controls muted preload="metadata" style={{ aspectRatio: String(item.aspect) }} aria-label={`Video: ${item.title ?? 'untitled'}`} />
        ) : (
          <div className="row">
            <button type="button" className="button secondary" onClick={() => setWatching(true)}>
              Watch the video
            </button>
          </div>
        )}
      </div>
      <div className="field">
        <label htmlFor={ids.rule}>Community Guidelines rule (to remove)</label>
        <select id={ids.rule} value={rule} onChange={(e) => setRule(e.target.value)}>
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
        <Act type="button" className="button primary" needs={[!watching && 'Take the video and watch it first.']} disabled={!!busy} onClick={() => void decide('post')}>
          {busy === 'post' ? 'Working' : 'Post it'}
        </Act>
        <Act type="button" className="button secondary" needs={[!watching && 'Take the video and watch it first.']} disabled={!!busy} onClick={() => void decide('remove')}>
          {busy === 'remove' ? 'Working' : 'Remove it'}
        </Act>
      </div>
      {!watching ? <p className="muted small">Watch the video before deciding.</p> : null}
    </li>
  );
}
