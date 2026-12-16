'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { call } from '../lib/api';
import { videoIdFrom } from '../lib/spotlight';

/**
 * YuhSpotlight (MVP2, owner 2026-12-16): staff with the content role choose a posted, public video with a reason; its
 * creator is asked and it shows only after their yes, until they take it out. Never paid, ranked or counted.
 */
type Item = { videoId: string; title: string | null; creator: string | null; reason: string; askedAt: string; state: 'asked' | 'yes' | 'no' | 'out' };

const STATE_WORDS: Record<Item['state'], string> = {
  asked: 'Waiting for the creator',
  yes: 'In YuhSpotlight',
  no: 'Creator said no',
  out: 'Taken out by the creator',
};

export function SpotlightView({ announce }: { announce: (words: string) => void }) {
  const ids = { video: useId(), reason: useId(), videoHint: useId(), reasonHint: useId() };
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  const [video, setVideo] = useState('');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    const r = await call<{ items: Item[] }>('GET', '/internal/v1/spotlight');
    if (r.ok) setItems(r.items);
    else setError(r.message);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const choose = async () => {
    const videoId = videoIdFrom(video);
    if (!videoId) return setProblem('Paste the video’s id (it starts with vid_) or a YuhShi link that contains it.');
    if (!reason.trim()) return setProblem('Say why it is meaningful: the creator reads this.');
    setProblem('');
    setBusy(true);
    const r = await call<{ asked: boolean }>('POST', '/internal/v1/spotlight', { videoId, reason: reason.trim() });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    announce(r.asked ? 'Asked the creator. It shows only after they say yes.' : 'That video was already chosen.');
    setVideo('');
    setReason('');
    void load();
  };

  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">YuhSpotlight</h1>
        <p className="muted">
          Choose contributions the community will find meaningful: culture, learning, creative work, missions. The creator is asked and it shows only after their yes. Never
          because of numbers, money or who someone is.
        </p>
      </div>
      <form
        className="card review stack"
        data-part="card"
        onSubmit={(e) => {
          e.preventDefault();
          void choose();
        }}
      >
        <div className="field">
          <label htmlFor={ids.video}>Video</label>
          <input id={ids.video} value={video} onChange={(e) => setVideo(e.target.value)} aria-describedby={ids.videoHint} autoComplete="off" spellCheck={false} />
          <p id={ids.videoHint} className="muted">
            Its id, or a YuhShi link that contains it. Only posted videos everyone can see.
          </p>
        </div>
        <div className="field">
          <label htmlFor={ids.reason}>Why it is meaningful</label>
          <textarea id={ids.reason} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={ids.reasonHint} rows={3} maxLength={300} />
          <p id={ids.reasonHint} className="muted">
            One or two plain sentences. The creator sees this when they are asked.
          </p>
        </div>
        {problem ? (
          <p className="error" role="alert">
            {problem}
          </p>
        ) : null}
        <div>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? 'Asking' : 'Ask the creator'}
          </button>
        </div>
      </form>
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
            <strong>Nothing chosen yet.</strong>
          </p>
        </div>
      ) : (
        <ul className="cards" aria-label="Chosen for YuhSpotlight">
          {items.map((v) => (
            <li key={v.videoId} data-part="card" className="card review stack">
              <p>
                <strong>{v.title || 'Untitled video'}</strong>
                {v.creator ? <span className="muted" dir="ltr"> · @{v.creator.replace(/([._])/g, '$1\u200B')}</span> : null}
              </p>
              <p className="muted">{v.reason}</p>
              <p>
                <span className={v.state === 'yes' ? 'message success' : 'muted'}>{STATE_WORDS[v.state]}</span>
                <span className="muted"> · asked {new Date(v.askedAt).toLocaleDateString()}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
