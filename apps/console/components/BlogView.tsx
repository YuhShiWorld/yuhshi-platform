'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { blog, L, postChecks, type Check } from '@yuhshi/registers/blog';
import { switches } from '@yuhshi/registers/switches';
import { Act } from './Act';
import { call } from '../lib/api';
import { timesAround } from '../lib/blog';

/**
 * YuhBlog (B25; owner 2026-12-17): staff with the Blog role write, and a second staff member approves every post before
 * it goes out. Drafts save by themselves; the checks say in plain words what to fix; a reviewer gets a preview link that
 * ends by itself. Approved posts go live at once, at a time (seen in other time zones first) or after an embargo.
 */
type Brief = { id: string; title: string; status: string; author: string; authorId: string; submittedBy: string | null; updatedAt: string; publishAt: string | null; live: boolean };
type Post = {
  id: string; slug: string; status: string; title: string; summary: string; words: string; inShort: string[]; cover: { id: string; alt: string } | null; topics: string[];
  author: { id: string; name: string }; submittedBy: string | null; publishAt: string | null; embargoUntil: string | null; correction: string | null; live: boolean; letter: boolean; feature: string | null; checks: Check[];
};
type Topic = { id: string; name: string };

const STATUS_WORDS: Record<string, string> = {
  draft: 'Draft',
  review: 'Waiting for a second staff member',
  approved: 'Approved',
  scheduled: 'Scheduled',
  published: 'Published',
  unpublished: 'Unpublished (answers 410)',
};
const SAVE_AFTER_MS = 1200;

export function BlogView({ announce }: { announce: (words: string) => void }) {
  const [posts, setPosts] = useState<Brief[] | null>(null);
  const [me, setMe] = useState('');
  const [topics, setTopics] = useState<Topic[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [authorName, setAuthorName] = useState('');
  const [letter, setLetter] = useState<{ slug: string; title: string; queuedAt: string }[]>([]);
  const nameId = useId();

  const load = useCallback(async () => {
    setError('');
    const [p, t] = await Promise.all([call<{ me: string; posts: Brief[] }>('GET', '/internal/v1/blog/posts'), call<{ topics: Topic[] }>('GET', '/internal/v1/blog/topics')]);
    if (p.ok) {
      setPosts(p.posts);
      setMe(p.me);
    } else setError(p.message);
    if (t.ok) setTopics(t.topics);
    const l = await call<{ posts: { slug: string; title: string; queuedAt: string }[] }>('GET', '/internal/v1/blog/letter-next');
    if (l.ok) setLetter(l.posts);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (!authorName.trim()) return announce('Write the name readers will see first.');
    const r = await call<{ post: Post }>('POST', '/internal/v1/blog/posts', { title: '', authorName: authorName.trim() });
    if (!r.ok) return announce(r.message);
    setOpen(r.post.id);
    void load();
  };

  if (open) return <BlogEditor id={open} me={me} topics={topics} announce={announce} onClose={() => { setOpen(null); void load(); }} />;

  const queue = (posts ?? []).filter((p) => p.status === 'review' && p.authorId !== me && p.submittedBy !== me);
  return (
    <div className="stack">
      <div className="intro">
        <h1 className="name-title">{blog.name.product}</h1>
        <p className="muted">YuhShi’s own voice. A second staff member approves every post before it goes out, and readers see only approved words. No comments.</p>
      </div>
      <form
        className="card review stack"
        data-part="card"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <div className="field">
          <label htmlFor={nameId}>Name readers see</label>
          <input id={nameId} value={authorName} onChange={(e) => setAuthorName(e.target.value)} maxLength={L.authorNameMax} autoComplete="off" />
          <p className="muted">Your staff display name. Your real name only if you choose it.</p>
        </div>
        <div>
          <button type="submit" className="button primary">
            New post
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
      ) : posts === null ? (
        <p role="status" className="muted">
          Loading
        </p>
      ) : (
        <>
          <section className="stack" aria-labelledby="blog-queue">
            <h2 id="blog-queue">Waiting for you to approve</h2>
            {queue.length ? <PostList posts={queue} onOpen={setOpen} /> : <p className="muted">Nothing is waiting for you.</p>}
          </section>
          <section className="stack" aria-labelledby="blog-all">
            <h2 id="blog-all">All posts</h2>
            {posts.length ? <PostList posts={posts} onOpen={setOpen} /> : <div className="empty" data-part="card"><p><strong>No posts yet.</strong></p></div>}
          </section>
          {/* The next YuhLetter issue: approved posts waiting to go out with it. Each issue has its own second-staff approval. */}
          <section className="stack" aria-labelledby="blog-letter" data-testid="blog-letter">
            <h2 id="blog-letter">Next YuhLetter issue</h2>
            {letter.length ? (
              <ul className="list">
                {letter.map((p) => (
                  <li key={p.slug}>{p.title}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">No posts are waiting for the next issue.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function PostList({ posts, onOpen }: { posts: Brief[]; onOpen: (id: string) => void }) {
  return (
    <ul className="cards">
      {posts.map((p) => (
        <li key={p.id} data-part="card" className="card review stack">
          <p>
            <strong>{p.title || 'Untitled'}</strong>
            <span className="muted"> · {STATUS_WORDS[p.status] ?? p.status} · {p.author}</span>
          </p>
          <div>
            <button type="button" className="button secondary" onClick={() => onOpen(p.id)}>
              Open
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function BlogEditor({ id, me, topics, announce, onClose }: { id: string; me: string; topics: Topic[]; announce: (words: string) => void; onClose: () => void }) {
  const [post, setPost] = useState<Post | null>(null);
  const [draft, setDraft] = useState<Post | null>(null);
  const [saved, setSaved] = useState<'saved' | 'saving' | 'offline'>('saved');
  const [when, setWhen] = useState('');
  const [embargo, setEmbargo] = useState('');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const f = { title: useId(), summary: useId(), words: useId(), cover: useId(), alt: useId(), when: useId(), embargo: useId(), note: useId(), correction: useId(), feature: useId() };

  useEffect(() => {
    void call<{ post: Post }>('GET', `/internal/v1/blog/posts/${id}`).then((r) => {
      if (r.ok) {
        setPost(r.post);
        setDraft(r.post);
      } else announce(r.message);
    });
  }, [id, announce]);

  // Drafts save by themselves a moment after typing stops; nothing is lost if the browser closes.
  const change = (patch: Partial<Post>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setSaved('saving');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save({ ...patch }), SAVE_AFTER_MS);
  };
  const pending = useRef<Partial<Post>>({});
  const save = async (patch: Partial<Post>) => {
    pending.current = { ...pending.current, ...patch };
    const body = pending.current;
    const r = await call<{ post: Post }>('PUT', `/internal/v1/blog/posts/${id}`, body);
    if (!r.ok) return setSaved(r.code === 'offline' ? 'offline' : 'saved');
    pending.current = {};
    setPost(r.post);
    setSaved('saved');
  };

  if (!post || !draft) return <p role="status" className="muted">Loading</p>;
  const checks = postChecks({ title: draft.title, summary: draft.summary, words: draft.words, cover: draft.cover, topics: draft.topics, inShort: draft.inShort });
  const blocking = checks.filter((c) => c.blocks);
  const reviewer = post.status === 'review' && post.author.id !== me && post.submittedBy !== me;
  const act = async (what: 'submit' | 'approve' | 'return' | 'unpublish' | 'preview', body: Record<string, unknown> = {}) => {
    if (timer.current) {
      clearTimeout(timer.current);
      await save({});
    }
    const r = await call<{ post?: Post; path?: string }>('POST', `/internal/v1/blog/posts/${id}/${what}`, body);
    if (!r.ok) return announce(r.message);
    if (what === 'preview' && r.path) return setPreview(r.path);
    const said: Record<string, string> = { submit: 'Sent for review. A second staff member approves it.', approve: 'Approved.', return: 'Sent back to the writer.', unpublish: 'Unpublished. Its address answers 410.' };
    announce(said[what] ?? '');
    if (r.post) {
      setPost(r.post);
      setDraft(r.post);
    } else onClose();
  };
  const at = when ? new Date(when) : null;

  return (
    <div className="stack">
      <div className="intro">
        <p>
          <button type="button" className="button secondary" onClick={onClose}>
            Back to posts
          </button>
        </p>
        <h1 className="name-title">{draft.title || 'Untitled'}</h1>
        <p className="muted" role="status">
          {STATUS_WORDS[post.status] ?? post.status} · {saved === 'saving' ? 'Saving' : saved === 'offline' ? 'Offline: kept here and saved when you are back' : 'Saved'}
        </p>
      </div>
      <div className="card review stack" data-part="card">
        <div className="field">
          <label htmlFor={f.title}>Title</label>
          <input id={f.title} value={draft.title} onChange={(e) => change({ title: e.target.value })} maxLength={L.titleMax * 2} />
          <p className="muted">{draft.title.length} of {L.titleMax} · Sentence case</p>
        </div>
        <div className="field">
          <label htmlFor={f.summary}>Summary</label>
          <textarea id={f.summary} value={draft.summary} onChange={(e) => change({ summary: e.target.value })} rows={2} maxLength={L.summaryMax * 2} />
          <p className="muted">{draft.summary.length} of {L.summaryMax} · shown on the sharing card and in search</p>
        </div>
        <div className="field">
          <label htmlFor={f.cover}>Cover picture</label>
          <input id={f.cover} value={draft.cover?.id ?? ''} onChange={(e) => change({ cover: { id: e.target.value.trim(), alt: draft.cover?.alt ?? '' } })} autoComplete="off" spellCheck={false} />
          <p className="muted">The picture’s id (pic_…). It passes YuhShi’s picture checks.</p>
        </div>
        <div className="field">
          <label htmlFor={f.alt}>What the cover shows</label>
          <input id={f.alt} value={draft.cover?.alt ?? ''} onChange={(e) => change({ cover: { id: draft.cover?.id ?? '', alt: e.target.value } })} maxLength={L.altMax} />
        </div>
        <fieldset className="field">
          <legend>Topics (up to {L.topicsMax})</legend>
          {topics.map((t) => (
            <label key={t.id} className="check">
              <input type="checkbox" checked={draft.topics.includes(t.id)} onChange={(e) => change({ topics: e.target.checked ? [...draft.topics, t.id] : draft.topics.filter((x) => x !== t.id) })} /> {t.name}
            </label>
          ))}
        </fieldset>
        <div className="field">
          <label htmlFor={f.feature}>The service it is about</label>
          <select id={f.feature} value={draft.feature ?? ''} onChange={(e) => change({ feature: e.target.value || null })}>
            <option value="">None: everyone gets it</option>
            {switches.features.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <p className="muted">Where that service is switched off, the post is left out of YuhLetter and of the card in the app.</p>
        </div>
        <div className="field">
          <label htmlFor={f.words}>Words</label>
          <textarea id={f.words} value={draft.words} onChange={(e) => change({ words: e.target.value })} rows={16} />
          <ul className="muted">
            <li><code>##</code> and <code>###</code> start a heading; <code>-</code> a list; <code>&gt;</code> a quote</li>
            <li><code>[words]</code> then <code>(https://…)</code>, written together, makes a link</li>
            <li><code>![what it shows]</code> then <code>(picture:id)</code>, written together, places a picture</li>
            <li><code>::video code</code> places a YuhShi video</li>
          </ul>
        </div>
        {post.live ? (
          <div className="field">
            <label htmlFor={f.correction}>What changed</label>
            <input id={f.correction} value={draft.correction ?? ''} onChange={(e) => change({ correction: e.target.value })} maxLength={280} />
            <p className="muted">Readers see “Updated on” with this note; it is listed on the Corrections page.</p>
          </div>
        ) : null}
      </div>
      <section className="card review stack" data-part="card" aria-labelledby="blog-checks">
        <h2 id="blog-checks">Checks</h2>
        {checks.length ? (
          <ul>
            {checks.map((c) => (
              <li key={c.id}>
                {c.blocks ? <strong>Fix: </strong> : <span>Note: </span>}
                {c.words}
              </li>
            ))}
          </ul>
        ) : (
          <p>Everything checks out.</p>
        )}
      </section>
      <section className="card review stack" data-part="card" aria-labelledby="blog-steps">
        <h2 id="blog-steps">Next step</h2>
        <div className="row">
          <button type="button" className="button secondary" onClick={() => void act('preview')}>
            Make a preview link
          </button>
          {post.status === 'draft' || (post.live && post.status === 'published') ? (
            <Act type="button" className="button primary" needs={[blocking.length > 0 && 'Put the marked lines right first. They are listed on this page.']} onClick={() => void act('submit')}>
              Send for review
            </Act>
          ) : null}
        </div>
        {preview ? (
          <p>
            Preview link, ends in {blog.preview.hours} hours and is never in search: <code>{preview}</code>
          </p>
        ) : null}
        {reviewer || post.live ? (
          <div className="field">
            <label htmlFor={f.note}>{reviewer ? 'Note to the writer (to send it back)' : 'Why it is unpublished'}</label>
            <input id={f.note} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </div>
        ) : null}
        {reviewer ? (
          <div className="stack">
            {!post.live ? (
              <>
                <div className="field">
                  <label htmlFor={f.when}>Publish at (leave empty for now)</label>
                  <input id={f.when} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                  {at ? <p className="muted">{timesAround(at).join(' · ')}</p> : null}
                </div>
                <div className="field">
                  <label htmlFor={f.embargo}>Held until (embargo, optional)</label>
                  <input id={f.embargo} type="datetime-local" value={embargo} onChange={(e) => setEmbargo(e.target.value)} />
                  <p className="muted">Nothing about it is public before then, not even in the sitemap.</p>
                </div>
              </>
            ) : null}
            <div className="row">
              <Act type="button" className="button primary" needs={[blocking.length > 0 && 'Put the marked lines right first. They are listed on this page.']} onClick={() => void act('approve', { publishAt: at?.toISOString(), embargoUntil: embargo ? new Date(embargo).toISOString() : undefined })}>
                Approve
              </Act>
              <button type="button" className="button secondary" onClick={() => void act('return', { note })}>
                Send back
              </button>
            </div>
          </div>
        ) : post.status === 'review' ? (
          <p className="muted">Waiting for a second staff member: not the writer and not the one who sent it.</p>
        ) : null}
        {post.live && post.status !== 'unpublished' ? (
          <div className="row">
            <button type="button" className="button secondary" onClick={() => (note.trim() ? void act('unpublish', { note }) : announce('Write why in the note first.'))}>
              Unpublish
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
