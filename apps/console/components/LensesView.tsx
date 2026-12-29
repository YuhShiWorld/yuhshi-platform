'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { places } from '@yuhshi/registers';
import { findMatches } from '@yuhshi/registers/find';
import { fusion, neutral, parts } from '@yuhshi/tokens';
import { PATTERN_MAX } from '@yuhshi/registers/culture-art';
import { layArt, lenses, type CultureLens, type LensWay } from '@yuhshi/registers/lenses';
import { call } from '../lib/api';
import { countryName } from '../lib/model';

/**
 * Culture lenses (registers/lenses.v1.json). Staff add one and see it on a sample picture; cultural advisors answer yes or
 * no and say how they know the culture. Nobody outside YuhShi's staff sees a lens before enough advisors have said yes. Drawn by the
 * same rule as the camera (`layArt`), so what is approved is what people get.
 */
type Lens = Omit<CultureLens, 'way'> & { way: Way; /** What the artist hid in a stamp. */ hidden: string | null; status: 'waiting' | 'open' | 'no' | 'down'; round: number; maker: string | null; yours: boolean; answered: boolean; downWhy: string | null; answers: Array<{ name: string | null; yes: boolean; knows: string; note: string | null }>; notes: Array<{ id: string; words: string }> };
type Board = { needed: number; lenses: Lens[] };
type As = 'content' | 'culture';
const C = lenses.culture;
/** A lens, or art the same advisors look at that is never one (registers/lenses.v1.json culture.kinds). */
type Way = LensWay | 'gift' | 'pattern' | 'stamp';
const isKind = (w: Way): w is Exclude<Way, LensWay> => (C.kinds.all as string[]).includes(w);
const WAYS: Record<Way, string> = { gift: 'A YuhGift', pattern: 'A pattern for avatars and YuhShi covers', stamp: 'A stamp for one place in YuhPassport', behind: 'Behind the person, such as a landmark or a view', corners: 'In the four corners', drift: 'Drifting down both sides', foot: 'Along the foot, such as a landmark or skyline', sides: 'Down both sides', top: 'Along the top' };
const STATUS = { waiting: 'Waiting for advisors', open: 'Open to everyone', no: 'An advisor said no', down: 'Taken down' };
const waysAZ = (Object.keys(WAYS) as Way[]).sort((a, b) => WAYS[a].localeCompare(WAYS[b], 'en'));

/** The lens on a sample picture, upright and wide; the oval is where the person is, which no lens in front may touch. */
function Sample({ art, way, name }: { art: string | null; way: Way; name: string }) {
  const tall = useRef<HTMLCanvasElement>(null);
  const wide = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const img = new Image();
    const draw = () => {
      for (const c of [tall.current, wide.current]) {
        const g = c?.getContext('2d');
        if (!c || !g) continue;
        const light = g.createLinearGradient(0, 0, c.width, c.height);
        light.addColorStop(0, fusion.violet);
        light.addColorStop(1, parts.lens.back);
        g.fillStyle = light;
        g.fillRect(0, 0, c.width, c.height);
        if (way === 'behind' && img.naturalWidth) {
          // As it is drawn behind a person: it fills the picture, cut at the sides rather than stretched.
          const k = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight);
          g.drawImage(img, (c.width - img.naturalWidth * k) / 2, (c.height - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
        }
        g.strokeStyle = neutral.white;
        g.setLineDash([6, 6]);
        g.beginPath();
        g.ellipse(lenses.clear.x * c.width, lenses.clear.y * c.height, lenses.clear.rx * c.width, lenses.clear.ry * c.height, 0, 0, Math.PI * 2);
        g.stroke();
        if (!img.naturalWidth) continue;
        if (isKind(way)) continue;
        for (const s of layArt(way, img.naturalWidth / img.naturalHeight, c.width, c.height, lenses.motion.stillAt)) {
          if (s.k !== 'art') continue;
          g.save();
          g.globalAlpha = s.a;
          g.translate(s.x, s.y);
          if (s.flip) g.scale(-1, 1);
          g.drawImage(img, -s.w / 2, -s.h / 2, s.w, s.h);
          g.restore();
        }
      }
    };
    draw();
    if (!art) return;
    img.onload = draw;
    img.src = art;
    return () => {
      img.onload = null;
    };
  }, [art, way]);
  if (isKind(way)) return art ? <img src={art} width={148} height={148} alt={`${name || 'The picture'}, ${way === 'gift' ? 'as large as it is when someone chooses it in YuhGifts' : way === 'pattern' ? 'the whole sheet; an avatar shows it in a circle behind the head' : 'as large as it is in YuhPassport'}`} style={{ maxInlineSize: '100%' }} /> : null;
  const box = { borderRadius: 'var(--yh-card-radius)', maxInlineSize: '100%', blockSize: 'auto' } as const;
  return (
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <canvas ref={tall} width={180} height={320} style={box} role="img" aria-label={`${name || 'The lens'} on an upright picture. ${WAYS[way]}.`} />
      <canvas ref={wide} width={320} height={180} style={box} role="img" aria-label={`${name || 'The lens'} on a wide picture. ${WAYS[way]}.`} />
    </div>
  );
}

function Countries({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const id = useId();
  const [q, setQ] = useState('');
  const found = q.trim() ? findMatches(places.map((p) => p.code).filter((c) => !value.includes(c)), q, { name: countryName, code: (c) => c }).slice(0, 8) : [];
  return (
    <div className="field">
      <label htmlFor={id}>Countries it is from</label>
      <input id={id} type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="row">
        {found.map((c) => <button key={c} type="button" className="button secondary" onClick={() => { onChange([...value, c]); setQ(''); }}>Add {countryName(c)}</button>)}
        {value.map((c) => <button key={c} type="button" className="button quiet" onClick={() => onChange(value.filter((x) => x !== c))}>Remove {countryName(c)}</button>)}
      </div>
    </div>
  );
}

function LensForm({ lens, onSaved, onCancel }: { lens: Lens | null; onSaved: (b: Board) => void; onCancel: () => void }) {
  const id = useId();
  const [v, setV] = useState({ name: lens?.name ?? '', origin: lens?.origin ?? '', meaning: lens?.meaning ?? '', artist: lens?.artist ?? '', hidden: lens?.hidden ?? '' });
  const [from, setFrom] = useState<string[]>(lens?.places ?? []);
  const [way, setWay] = useState<Way>(lens?.way ?? 'corners');
  const [art, setArt] = useState<string | null>(null);
  const [plain, setPlain] = useState(false);
  const [rights, setRights] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setProblem('');
    const r = await call<Board>(lens ? 'PUT' : 'POST', `/internal/v1/lenses${lens ? `/${lens.id}` : ''}`, { ...v, places: from, way, sacred: !plain, rights, ...(art ? { art: art.split(',')[1] } : {}) });
    setBusy(false);
    if (!r.ok) return setProblem(r.message);
    onSaved(r);
  };
  const line = (k: keyof typeof v, label: string, rows = 1) => (
    <div className="field">
      <label htmlFor={`${id}-${k}`}>{label}</label>
      {rows > 1 ? <textarea id={`${id}-${k}`} rows={rows} maxLength={C.limits[k]} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /> : <input id={`${id}-${k}`} maxLength={C.limits[k]} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}
    </div>
  );
  return (
    <div className="card review stack" data-part="card">
      <h2>{lens ? `Change ${lens.name}` : 'Add culture art'}</h2>
      {lens ? <p className="muted">Any change hides it and asks the advisors again.</p> : null}
      <div className="field">
        <label htmlFor={`${id}-art`}>{lens ? 'New picture (only if it changes)' : 'The picture'}: {way === 'pattern' ? `an SVG file with filled paths only, on a sheet of 0 0 100 100, up to ${PATTERN_MAX} letters and numbers` : `a PNG${way === 'behind' ? '' : ' with a see-through background'}${isKind(way) ? ', as wide as it is high' : ''}, up to ${C.art.maxBytes / 1000} KB`}</label>
        <input id={`${id}-art`} key={way === 'pattern' ? 'svg' : 'png'} type="file" accept={way === 'pattern' ? 'image/svg+xml' : 'image/png'} onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return setArt(null);
          const read = new FileReader();
          read.onload = () => setArt(String(read.result));
          read.readAsDataURL(f);
        }} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-way`}>What it is, or where a lens goes</label>
        <select id={`${id}-way`} value={way} onChange={(e) => { setWay(e.target.value as Way); setArt(null); }}>{waysAZ.map((w) => <option key={w} value={w}>{WAYS[w]}</option>)}</select>
      </div>
      <Sample art={art ?? (lens ? `/internal/v1/lenses/${lens.id}/art` : null)} way={way} name={v.name} />
      {line('name', 'Name')}
      {line('origin', 'Which people or place it is from')}
      <Countries value={from} onChange={setFrom} />
      {line('meaning', 'What it means, in words everyone reads', 3)}
      {line('artist', 'Who drew it')}
      {way === 'stamp' ? line('hidden', 'What the artist hid in it for people to find, if anything, in their words') : null}
      <label className="check"><input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} /><span>It is not sacred, ceremonial or for mourning, and anyone may wear it</span></label>
      <label className="check"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} /><span>{way === 'gift' ? 'The artist has signed the Culture Collections agreement' : 'The artist has agreed that YuhShi may offer it'}</span></label>
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      <div className="row">
        <button type="button" className="button primary" disabled={busy} onClick={() => void save()}>Send to the advisors</button>
        <button type="button" className="button secondary" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function LensCard({ l, as, needed, act, onChange }: { l: Lens; as: As; needed: number; act: (path: string, body: object, done: string) => Promise<string | null>; onChange: () => void }) {
  const id = useId();
  const [knows, setKnows] = useState('');
  const [note, setNote] = useState('');
  const [why, setWhy] = useState('');
  const [taking, setTaking] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (path: string, body: object, done: string) => {
    setBusy(true);
    setProblem((await act(path, body, done)) ?? '');
    setBusy(false);
  };
  const answer = (yes: boolean) => run(`/internal/v1/lenses/${l.id}/answer`, { yes, knows, note, round: l.round }, yes ? 'Your yes is kept.' : 'Your no is kept. It is stopped until it is changed.');
  const yeses = l.answers.filter((a) => a.yes).length;
  return (
    <li className="card review stack" data-part="card">
      <h2 dir="auto">{l.name}</h2>
      <p className="muted">{STATUS[l.status]}{l.status === 'waiting' ? ` · ${yeses} of ${needed} have said yes` : ''}{l.downWhy ? <>: <bdi>{l.downWhy}</bdi></> : null}</p>
      <Sample art={`/internal/v1/lenses/${l.id}/art?as=${as}&round=${l.round}`} way={l.way} name={l.name} />
      <p><strong><bdi>{l.origin}</bdi></strong> · {l.places.map(countryName).join(', ')}</p>
      <p dir="auto">{l.meaning}</p>
      {l.hidden ? <p dir="auto">Hidden in it: {l.hidden}</p> : null}
      <p className="muted">Drawn by <bdi>{l.artist}</bdi>{l.maker ? <> · added by <bdi>{l.maker}</bdi></> : null} · {WAYS[l.way]}</p>
      {l.answers.length ? <ul>{l.answers.map((a, i) => <li key={i}><strong>{a.yes ? 'Yes' : 'No'}</strong>, <bdi>{a.name ?? 'an advisor'}</bdi>: <bdi>{a.knows}</bdi>{a.note ? <> · <bdi>{a.note}</bdi></> : null}</li>)}</ul> : null}
      {l.notes.length ? (
        <>
          <h3>What people say isn’t right</h3>
          <ul>{l.notes.map((n) => <li key={n.id} className="stack-sm"><p dir="auto">{n.words}</p><button type="button" className="button quiet" disabled={busy} onClick={() => void run(`/internal/v1/lenses/notes/${n.id}/done`, { as }, 'Marked as looked at.')}>Looked at</button></li>)}</ul>
        </>
      ) : null}
      {as === 'culture' && l.status === 'waiting' ? (
        l.yours ? <p className="muted">You added or changed this, so someone else answers.</p> : l.answered ? <p className="muted">You have answered. {needed} different advisors must say yes.</p> : (
          <>
            <div className="field"><label htmlFor={`${id}-k`}>How you know this culture</label><textarea id={`${id}-k`} rows={2} maxLength={C.limits.note} value={knows} onChange={(e) => setKnows(e.target.value)} /></div>
            <div className="field"><label htmlFor={`${id}-n`}>What is wrong (needed for a no)</label><textarea id={`${id}-n`} rows={2} maxLength={C.limits.note} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <div className="row">
              <button type="button" className="button primary" disabled={busy} onClick={() => void answer(true)}>Yes, it is right</button>
              <button type="button" className="button secondary" disabled={busy} onClick={() => void answer(false)}>No</button>
            </div>
          </>
        )
      ) : null}
      {taking ? <div className="field"><label htmlFor={`${id}-w`}>Why it comes down (the other staff read this)</label><textarea id={`${id}-w`} rows={2} maxLength={C.limits.note} value={why} onChange={(e) => setWhy(e.target.value)} /></div> : null}
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      <div className="row">
        {as === 'content' ? <button type="button" className="button secondary" disabled={busy} onClick={onChange}>Change it</button> : null}
        {l.status === 'down' ? null : taking ? (
          <>
            <button type="button" className="button danger" disabled={busy} onClick={() => void run(`/internal/v1/lenses/${l.id}/down`, { as, why }, `${l.name} is taken down.`)}>Take it down</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => setTaking(false)}>Cancel</button>
          </>
        ) : <button type="button" className="button secondary" onClick={() => setTaking(true)}>Take it down…</button>}
      </div>
    </li>
  );
}

export function LensesView({ announce, as }: { announce: (words: string) => void; as: As }) {
  const [b, setB] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Lens | 'new' | null>(null);
  const load = useCallback(async () => {
    setError('');
    const r = await call<Board>('GET', `/internal/v1/lenses?as=${as}`);
    if (!r.ok) return setError(r.message);
    setB(r);
  }, [as]);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (path: string, body: object, done: string) => {
    const r = await call<Board>('POST', path, body);
    if (!r.ok) return r.message;
    setB(r);
    announce(done);
    return null;
  };
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">{as === 'culture' ? 'Culture advice' : 'Culture art'}</h1>
        <p className="muted">Lenses, YuhGifts, patterns for avatars and covers, and a place’s own stamp for YuhPassport, drawn by or with people of that culture. Nobody sees it until {b?.needed ?? C.advisorsNeeded} different cultural advisors have said yes. Never: {C.never.slice(0, 4).join('; ')}.</p>
      </div>
      {error ? (
        <div className="message attention" role="alert"><p>{error}</p><button type="button" className="button secondary" onClick={() => void load()}>Try again</button></div>
      ) : !b ? <p role="status" className="muted">Loading</p> : (
        <>
          {as === 'content' && !form ? <div className="row"><button type="button" className="button primary" onClick={() => setForm('new')}>Add culture art</button></div> : null}
          {form ? <LensForm key={form === 'new' ? 'new' : form.id} lens={form === 'new' ? null : form} onCancel={() => setForm(null)} onSaved={(next) => { setB(next); setForm(null); announce('Sent to the advisors. Nobody else sees it yet.'); }} /> : null}
          {b.lenses.length ? (
            <ul className="cards" aria-label="Culture art">{b.lenses.map((l) => <LensCard key={`${l.id}-${l.round}`} l={l} as={as} needed={b.needed} act={act} onChange={() => { setForm(l); window.scrollTo({ top: 0 }); }} />)}</ul>
          ) : (
            <div className="empty" data-part="card"><p><strong>No culture art yet.</strong></p><p>YuhShi’s own lenses, YuhGifts and patterns are open to everyone and need no advisor.</p></div>
          )}
        </>
      )}
    </div>
  );
}
