/**
 * Comments under a video (owner, 2026-12-11: "designed same style like that of Facebook ... across the entire YuhShi
 * ecosystem"), within YuhShi's own rules: words stay with the video; the creator approves held ones; never a private
 * message (registers/video.v1.json comments).
 *
 * - Newest comments at the top; each thread's replies folded under "View N replies" and read in the order written,
 *   one level deep (a reply to a reply joins the thread and starts with @name).
 * - Avatar, name · how long ago (on this device's clock and time zone; tap the time for the exact date and time),
 *   the words with tappable @mentions, then a row of small actions: Reply, Edit (15 minutes, 5 times), Remove.
 * - One docked bar at the bottom (`Composer` in @yuhshi/ui): "Comment as Ama" in the empty box; Reply fills
 *   "@name " and opens the keyboard with "Replying to Name · Cancel" above the box; @mentions typed by hand light up
 *   when they will reach someone (the same rule as sending). Undo send and Undo after deleting last 5 seconds; on a
 *   keyboard, ↑ in an empty box edits your last comment.
 */
import { PersonDoor } from './PersonDoor';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Pressable, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { mentionsIn, orderThreads, video, type CommentOrder } from '@yuhshi/registers/video';
import { findMatches } from '@yuhshi/registers/find';
import { edits } from '@yuhshi/registers/edits';
import { wordStrength } from '@yuhshi/registers/engagement';
import { control, iconSize, parts, space } from '@yuhshi/tokens';
import { timeOf } from '../video-ahead';
import { Avatar, Bridge, Button, Composer, CreatorChip, EngagementWord, engagementTint, handleText, handlesIn, Icon, IconButton, ReadMore, RemovedAvatar, SearchChips, Skeleton, Text, TextField, ThreadItem, ThreadToggle, threadHue, useInputKind, useKeyboardOpen, useTheme, type ComposerHandle, type IconName, type SearchChip } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import type { KindFlag } from '@yuhshi/registers/kind-words';
import { hurtful } from '../kind-words';
import { KindAsk, PublicWords, type WordsCover } from './KindWords';
import { OffBar } from './Violation';
import { useOff } from '../account-status';
import { AppSheet } from './AppSheet';
import { MentionText } from './Mentions';
import { LinkPreviewFor, linkWhileWriting } from './LinkPreview';
import { useWritingBar } from '../typing';
import { Picker, groupOfSticker, stickerTint } from './Picker';
import { StickerArt } from './StickerArt';
import { buzz } from '../haptics';
import { languageLabel } from '../lists';
import { isolate } from '../text-breaks';
import { signWords } from '../chat-signs';
import { UndoBar, useUndo } from './Undo';
import { CultureNotes } from './Phrases';
import { TranslatedLine, TranslationSheet, openLanguageSettings } from './Translation';
import { MediaButton, PhotoButton, SoundFileButton, TurnPhoto, TurnVideo, TurnSound, VideoButton, type AssetRef, type StartRef } from './TurnMedia';
import { useOnce } from '../use-once';
import { needWords } from '../needs';

const C = parts.composer;

type Person = { userId: string; username: string | null; displayName: string | null; country: string | null; nameScript?: string | null; changedName?: boolean; previousUsername?: string | null };
export type Comment = {
  id: string; words: string; status: 'shown' | 'waiting' | 'removed'; at: string; person: Person | null; mine: boolean; edited?: boolean; editSeconds?: number; editsLeft?: number; parentId?: string | null; replyTo?: Person | null;
  /** Your own reaction to someone else's comment. */
  reaction?: string | null;
  /** On your own comment only: the total and kinds from 5, never who (L23). */
  reactions?: { total: number; kinds: Record<string, number> } | null;
  /** One photo, short video, sound file, GIF or YuhShi sticker (owner, 2026-12-11; no voice notes, 2026-12-18). */
  attachment?: Attachment;
  /** Written by the video's creator (the Creator chip). */
  creator?: boolean;
  /** Words that may hurt: covered for readers, or held until a person has looked (Kind Words). */
  kindWords?: WordsCover;
  /** The comment's language, when it differs from yours and can be shown in yours ("See in English"). */
  lang?: string;
  /** Its place under Top (NEW UPDATE, 2026-12-18): a place only, never a count. */
  rank?: number | null;
};
export type Attachment =
  | { kind: 'sticker'; id: string }
  | { kind: 'gif'; id: string; title: string; preview: { url: string; width: number; height: number }; full: { url: string; width: number; height: number } }
  | { kind: 'photo' | 'audio' | 'video'; id: string; status: 'checking' | 'shown' | 'refused'; mine: boolean; seconds?: number | null; aspect?: number | null; loudness?: unknown };
/** What waits in the bar to go with the next comment. */
export type Pending = { kind: 'photo' | 'audio' | 'video' | 'sticker' | 'gif'; id: string; seconds?: number; title?: string };

const A = video.comments.attachments;
/** Where a video's comment media is sent and read. */
export const mediaBase = (videoId: string) => `/v1/videos/${videoId}/comment-media`;
/** Every sticker in the register is drawn in @yuhshi/icons as sticker-{id}. */
export const stickerIcon = (id: string) => `sticker-${id}` as IconName;

// Reactions on comments use the video's 18 (registers/video.v1.json reactions), and stay private (owner, 2026-12-11; L23).
const REACTION_ICONS: Record<string, IconName> = Object.fromEntries(video.reactions.list.map((r) => [r.id, r.icon as IconName]));

/** The kinds the writer sees beside the total: the most given first, at most three icons. */
export function topKinds(totals: { kinds: Record<string, number> } | null | undefined, n = 3): string[] {
  return Object.entries(totals?.kinds ?? {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}

/** Top comments newest first (or the chosen order, the pinned one leading); each thread's replies in the order written. */
export function arrange(list: Comment[], o: { order?: CommentOrder; me?: string | null; creatorId?: string | null; pinnedId?: string | null; myHandle?: string | null } = {}): { top: Comment; replies: Comment[] }[] {
  const mine = o.myHandle?.toLowerCase() ?? null;
  return orderThreads(
    list.map((c) => ({ ...c, parentId: c.parentId ?? null, authorId: c.person?.userId ?? (c.mine ? o.me : null), replyToId: c.replyTo?.userId ?? null, mentionsMe: mine ? mentionsIn(c.words).includes(mine) : false })),
    o,
  ) as unknown as { top: Comment; replies: Comment[] }[];
}

/** The comments people can read: shown ones, top and replies (the creator's count only: no public numbers, owner 2026-12-11). */
export function shownCount(list: Comment[]): number {
  return list.filter((c) => c.status === 'shown').length;
}

const clockOf = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
/** How often an open comments sheet looks for new YuhComments; they wait behind the "N new" pill, never jumping in. */
const NEW_EVERY_MS = 15_000;
type Loaded = { comments: Comment[]; links?: Record<string, string>; pinnedId?: string | null; creatorId?: string | null; canPin?: boolean; translates?: boolean; order?: CommentOrder };

/** Everything one video's comments need: the list, the bar's words, replying, editing, Undo. */
export function useComments(videoId: string, owner: boolean) {
  const { w, session, snap, prefs, setPrefs } = useApp();
  const once = useOnce();
  const [list, setList] = useState<Comment[] | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [error, setError] = useState(false);
  // Unsent words are kept on this device per video (owner, 2026-12-17, improvement 8).
  const draft = prefs.commentDrafts?.[videoId] ?? '';
  const [words, setWordsState] = useState(draft);
  const [draftKept, setDraftKept] = useState(draft.length > 0);
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; words: string } | null>(null);
  const [hidden, setHidden] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const [openThreads, setOpenThreads] = useState<string[]>([]);
  const [replying, setReplying] = useState<{ id: string; top: string; person: Person | null } | null>(null);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => new Date());
  const [order, setOrderState] = useState<CommentOrder>(prefs.commentOrder ?? (video.comments.order.default as CommentOrder));
  const [meta, setMeta] = useState<{ pinnedId: string | null; creatorId: string | null; canPin: boolean; translates: boolean }>({ pinnedId: null, creatorId: null, canPin: false, translates: false });
  const [incoming, setIncoming] = useState<Loaded | null>(null);
  const [translated, setTranslated] = useState<Record<string, Translated | 'busy'>>({});
  // RATING: the languages this person never wants translated, and the comment whose translation is being rated.
  const [never, setNever] = useState<string[]>([]);
  const [rating, setRating] = useState<string | null>(null);
  useEffect(() => {
    void session.api.get<{ choices: Record<string, string> }>('/v1/me/translation-prefs').then((r) => {
      if (r.ok) setNever(Object.entries(r.data.choices).filter(([, v]) => v === 'never').map(([k]) => k));
    });
  }, [session]);
  const [kindAsk, setKindAsk] = useState<KindFlag | null>(null);
  // @handles that will reach someone from this box (asked of the server as they are typed), per person replied to.
  const [reach, setReach] = useState<Record<string, boolean>>({});
  const bar = useRef<ComposerHandle>(null);
  // Your reactions, kept here at once and sent through the outbox (they go when the phone is back online).
  const [given, setGiven] = useState<Record<string, string | null>>({});
  const [reacting, setReacting] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<Pending | null>(null);
  const undo = useUndo(edits.words.undoSendSeconds);
  const listRef = useRef<Comment[] | null>(null);
  listRef.current = list;
  const setWords = useCallback((x: string | ((y: string) => string)) => {
    setWordsState(x);
    setKindAsk(null);
  }, []);
  // The draft follows the words (a short pause, so typing never waits on storage).
  useEffect(() => {
    const t = setTimeout(() => {
      const kept = { ...(prefs.commentDrafts ?? {}) };
      if (words.trim()) kept[videoId] = words;
      else delete kept[videoId];
      if ((prefs.commentDrafts?.[videoId] ?? '') !== (kept[videoId] ?? '')) setPrefs({ commentDrafts: kept });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, videoId]);
  const apply = useCallback((d: Loaded) => {
    setList(d.comments);
    setLinks(d.links ?? {});
    setMeta({ pinnedId: d.pinnedId ?? null, creatorId: d.creatorId ?? null, canPin: !!d.canPin, translates: !!d.translates });
    setLoadedAt(Date.now());
    setNow(new Date());
    setIncoming(null);
  }, []);
  const url = `/v1/videos/${videoId}/comments?order=${order}&lang=${encodeURIComponent(w.lang)}`;
  const load = useCallback(async () => {
    const r = await session.api.get<Loaded>(url);
    if (r.ok) apply(r.data);
    else setError(true);
  }, [session, url, apply]);
  useEffect(() => {
    void load();
  }, [load, snap.outbox.waiting]);
  // New YuhComments from others wait behind a pill while you read (improvement 12): the list never jumps.
  useEffect(() => {
    const t = setInterval(() => {
      void session.api.get<Loaded>(url).then((r) => {
        if (!r.ok || !listRef.current) return;
        const have = new Set(listRef.current.map((c) => c.id));
        const fresh = r.data.comments.filter((c) => !have.has(c.id) && !c.mine);
        if (fresh.length) setIncoming(r.data);
      });
    }, NEW_EVERY_MS);
    return () => clearInterval(t);
  }, [session, url]);
  const incomingCount = incoming && list ? incoming.comments.filter((c) => !c.mine && !list.some((x) => x.id === c.id)).length : 0;
  const showIncoming = () => incoming && apply(incoming);
  const setOrder = (o: CommentOrder) => {
    setOrderState(o);
    setPrefs({ commentOrder: o });
  };
  // The edit countdown moves every second while any of your comments can still be edited; "7h" moves every minute.
  const live = (list ?? []).some((c) => c.mine && (c.editSeconds ?? 0) > 0);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), live ? 1000 : 60_000);
    return () => clearInterval(t);
  }, [live]);
  const scope = replying?.id ?? '';
  useEffect(() => {
    const ask = handlesIn(words).filter((h) => reach[`${scope}:${h}`] === undefined);
    if (!ask.length) return;
    const t = setTimeout(() => {
      void session.api.post<{ names: string[] }>(`/v1/videos/${videoId}/mentions`, { names: ask, ...(scope ? { replyTo: scope } : {}) }).then((r) => {
        if (!r.ok) return;
        const yes = new Set(r.data.names);
        setReach((m) => ({ ...m, ...Object.fromEntries(ask.map((h) => [`${scope}:${h}`, yes.has(h)])) }));
      });
    }, 300);
    return () => clearTimeout(t);
  }, [words, scope, reach, session, videoId]);
  const mentions = useCallback((h: string) => reach[`${scope}:${h}`] === true || (replying?.person?.username?.toLowerCase() === h), [reach, scope, replying]);
  const secondsLeft = (c: Comment) => Math.max(0, (c.editSeconds ?? 0) - Math.floor((now.getTime() - loadedAt) / 1000));
  const act = (id: string, action: 'approve' | 'remove') => once(`act ${id}`, async () => {
    const r = await session.api.post(`/v1/videos/${videoId}/comments/${id}`, { action });
    if (r.ok) void load();
    else setNote(w.t('video.needsConnection'));
  });
  const remove = (id: string) => {
    // Gone from view at once; removed for good after 5 seconds unless Undo.
    setHidden(id);
    undo.offer(w.t('undo.commentRemoved'), async () => {
      await act(id, 'remove');
      setHidden(null);
    });
  };
  const pin = (id: string | null) => once('pin', async () => {
    const r = await session.api.post<{ pinnedId: string | null }>(`/v1/videos/${videoId}/pin`, { commentId: id });
    if (r.ok) setMeta((m) => ({ ...m, pinnedId: r.data.pinnedId }));
    else setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
  });
  // "See in English" (B23): asked once per comment, then switched back and forth here.
  const setBoth = (id: string, both: boolean) => setTranslated((m) => { const t = m[id]; return t && t !== 'busy' ? { ...m, [id]: { ...t, both } } : m; });
  // "Offensive" hides the translation for this reader at once (RATING); the original words stay.
  const hideTranslation = (id: string) => setTranslated((m) => ({ ...m, [id]: { words: '', shown: false, both: false, hidden: true } }));
  // T on computers switches every translated comment between its translation and the original.
  const switchAll = () => setTranslated((m) => Object.fromEntries(Object.entries(m).map(([k, t]) => [k, t === 'busy' || t.hidden ? t : { ...t, shown: !t.shown }])));
  const translate = (c: Comment) => once(`translate ${c.id}`, async () => {
    const t = translated[c.id];
    if (t && t !== 'busy') return setTranslated((m) => ({ ...m, [c.id]: { ...t, shown: !t.shown } }));
    setTranslated((m) => ({ ...m, [c.id]: 'busy' }));
    const r = await session.api.post<{ words?: string; hidden?: boolean; improved?: boolean; keepsWords?: boolean }>(`/v1/videos/${videoId}/comments/${c.id}/translate`, { to: w.lang });
    // The writer keeps their words as written (RATING creator choices): nothing to show but the original.
    if (r.ok && r.data.keepsWords) {
      setTranslated((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== c.id)));
      return setNote(w.t('comments.keepsWords'));
    }
    if (r.ok) setTranslated((m) => ({ ...m, [c.id]: r.data.hidden || r.data.words === undefined ? { words: '', shown: false, both: false, hidden: true } : { words: r.data.words, shown: true, both: false, hidden: false, improved: !!r.data.improved } }));
    else {
      setTranslated((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== c.id)));
      setNote(w.t('comments.translateFailed'));
    }
  });
  const saveEdit = () => once('edit', async () => {
    if (!editing) return;
    const r = await session.api.post<{ edited: boolean }>(`/v1/videos/${videoId}/comments/${editing.id}`, { action: 'edit', words: editing.words, editedAt: new Date().toISOString() });
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    setEditing(null);
    setNote(w.t('edits.saved'));
    void load();
  });
  const reactionOf = (c: Comment) => (c.id in given ? given[c.id] : c.reaction) ?? null;
  const react = (c: Comment, k: string) => {
    // Choosing the same one again takes it back.
    const kind = k === reactionOf(c) ? null : k;
    setGiven((g) => ({ ...g, [c.id]: kind }));
    setReacting(null);
    void session.queue('comment.reacted', snap.me?.userId ?? '', { comment: c.id, kind }, 'essential');
  };
  const handleOf = (p: Person | null) => (p?.username ? `@${p.username} ` : '');
  const startReply = (c: Comment, top: string) => {
    setReplying({ id: c.id, top, person: c.person });
    setOpenThreads((o) => (o.includes(top) ? o : [...o, top]));
    // Replying to a person starts with their @name (owner, 2026-12-11), and the keyboard opens on the docked bar.
    const handle = handleOf(c.person);
    setWords((x) => (x.startsWith(handle) ? x : handle + x));
    setTimeout(() => bar.current?.focus(), 0);
  };
  const cancelReply = () => {
    const handle = handleOf(replying?.person ?? null);
    setWords((x) => (handle && x.startsWith(handle) ? x.slice(handle.length) : x));
    setReplying(null);
  };
  const send = (anyway = false) => {
    const text = words.trim();
    const att = attachment;
    // A photo, video, sound file or sticker can go with no words (owner, 2026-12-11).
    if (!text && !att) return setNote(w.t('video.writeFirst'));
    // Kind Words: names the rule once before words that may hurt; never blocks.
    const flag = !anyway && text ? hurtful(text) : null;
    if (flag) return setKindAsk(flag);
    setKindAsk(null);
    setWordsState('');
    setDraftKept(false);
    setAttachment(null);
    setNote(null);
    buzz(12);
    const parent = replying?.id ?? null;
    const parentWas = replying;
    setReplying(null);
    // Undo send: the comment waits 5 seconds on this phone before it goes.
    undo.offer(w.t('undo.sending'), async () => {
      const id = newId('comment');
      setSentId(id);
      const ok = await session.queue('video.commented', id, { video: videoId, words: text, ...(parent ? { parent } : {}), ...(att ? { attachment: { kind: att.kind, id: att.id } } : {}) }, 'essential');
      setNote(ok ? w.t('video.commentSent') : w.t('yuhshi.full'));
    }, () => {
      // Undo puts the words back in the box, ready to fix.
      setWordsState(text);
      setAttachment(att);
      if (parentWas) setReplying(parentWas);
    });
  };
  /** Sends a sticker or a GIF straight away (a tap in the picker), with any words already typed. */
  const sendSticker = (id: string, kind: 'sticker' | 'gif' = 'sticker', title?: string) => {
    setAttachment({ kind, id, ...(title ? { title } : {}) });
    setTimeout(() => sendRef.current(true), 0);
  };
  // Yours still on this phone (signs: Waiting, or Not sent); a public YuhComment never shows Received or Read.
  const pending = snap.outbox.items.filter((o) => o.type === 'video.commented' && (o.payload as { video?: string }).video === videoId && !(list ?? []).some((x) => x.id === o.subject));
  const sendRef = useRef(send);
  sendRef.current = send;
  const shown = useMemo(() => (list ?? []).filter((c) => c.id !== hidden), [list, hidden]);
  const lastMine = [...(list ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).reverse().find((c) => c.mine && secondsLeft(c) > 0 && (c.editsLeft ?? 0) > 0);
  return {
    videoId, owner, list, shown, links, error, words, setWords, note, editing, setEditing, openThreads, setOpenThreads, replying,
    now, undo, bar, mentions, secondsLeft, act, remove, saveEdit, startReply, cancelReply, send, sendSticker, lastMine, reactionOf, react, reacting, setReacting,
    attachment, setAttachment, order, setOrder, meta, pin, translate, translated, setBoth, hideTranslation, switchAll, never, setNever, rating, setRating, incomingCount, showIncoming, kindAsk, setKindAsk, draftKept, setDraftKept, pending, sentId,
  };
}
export type CommentsState = ReturnType<typeof useComments>;
type Translated = { words: string; shown: boolean; both: boolean; hidden: boolean; improved?: boolean };

/** What the comments need from the video they sit under: its length and a way to jump in it (time links). */
/** The video under the YuhComments: its length, a jump to a moment, and (to mention it) the moment playing now. */
export type CommentsVideo = { seconds: number; onSeek: (at: number) => void; now?: () => number } | null;

/** The list in the YouTube style: the pinned one first, threads joined by lines, each thread folded under "N replies". */
export function CommentList({ c, at = null }: { c: CommentsState; at?: CommentsVideo }) {
  const { w, session, snap } = useApp();
  const { colors } = useTheme();
  const myHandle = snap.me?.username ?? null;
  // The comments there when the list first showed: only replies that arrive after that get the join spark.
  const seen = useRef<Set<string> | null>(null);
  if (seen.current === null && c.list !== null) seen.current = new Set(c.list.map((x) => x.id));
  const { switchAll } = c;
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key.toLowerCase() !== 't' || e.ctrlKey || e.metaKey || e.altKey || (el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName)))) return;
      switchAll();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [switchAll]);
  const rated = c.rating ? c.list?.find((x) => x.id === c.rating) : undefined;
  const rt = rated ? c.translated[rated.id] : undefined;
  return (
    <View testID={`comments-${c.videoId}`}>
      {rated && rt && rt !== 'busy' ? (
        <TranslationSheet
          open
          onClose={() => c.setRating(null)}
          textKind="comments"
          textId={rated.id}
          original={rated.words}
          from={rated.lang ?? 'und'}
          to={w.lang}
          showingOriginal={!rt.shown}
          onToggle={() => void c.translate(rated)}
          both={rt.both}
          onBoth={(on) => c.setBoth(rated.id, on)}
          onNever={(on) => c.setNever((n) => (on ? [...n, rated.lang ?? ''] : n.filter((x) => x !== rated.lang)))}
          onSettings={() => {
            c.setRating(null);
            openLanguageSettings();
          }}
          onOffensive={() => c.hideTranslation(rated.id)}
        />
      ) : null}
      {c.incomingCount ? (
        <Pressable
          accessibilityRole="button"
          onPress={c.showIncoming}
          style={({ pressed }) => ({ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xxs, minHeight: control.heightSmall, paddingHorizontal: space.md, borderRadius: control.heightSmall / 2, backgroundColor: colors.brand.fill, transform: [{ scale: pressed ? parts.press.scale : 1 }], marginBottom: space.xs })}
          testID={`comments-new-${c.videoId}`}
        >
          <Icon name="collapse" size={16} color={colors.brand.onFill} />
          <Text variant="body.secondary" style={{ color: colors.brand.onFill, fontWeight: '700' }}>{w.tn('comments.new', c.incomingCount)}</Text>
        </Pressable>
      ) : null}
      {c.pending.map((o) => {
        const state = o.state === 'needs-attention' ? 'failed' : 'waiting';
        const said = String((o.payload as { words?: unknown }).words ?? '');
        return (
          <View key={o.opId} style={{ gap: space.xxs, paddingVertical: space.sm }} testID={`comment-pending-${o.subject}`}>
            {said ? <Text variant="body.primary" tone="secondary">{said}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
              <Bridge state={state} />
              <Text variant="meta.footnote" {...(state === 'failed' ? { color: colors.state.error.text } : { tone: 'secondary' as const })} style={{ flexShrink: 1 }} accessibilityLiveRegion="polite">{[signWords(w, state), o.message].filter(Boolean).join('. ')}</Text>
            </View>
            {state === 'failed' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button size="sm" variant="secondary" label={w.t('chat.tryAgain')} onPress={() => void session.retry(o.opId)} testID={`comment-retry-${o.subject}`} />
                <Button size="sm" variant="ghost" label={w.t('chat.takeBack')} onPress={() => {
                  c.setWords((x) => (x.trim() ? x : said));
                  void session.discard(o.opId);
                }} testID={`comment-back-${o.subject}`} />
              </View>
            ) : null}
          </View>
        );
      })}
      {c.list === null ? (
        c.error ? <Text variant="body.secondary" tone="secondary">{w.t('video.needsConnection')}</Text> : <Skeleton shape="list" />
      ) : c.shown.length === 0 ? (
        <Text variant="body.secondary" tone="secondary">{w.t('video.noComments')}</Text>
      ) : (
        arrange(c.shown, { order: c.order, me: snap.me?.userId ?? null, creatorId: c.meta.creatorId, pinnedId: c.meta.pinnedId, myHandle }).map(({ top, replies }) => {
          const open = c.openThreads.includes(top.id);
          const hue = threadHue(top.person?.userId);
          return (
            <View key={top.id} testID={`thread-${top.id}`}>
              <One c={c} item={top} top={top.id} isReply={false} at={at} lineBelow={replies.length ? hue : null} />
              {replies.length ? (
                <ThreadToggle
                  label={open ? w.t('replies.hide') : w.tn('replies.count', replies.length)}
                  accessibilityLabel={open ? w.t('replies.hide') : w.tn('replies.view', replies.length)}
                  open={open}
                  color={hue}
                  continues={open}
                  onPress={() => c.setOpenThreads((o) => (open ? o.filter((x) => x !== top.id) : [...o, top.id]))}
                  testID={`thread-toggle-${top.id}`}
                />
              ) : null}
              {/* Person to person (owner, 2026-12-17, option C): the line keeps the writer's colour, each elbow turns into the
                  replier's (their picture's), and a reply that arrives while you read lands with a spark in that colour. */}
              {open ? replies.map((r, i) => <One key={r.id} c={c} item={r} top={top.id} isReply at={at} elbow={threadHue(r.person?.userId)} spark={!!seen.current && !seen.current.has(r.id)} lineBelow={i < replies.length - 1 ? hue : null} />) : null}
            </View>
          );
        })
      )}
      <UndoBar state={c.undo} testID={`comment-undo-${c.videoId}`} />
    </View>
  );
}

/** One comment in YouTube's order: picture, "@username · 2d" (Creator chip), words, then YuhLike, YuhReply and "…". */
function One({ c, item, top, isReply, at, lineBelow = null, elbow = null, spark = false }: { c: CommentsState; item: Comment; top: string; isReply: boolean; at: CommentsVideo; lineBelow?: string | null; elbow?: string | null; spark?: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [exact, setExact] = useState(false);
  const [menu, setMenu] = useState(false);
  if (item.status === 'removed') {
    return (
      <ThreadItem reply={isReply} elbow={elbow} lineBelow={lineBelow} avatar={<RemovedAvatar reply={isReply} />} meta={<Text variant="body.secondary" tone="secondary" testID={`comment-${item.id}`}>{w.t('replies.removed')}</Text>} />
    );
  }
  const name = item.person?.displayName ?? item.person?.username ?? w.t('video.someone');
  // The @username, as YouTube shows it; the display name where someone has no username yet. Never the real name (L19).
  const shownName = item.person?.username ? handleText(item.person.username) : name;
  const left = item.mine ? c.secondsLeft(item) : 0;
  const canEdit = left > 0 && (item.editsLeft ?? 0) > 0;
  const ago = w.ago(item.at, c.now);
  const when = w.when(item.at);
  const mineKind = c.reactionOf(item);
  const creator = !!item.creator;
  const pinned = !isReply && c.meta.pinnedId === item.id;
  const t = c.translated[item.id];
  const showing = t && t !== 'busy' && t.shown ? t.words : item.words;
  const canReact = item.status === 'shown' && !item.mine && c.editing?.id !== item.id;
  const canPin = c.meta.canPin && !isReply && item.status === 'shown';
  const menuItems = [
    canEdit && c.editing?.id !== item.id ? { id: 'edit', label: w.t('edits.editFor', { time: clockOf(left) }), spoken: w.t('edits.editSpoken', { time: clockOf(left), n: item.editsLeft ?? 0 }), run: () => c.setEditing({ id: item.id, words: item.words }) } : null,
    canPin ? { id: 'pin', label: pinned ? w.t('comments.unpin') : w.t('comments.pin'), run: () => void c.pin(pinned ? null : item.id) } : null,
    c.owner || item.mine ? { id: 'remove', label: w.t('video.removeComment'), run: () => c.remove(item.id) } : null,
  ].filter((x): x is { id: string; label: string; spoken?: string; run: () => void } => !!x);
  return (
    <ThreadItem
      reply={isReply}
      elbow={elbow}
      spark={spark}
      lineBelow={lineBelow}
      onSwipeReply={canReact ? () => {
        buzz(8);
        c.startReply(item, top);
      } : undefined}
      testID={`comment-${item.id}`}
      avatar={<PersonDoor person={item.person}><Avatar name={name} size={isReply ? parts.thread.replyAvatar : parts.thread.avatar} hue={threadHue(item.person?.userId)} /></PersonDoor>}
      meta={
        <View style={{ gap: space.xxs }}>
          {pinned ? <Text variant="meta.footnote" tone="secondary" testID={`comment-pinned-${item.id}`}>{w.t('comments.pinnedBy', { name: c.meta.creatorId && item.person?.username ? handleText(item.person.username) : w.t('comments.creator') })}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs, rowGap: space.xxs }}>
            <PersonDoor person={item.person} inside style={{ flexShrink: 1 }}><Text variant="meta.footnote" tone="secondary" style={{ flexShrink: 1, fontWeight: '500' }} accessibilityLabel={name}>{isolate(shownName)}</Text></PersonDoor>
            {creator ? <CreatorChip label={w.t('comments.creator')} /> : null}
            {/* How long ago on this device's own clock and time zone; tap for the exact date and time. */}
            <Pressable accessibilityRole="button" accessibilityLabel={w.t('comments.timeSpoken', { time: ago.spoken, exact: when })} onPress={() => setExact((x) => !x)} hitSlop={space.sm} testID={`comment-time-${item.id}`}>
              <Text variant="meta.footnote" tone="secondary">{`· ${exact ? when : ago.short}`}</Text>
            </Pressable>
            {item.mine && item.id === c.sentId ? <Bridge state="sent" label={signWords(w, 'sent')} /> : null}
          </View>
        </View>
      }
      actions={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: parts.thread.actionGap - space.md, marginStart: -space.sm }}>
          {c.owner && item.status === 'waiting' ? <Button size="sm" label={w.t('video.approve')} onPress={() => void c.act(item.id, 'approve')} testID={`approve-${item.id}`} /> : null}
          {canReact ? (
            // YuhLike opens the private reactions (L23); once chosen it shows yours, never a count.
            <IconButton
              icon={mineKind ? (REACTION_ICONS[mineKind] ?? 'rail-react') : 'rail-react'}
              accessibilityLabel={mineKind ? w.t('comments.reacted', { name, kind: w.t(`video.reaction.${mineKind}` as WordKey) }) : w.t('comments.reactTo', { name })}
              selected={!!mineKind || c.reacting === item.id}
              color={mineKind ? colors.brand.text : colors.text.secondary}
              onPress={() => c.setReacting(c.reacting === item.id ? null : item.id)}
              testID={`react-${item.id}`}
            />
          ) : null}
          {canReact ? <IconButton icon="reply" accessibilityLabel={w.t('replies.replyTo', { name })} color={colors.text.secondary} onPress={() => c.startReply(item, top)} testID={`reply-${item.id}`} /> : null}
          <View style={{ flex: 1 }} />
          {menuItems.length ? <IconButton icon="more" accessibilityLabel={w.t('comments.moreFor', { name })} selected={menu} color={colors.text.secondary} onPress={() => setMenu((m) => !m)} testID={`comment-more-${item.id}`} /> : null}
        </View>
      }
      below={
        <>
          {menu && menuItems.length ? (
            <View accessibilityRole="menu" style={{ marginStart: isReply ? parts.thread.replyIndent : parts.thread.avatar + parts.thread.gap, flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingBottom: space.xs }} testID={`comment-menu-${item.id}`}>
              {menuItems.map((m) => (
                <Button key={m.id} size="sm" variant="secondary" label={m.label} {...(m.spoken ? { accessibilityLabel: m.spoken } : {})} onPress={() => {
                  setMenu(false);
                  m.run();
                }} testID={`${m.id === 'edit' ? 'comment-edit' : m.id === 'pin' ? 'comment-pin' : 'remove'}-${item.id}`} />
              ))}
            </View>
          ) : null}
          {c.reacting === item.id && canReact ? <View style={{ marginStart: isReply ? parts.thread.replyIndent : 0 }}><ReactPanel name={name} chosen={mineKind} onPick={(k) => c.react(item, k)} testID={`react-panel-${item.id}`} /></View> : null}
        </>
      }
    >
      {item.person?.previousUsername || item.person?.changedName ? (
        <Text variant="meta.footnote" tone="secondary" testID={item.person?.changedName ? 'changed-name' : undefined}>
          {[item.person?.previousUsername ? w.t('edits.wasUsername', { name: handleText(item.person.previousUsername) }) : null, item.person?.changedName ? w.t('edits.changedName') : null].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      {isReply && item.replyTo?.username ? (
        <Text variant="meta.footnote" tone="secondary" testID={`replying-to-${item.id}`}>{w.t('replies.replyingTo', { name: handleText(item.replyTo.username) })}</Text>
      ) : null}
      {c.editing?.id === item.id ? (
        <View style={{ gap: space.sm }}>
          <TextField label={w.t('edits.editComment')} hint={w.t('edits.timeLeft', { time: clockOf(left) })} value={c.editing.words} onChangeText={(x) => c.setEditing({ id: item.id, words: x })} multiline numberOfLines={2} testID={`comment-edit-words-${item.id}`} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" label={w.t('edits.save')} needs={[needWords(w, c.editing.words, { label: w.t('edits.editComment'), field: `comment-edit-words-${item.id}` })]} onPress={() => void c.saveEdit()} testID={`comment-edit-save-${item.id}`} />
            <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => c.setEditing(null)} />
          </View>
        </View>
      ) : (
        <PublicWords cover={item.kindWords} words={item.words} mine={item.mine} testID={`comment-covered-${item.id}`}>
      {!item.words && item.attachment ? null : (
        // Four lines, then Read more; @mentions open people; times jump the video.
        <ReadMore
          moreLabel={w.t('comments.readMore')}
          lessLabel={w.t('comments.showLess')}
          testID={`comment-read-more-${item.id}`}
          render={(lines, measuring) => (
            <MentionText
              plain={measuring}
              card={false}
              text={showing}
              links={c.links}
              lines={lines}
              times={at ? { seconds: at.seconds, onSeek: at.onSeek, spoken: (time) => w.t('comments.timeLink', { time }) } : null}
              after={item.edited ? <Text variant="meta.footnote" tone="secondary" accessibilityLabel={w.t('edits.editedSpoken')}>{` · ${w.t('edits.edited')}`}</Text> : null}
              testID={lines === undefined ? undefined : `comment-words-text-${item.id}`}
            />
          )}
        />
      )}
      {/* A pasted link's card under the words, outside Read more so it never folds (owner, 2026-12-18). */}
      {item.words && c.editing?.id !== item.id ? <LinkPreviewFor words={item.words} testID={`comment-link-${item.id}`} /> : null}
      {item.lang && item.words && c.editing?.id !== item.id && t && t !== 'busy' && !t.hidden ? (
        <>
          {t.both && t.shown ? <Text variant="body.secondary" tone="secondary" testID={`comment-original-${item.id}`}>{item.words}</Text> : null}
          {/* RATING: the one shared line, "Translated from {language} · See original · Rate" (rule 39). */}
          <TranslatedLine from={item.lang} showingOriginal={!t.shown} improved={t.improved} onToggle={() => void c.translate(item)} onRate={() => c.setRating(item.id)} testID={`comment-translated-${item.id}`} />
          {t.shown ? <CultureNotes words={item.words} testID={`comment-culture-${item.id}`} /> : null}
        </>
      ) : item.lang && item.words && c.editing?.id !== item.id && t && t !== 'busy' && t.hidden ? (
        <Text variant="meta.footnote" tone="secondary" testID={`comment-translation-hidden-${item.id}`}>{w.t('translation.hidden')}</Text>
      ) : item.lang && item.words && c.editing?.id !== item.id && !c.never.includes(item.lang) ? (
        <Pressable accessibilityRole="button" onPress={() => void c.translate(item)} hitSlop={space.xs} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space.xxs }} testID={`comment-translate-${item.id}`}>
          <Icon name="translate" size={16} color={colors.brand.text} />
          <Text variant="meta.footnote" style={{ color: colors.brand.text, fontWeight: '600' }}>
            {t === 'busy' ? w.t('comments.seeIn', { language: languageLabel(w.lang, w.lang) }) + '…' : w.t('comments.seeIn', { language: languageLabel(w.lang, w.lang) })}
          </Text>
        </Pressable>
      ) : null}
      {item.attachment ? <AttachmentView videoId={c.videoId} a={item.attachment} /> : null}
        </PublicWords>
      )}
      {item.status === 'waiting' ? <Text variant="meta.footnote" tone="secondary">{c.owner ? w.t('video.waitingYou') : w.t('video.waitingCreator')}</Text> : null}
      {item.mine && item.reactions ? <Totals totals={item.reactions} testID={`comment-reactions-${item.id}`} /> : null}
    </ThreadItem>
  );
}

/**
 * The React drop-down under a comment (owner, 2026-12-11; L23): the five quick picks in a row, More reactions for the
 * rest in their groups, and a line saying only the writer sees reactions. No dislike, no public number.
 */
function ReactPanel({ name, chosen, onPick, testID }: { name: string; chosen: string | null; onPick: (kind: string) => void; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [more, setMore] = useState(false);
  const tile = (k: string) => (
    <View key={k} style={{ alignItems: 'center', width: w.t(`video.reaction.${k}` as WordKey).split(/\s/).some((p) => [...p].length > 10) ? C.reactionTile * 1.5 : C.reactionTile }}>
      <IconButton icon={REACTION_ICONS[k] ?? 'rail-react'} accessibilityLabel={w.t(`video.reaction.${k}` as WordKey)} selected={chosen === k} onPress={() => onPick(k)} testID={`${testID}-${k}`} />
      <Text variant="meta.footnote" tone={chosen === k ? 'primary' : 'secondary'} numberOfLines={3} style={{ textAlign: 'center' }}>{w.t(`video.reaction.${k}` as WordKey)}</Text>
    </View>
  );
  return (
    <View
      accessibilityRole="menu"
      style={{ gap: space.sm, padding: space.sm, borderRadius: C.radius, borderWidth: 1, borderColor: colors.border.subtle, backgroundColor: colors.background.secondary }}
      testID={testID}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>{video.reactions.quickPicks.map(tile)}</View>
      {more
        ? video.reactions.groups.map((g) => (
            <View key={g} style={{ gap: space.xxs }}>
              <Text variant="meta.footnote" tone="secondary">{w.t(`video.reactionGroup.${g}` as WordKey)}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>{video.reactions.list.filter((r) => r.group === g && !r.quick).map((r) => tile(r.id))}</View>
            </View>
          ))
        : null}
      <Button size="sm" variant="ghost" label={w.t(more ? 'video.fewerReactions' : 'video.moreReactions')} selected={more} onPress={() => setMore((m) => !m)} testID={`${testID}-more`} />
      <Text variant="meta.footnote" tone="secondary">{w.t('comments.reactPrivate', { name: isolate(name) })}</Text>
    </View>
  );
}

/** What the writer of a comment sees, from 5: a total and the kinds given most, never who (L23). */
function Totals({ totals, testID }: { totals: { total: number; kinds: Record<string, number> }; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xxs }} testID={testID}>
      {topKinds(totals).map((k) => <Icon key={k} name={REACTION_ICONS[k] ?? 'rail-react'} size={C.reactionIcon} color={colors.text.secondary} />)}
      <Text variant="meta.footnote" tone="secondary">{w.tn('video.reactionsTotal', totals.total)}</Text>
    </View>
  );
}


/** The flag emoji of a country ("GH" → 🇬🇭). */
function flagEmoji(country: string | null | undefined): string | null {
  if (!country || !/^[A-Za-z]{2}$/.test(country)) return null;
  return [...country.toUpperCase()].map((ch) => String.fromCodePoint(0x1f1a5 + ch.charCodeAt(0))).join('');
}
/** The quick emoji every bar starts from (owner, 2026-12-17, YouTube's row): recent first, then these. */
export const QUICK_EMOJI = ['❤️', '😂', '🎉', '😢', '😮', '🙏'];
/** The YuhShi sticker at the end of the quick row: the passport stamp. */
export const QUICK_STICKER = 'passport-stamp';

/** The quick row (improvement 1): your recent emoji first, the classics, the video's country flag, a YuhShi sticker. */
export function quickRow(recent: readonly string[], country: string | null, size = 6): string[] {
  const flag = flagEmoji(country);
  const base = [...recent, ...QUICK_EMOJI].filter((e, i, a) => a.indexOf(e) === i && e !== flag).slice(0, size);
  return flag ? [...base, flag] : base;
}

/** The docked bar: your picture, "Comment as @username", the quick row while typing, the tools and Send. */
export function CommentBar({ c, country = null, onPanel, onTyping, at = null }: { c: CommentsState; country?: string | null; onPanel?: (open: boolean) => void; onTyping?: (typing: boolean) => void; at?: CommentsVideo }) {
  const { w, snap, prefs } = useApp();
  const { colors } = useTheme();
  const me = snap.me?.username ? handleText(snap.me.username) : (snap.me?.displayName ?? null);
  const replyName = c.replying ? (c.replying.person?.username ? handleText(c.replying.person.username) : (c.replying.person?.displayName ?? w.t('video.someone'))) : null;
  // Facebook's two tools (owner, 2026-12-18): the camera opens the phone's own gallery; ＋ opens everything else in one
  // panel (attachments, emoji, GIFs, stickers), in the keyboard's place; on touch screens ＋ turns into a keyboard.
  const [panel, setPanel] = useState<'picker' | null>(null);
  useEffect(() => {
    onPanel?.(panel !== null);
  }, [panel, onPanel]);
  // Read inside the sheet, where the keyboard's room is known (the sheet's KeyboardRoom).
  const typingHere = useKeyboardOpen();
  useEffect(() => {
    onTyping?.(typingHere);
  }, [typingHere, onTyping]);
  const touch = !useInputKind().buttons;
  // The camera icon picks a photo or a video (owner, 2026-12-18); ＋ keeps the sound file, emoji, GIFs and stickers.
  const mediaStart: StartRef = useRef(null);
  const cameraStart: StartRef = useRef(null);
  const photoTake: AssetRef = useRef(null);
  const videoTake: AssetRef = useRef(null);
  const photoStart: StartRef = useRef(null);
  const soundStart: StartRef = useRef(null);
  const off = useOff('comments');
  const offline = snap.connection === 'offline';
  const base = mediaBase(c.videoId);
  const id = c.videoId;
  const begin = (r: StartRef) => {
    setPanel(null);
    setTimeout(() => r.current?.(), 0);
  };
  const closePanel = useCallback(() => setPanel(null), []);
  const typeAgain = () => {
    setPanel(null);
    c.bar.current?.focus();
  };
  const toggle = (open: boolean) => (open ? (touch ? typeAgain() : setPanel(null)) : setPanel('picker'));
  const pickerOpen = panel === 'picker';
  const chip = c.attachment ? pendingLabel(w, c.attachment) : null;
  // @ suggestions (improvement 14): people in this thread whose @username starts with what follows the @.
  const typedAt = /(?:^|\s)@([a-z0-9._]*)$/i.exec(c.words)?.[1] ?? null;
  const people = useMemo(() => {
    const seen = new Map<string, Person>();
    for (const x of c.list ?? []) if (x.person?.username && !x.mine) seen.set(x.person.username, x.person);
    return [...seen.values()];
  }, [c.list]);
  const suggestions = typedAt === null ? [] : findMatches(people, typedAt, { name: (p) => p.username ?? '', also: (p) => [p.displayName] }).filter((p) => p.username!.toLowerCase() !== typedAt.toLowerCase()).slice(0, 3);
  const insert = (p: Person) => c.setWords((x) => x.replace(/@([a-z0-9._]*)$/i, `@${p.username} `));
  const quick = quickRow(prefs.emojiRecent ?? [], country);
  // The moment playing now, kept fresh once a second while the bar is open (only when there is a video under it).
  const [moment, setMoment] = useState<number | null>(at?.now ? Math.floor(at.now()) : null);
  useEffect(() => {
    if (!at?.now) return;
    const t = setInterval(() => setMoment(Math.floor(at.now!())), 1000);
    return () => clearInterval(t);
  }, [at]);
  const above = (
    <>
      {c.draftKept && c.words ? (
        <Text variant="meta.footnote" style={{ color: colors.pulse.text, fontWeight: '700' }} accessibilityLiveRegion="polite" testID={`comment-draft-${id}`}>{w.t('comments.draftKept')}</Text>
      ) : null}
      {suggestions.length ? (
        <View accessibilityRole="menu" style={{ borderRadius: parts.card.radius, backgroundColor: colors.background.secondary, overflow: 'hidden' }} testID={`comment-suggest-${id}`}>
          {suggestions.map((p) => (
            <Pressable key={p.userId} accessibilityRole="menuitem" onPress={() => insert(p)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: control.heightSmall + space.xs, paddingHorizontal: space.md }} testID={`comment-suggest-${p.username}`}>
              <Avatar name={p.displayName ?? p.username ?? ''} size={24 as never} hue={threadHue(p.userId)} />
              <Text variant="body.secondary" style={{ flexShrink: 1 }}>{isolate(handleText(p.username!))}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {c.kindAsk ? <KindAsk flag={c.kindAsk} words={c.words.trim()} place="public" onChange={() => {
        c.setKindAsk(null);
        c.bar.current?.focus();
      }} onAnyway={() => c.send(true)} testID={`comment-kind-${id}`} /> : null}
    </>
  );
  // Writing here is off after a violation: said in its place, and the thread stays readable (registers/violations.v1.json).
  if (off) return <OffBar feature="comments" testID={`comment-off-${id}`} />;
  return (
    <Composer
      draftLabel={w.t('composer.draft')}
      foldedLabel={w.t('composer.folded')}
      ref={c.bar}
      label={me ? w.t(c.replying ? 'comments.replyAs' : 'comments.commentAs', { name: me }) : c.replying ? w.t('replies.yourReply') : w.t('video.writeComment')}
      hint={w.t('video.commentHint')}
      value={c.words}
      onChangeText={c.setWords}
      link={linkWhileWriting(c.words, `comment-link-writing-${c.videoId}`)}
      onSend={() => {
        setPanel(null);
        c.send();
      }}
      sendLabel={w.t('video.send')}
      canSend={!!(c.words.trim() || c.attachment)}
      replying={c.replying && replyName ? { lead: w.t('comments.replyingLead'), name: replyName, cancelLabel: w.t('common.cancel'), onCancel: c.cancelReply } : null}
      mentions={c.mentions}
      maxLength={video.posting.commentMaxChars}
      note={c.note}
      collapsible
      active={!!c.attachment}
      avatar={<Avatar name={snap.me?.displayName ?? snap.me?.username ?? ''} size={C.me as never} hue={threadHue(snap.me?.userId)} />}
      above={above}
      // While @ suggestions show, they take the quick row's place, so Send stays above the keyboard.
      quick={suggestions.length || c.kindAsk ? undefined : (
        <>
          {/* The moment playing now (NEW UPDATE, owner 2026-12-18: "mention a particular time of the video in the
              comment"): one tap adds it, and it becomes a link that jumps there. */}
          {moment !== null ? (
            <Pressable accessibilityRole="button" accessibilityLabel={w.t('comments.addMoment', { time: timeOf(moment) })} onPress={() => c.setWords((x) => `${x}${x && !x.endsWith(' ') ? ' ' : ''}${timeOf(moment)} `)} style={({ pressed }) => ({ height: C.quick, paddingHorizontal: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.xxs, borderRadius: C.quick / 2, backgroundColor: colors.background.secondary, opacity: pressed ? 0.7 : 1 })} testID="comment-quick-moment">
              <Icon name="timer" size={iconSize.sm} color={colors.brand.text} />
              <Text variant="label.control" color={colors.brand.text} style={{ fontWeight: '700' }}>{timeOf(moment)}</Text>
            </Pressable>
          ) : null}
          {quick.map((e) => (
            <Pressable key={e} accessibilityRole="button" accessibilityLabel={w.t('comments.addEmoji', { emoji: e })} onPress={() => c.setWords((x) => x + e)} style={({ pressed }) => ({ width: C.quick, height: C.quick, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 1.2 : 1 }] })} testID={`comment-quick-${e}`}>
              <Text variant="body.primary" style={{ fontSize: C.quickGlyph, lineHeight: Math.round(C.quickGlyph * 1.3) }}>{e}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel={w.t('picker.sendSticker', { name: w.t(`comments.stickerName.${QUICK_STICKER}` as WordKey) })} onPress={() => c.sendSticker(QUICK_STICKER)} style={{ width: C.quick, height: C.quick, alignItems: 'center', justifyContent: 'center' }} testID="comment-quick-sticker">
            <StickerArt id={QUICK_STICKER} size={C.quickGlyph} color={colors.brand.text} still />
          </Pressable>
        </>
      )}
      tools={
        <>
          <IconButton icon="camera" accessibilityLabel={w.t('comments.gallery')} onLongPress={() => begin(cameraStart)} longPressLabel={w.t('comments.takePhotoOrVideo')} disabled={offline} onPress={() => begin(mediaStart)} testID={`comment-camera-${id}`} />
          <IconButton
            icon={pickerOpen && touch ? 'keyboard' : 'add'}
            accessibilityLabel={pickerOpen && touch ? w.t('composer.backToTyping') : w.t('comments.attach')}
            selected={pickerOpen && !touch}
            onPress={() => toggle(pickerOpen)}
            testID={`comment-attach-${id}`}
          />
        </>
      }
      attached={
        <>
          {/* The media tools have no buttons of their own here: they send while the bar shows their progress and problems. */}
          <MediaButton start={mediaStart} camera={cameraStart} photo={photoTake} video={videoTake} />
          <PhotoButton exchangeId={id} base={base} quiet start={photoStart} take={photoTake} onAdded={(mid) => c.setAttachment({ kind: 'photo', id: mid })} />
          <SoundFileButton exchangeId={id} base={base} quiet start={soundStart} onAdded={(mid, seconds) => c.setAttachment({ kind: 'audio', id: mid, seconds })} />
          <VideoButton exchangeId={id} base={base} quiet take={videoTake} onAdded={(v) => c.setAttachment({ kind: 'video', id: v.id, seconds: v.seconds })} />
          {chip ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" variant="secondary" icon="close" label={chip} accessibilityLabel={w.t('turn.chip.remove', { item: chip })} onPress={() => c.setAttachment(null)} testID={`comment-attached-${id}`} />
            </View>
          ) : null}
        </>
      }
      panel={
        panel === 'picker' ? (
          <Picker
            onEmoji={(e) => c.setWords((x) => x + e)}
            onSticker={(k) => {
              setPanel(null);
              c.sendSticker(k);
            }}
            onGif={(g) => {
              setPanel(null);
              c.sendSticker(g.key, 'gif', g.title);
            }}
            onAddYours={offline ? undefined : () => begin(photoStart)}
            attach={[
              { id: 'sound', label: w.t('comments.sound'), icon: 'audio-postcard', disabled: offline, onPress: () => begin(soundStart) },
            ]}
            testID={`comment-picker-${id}`}
          />
        ) : null
      }
      onPanelClose={closePanel}
      panelCloseLabel={w.t('composer.backToTyping')}
      panelTestID={`comment-panel-${id}`}
      // On a keyboard, ↑ in an empty box edits your last comment (improvement 3).
      onKeyPress={(e) => {
        if (!c.words && e.nativeEvent.key === 'ArrowUp' && c.lastMine) c.setEditing({ id: c.lastMine.id, words: c.lastMine.words });
      }}
      testID={`comment-words-${c.videoId}`}
      sendTestID={`comment-send-${c.videoId}`}
      replyingTestID={`replying-${c.videoId}`}
      cancelTestID={`replying-cancel-${c.videoId}`}
    />
  );
}

/** The words on the chip of what waits to go with the comment. */
export function pendingLabel(w: ReturnType<typeof useApp>['w'], a: Pending): string {
  if (a.kind === 'sticker') return w.t('comments.stickerChip', { name: w.t(`comments.stickerName.${a.id}` as WordKey) });
  if (a.kind === 'gif') return a.title || w.t('picker.gifs');
  const time = a.seconds ? ` · ${Math.floor(a.seconds / 60)}:${String(a.seconds % 60).padStart(2, '0')}` : '';
  return `${w.t(a.kind === 'photo' ? 'comments.photo' : a.kind === 'video' ? 'comments.video' : 'comments.sound')}${time}`;
}


/** A comment's or chat message's photo, video, sound file, GIF or sticker; others see media only once YuhShi has shown it. */
export function AttachmentView({ videoId, a, base: from }: { videoId: string; a: Attachment; base?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const base = from ?? mediaBase(videoId);
  if (a.kind === 'sticker') {
    return (
      <View style={{ alignSelf: 'flex-start', width: C.sticker, height: C.sticker, borderRadius: parts.picker.tileRadius, alignItems: 'center', justifyContent: 'center', backgroundColor: stickerTint(groupOfSticker(a.id)) }} testID={`comment-sticker-${a.id}`}>
        <StickerArt id={a.id} size={Math.round(C.sticker * 0.66)} color={colors.brand.text} label={w.t(`comments.stickerName.${a.id}` as WordKey)} />
      </View>
    );
  }
  if (a.kind === 'gif') {
    // A GIF from a free partner, shown at its own shape and never wider than comment media.
    const ratio = a.full.width && a.full.height ? a.full.height / a.full.width : 0.75;
    return (
      <View style={{ width: '100%', maxWidth: C.mediaMax, aspectRatio: 1 / ratio, borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: colors.background.secondary }} testID={`comment-gif-${a.id}`}>
        <Image source={{ uri: a.full.url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityLabel={a.title || w.t('picker.gifs')} />
      </View>
    );
  }
  const checkingOwn = w.t('comments.mediaChecking');
  return (
    <View style={{ width: '100%', maxWidth: C.mediaMax }} testID={`comment-media-${a.id}`}>
      {a.kind === 'photo' ? <TurnPhoto exchangeId={videoId} base={base} photo={{ id: a.id, status: a.status }} own={a.mine} checkingOwn={checkingOwn} /> : null}
      {a.kind === 'video' ? (
        <TurnVideo exchangeId={videoId} base={base} video={{ id: a.id, status: a.status, seconds: a.seconds ?? null, aspect: a.aspect ?? null, signed: false, loudness: (a.loudness ?? null) as never }} own={a.mine} checkingOwn={checkingOwn} />
      ) : null}
      {a.kind === 'audio' ? (
        a.status === 'shown' ? <TurnSound exchangeId={videoId} base={base} id={a.id} seconds={a.seconds ?? null} loudness={(a.loudness ?? null) as never} /> : <Text variant="body.secondary" tone="secondary">{a.status === 'refused' ? w.t('comments.mediaRefused') : a.mine ? checkingOwn : w.t('comments.mediaCheckingThem')}</Text>
      ) : null}
    </View>
  );
}


/** Comments in a page (your own videos): the list with the bar under it. */
export function Comments({ videoId, owner }: { videoId: string; owner: boolean }) {
  const c = useComments(videoId, owner);
  return (
    <View style={{ gap: space.md }}>
      <CommentList c={c} />
      <CommentBar c={c} />
    </View>
  );
}

/** The order button's menu (improvement 13): The creator's first and Replies to you; Top and Newest are the chips. */
function OrderMenu({ c, onDone }: { c: CommentsState; onDone: () => void }) {
  const { w } = useApp();
  return (
    <View accessibilityRole="menu" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID={`comments-order-menu-${c.videoId}`}>
      {(video.comments.order.choices as readonly CommentOrder[]).filter((o) => o !== 'top' && o !== 'newest').map((o) => (
        <Button key={o} size="sm" variant={c.order === o ? 'primary' : 'secondary'} selected={c.order === o} label={w.t(`comments.order.${o}` as WordKey)} onPress={() => {
          c.setOrder(o);
          onDone();
        }} testID={`comments-order-${o}`} />
      ))}
    </View>
  );
}

/**
 * YuhComments in a sheet, the YouTube way (owner, 2026-12-17): on upright phones the video moves up and keeps playing
 * above the sheet (`topLine`, set by the player), the list dims while you write, and the bar is docked at the bottom.
 * Everyone sees the title and the YuhComment word beside it, never a number (owner, 2026-12-11); the creator alone sees
 * the count, with how many people wrote (from 5, never who).
 */
export function CommentsSheet({ videoId, owner, mine = false, level = null, people = null, onClose, overlay, topLine, above, at = null, country = null, onWriting, searches = [], testID }: { searches?: readonly SearchChip[]; videoId: string; owner: boolean; mine?: boolean; level?: string | null; people?: number | null; onClose: () => void; overlay?: { side: boolean; sideWidth: number }; topLine?: number; above?: ReactNode; at?: CommentsVideo; country?: string | null; onWriting?: (state: 'reading' | 'typing' | 'panel') => void; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const c = useComments(videoId, owner);
  const [ordering, setOrdering] = useState(false);
  const n = mine && c.list ? shownCount(c.list) : 0;
  const [typing, setTyping] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  // Rule 24: the docked comment bar takes the bottom bar's place, keyboard up or down.
  useWritingBar();
  useEffect(() => {
    onWriting?.(panelOpen ? 'panel' : typing ? 'typing' : 'reading');
  }, [typing, panelOpen, onWriting]);
  return (
    <AppSheet
      open
      title={n ? w.tn('comments.count', n) : w.t('video.commentsTitle')}
      titleAside={
        <>
          {level ? <EngagementWord word={w.t(`engagement.YuhComment.${level}` as never)} level={wordStrength('YuhComment', level)} tint={engagementTint(colors, 'human')} testID="comments-level" /> : null}
          {n && people ? <Text variant="meta.footnote" tone="secondary" testID="comments-people">{w.tn('details.commentPeople', people)}</Text> : null}
          <View style={{ flexGrow: 1 }} />
          <IconButton icon="filter" accessibilityLabel={`${w.t('comments.order')}: ${w.t(`comments.order.${c.order}` as WordKey)}`} selected={ordering} onPress={() => setOrdering((o) => !o)} testID={`comments-order-${videoId}`} />
        </>
      }
      onClose={onClose}
      {...(overlay ? { layer: 'overlay' as const, side: overlay.side, sideWidth: overlay.sideWidth } : {})}
      {...(topLine !== undefined && !overlay?.side ? { topLine, above } : {})}
      footer={<CommentBar c={c} country={country} onPanel={setPanelOpen} onTyping={setTyping} at={at} />}
      testID={testID}
    >
      {/* The creator's own videos, one tap away (Facebook's row at the top of the comments); out of the way while you write. */}
      {searches.length > 0 && !typing && !panelOpen ? <SearchChips chips={searches} label={w.t('video.creatorSearches')} testID="comments-searches" /> : null}
      {/* Top and Newest, YouTube's two chips (NEW UPDATE, owner 2026-12-18); the order button keeps the other orders. */}
      {typing || panelOpen ? null : (
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID="comments-top-newest">
          {(['top', 'newest'] as const).map((o) => (
            <Button key={o} size="sm" variant={c.order === o ? 'primary' : 'secondary'} selected={c.order === o} label={w.t(`comments.order.${o}` as WordKey)} onPress={() => c.setOrder(o)} testID={`comments-chip-${o}`} />
          ))}
        </View>
      )}
      {ordering ? <OrderMenu c={c} onDone={() => setOrdering(false)} /> : null}
      {/* While you write, the list steps back (YouTube's dim), so the bar and keyboard lead. */}
      <View style={{ opacity: typing || panelOpen ? parts.thread.dimWhileTyping : 1 }}>
        <CommentList c={c} at={at} />
      </View>
    </AppSheet>
  );
}
