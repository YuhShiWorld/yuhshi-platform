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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { video } from '@yuhshi/registers/video';
import { edits } from '@yuhshi/registers/edits';
import { control, parts, space } from '@yuhshi/tokens';
import { Avatar, Button, Composer, handleText, handlesIn, Icon, IconButton, Skeleton, Text, TextField, useTheme, type ComposerHandle, type IconName } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { MentionText } from './Mentions';
import { useWritingBar } from '../typing';
import { UndoBar, useUndo } from './Undo';

const C = parts.composer;

type Person = { userId: string; username: string | null; displayName: string | null; country: string | null; nameScript?: string | null; changedName?: boolean; previousUsername?: string | null };
export type Comment = {
  id: string; words: string; status: 'shown' | 'waiting' | 'removed'; at: string; person: Person | null; mine: boolean; edited?: boolean; editSeconds?: number; editsLeft?: number; parentId?: string | null; replyTo?: Person | null;
  /** Your own reaction to someone else's comment. */
  reaction?: string | null;
  /** On your own comment only: the total and kinds from 5, never who (L23). */
  reactions?: { total: number; kinds: Record<string, number> } | null;
};

// Reactions on comments use the video's 18 (registers/video.v1.json reactions), and stay private (owner, 2026-12-11; L23).
const REACTION_ICONS: Record<string, IconName> = Object.fromEntries(video.reactions.list.map((r) => [r.id, r.icon as IconName]));

/** The kinds the writer sees beside the total: the most given first, at most three icons. */
export function topKinds(totals: { kinds: Record<string, number> } | null | undefined, n = 3): string[] {
  return Object.entries(totals?.kinds ?? {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}

/** Top comments newest first; each thread's replies in the order they were written (owner, 2026-12-11). */
export function arrange(list: Comment[]): { top: Comment; replies: Comment[] }[] {
  const time = (c: Comment) => Date.parse(c.at) || 0;
  const tops = list.filter((c) => !c.parentId).sort((a, b) => time(b) - time(a));
  return tops.map((top) => ({ top, replies: list.filter((c) => c.parentId === top.id).sort((a, b) => time(a) - time(b)) }));
}

/** The comments people can read: shown ones, top and replies (the public count; reactions stay private, L23). */
export function shownCount(list: Comment[]): number {
  return list.filter((c) => c.status === 'shown').length;
}

const clockOf = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

/** Everything one video's comments need: the list, the bar's words, replying, editing, Undo. */
export function useComments(videoId: string, owner: boolean) {
  const { w, session, snap } = useApp();
  const [list, setList] = useState<Comment[] | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [error, setError] = useState(false);
  const [words, setWords] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; words: string } | null>(null);
  const [hidden, setHidden] = useState<string | null>(null);
  const [openThreads, setOpenThreads] = useState<string[]>([]);
  const [replying, setReplying] = useState<{ id: string; top: string; person: Person | null } | null>(null);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => new Date());
  // @handles that will reach someone from this box (asked of the server as they are typed), per person replied to.
  const [reach, setReach] = useState<Record<string, boolean>>({});
  const bar = useRef<ComposerHandle>(null);
  // Your reactions, kept here at once and sent through the outbox (they go when the phone is back online).
  const [given, setGiven] = useState<Record<string, string | null>>({});
  const [reacting, setReacting] = useState<string | null>(null);
  const undo = useUndo(edits.words.undoSendSeconds);
  const load = useCallback(async () => {
    const r = await session.api.get<{ comments: Comment[]; links?: Record<string, string> }>(`/v1/videos/${videoId}/comments`);
    if (r.ok) {
      setList(r.data.comments);
      setLinks(r.data.links ?? {});
      setLoadedAt(Date.now());
      setNow(new Date());
    } else setError(true);
  }, [session, videoId]);
  useEffect(() => {
    void load();
  }, [load, snap.outbox.waiting]);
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
  const act = async (id: string, action: 'approve' | 'remove') => {
    const r = await session.api.post(`/v1/videos/${videoId}/comments/${id}`, { action });
    if (r.ok) void load();
    else setNote(w.t('video.needsConnection'));
  };
  const remove = (id: string) => {
    // Gone from view at once; removed for good after 5 seconds unless Undo.
    setHidden(id);
    undo.offer(w.t('undo.commentRemoved'), async () => {
      await act(id, 'remove');
      setHidden(null);
    });
  };
  const saveEdit = async () => {
    if (!editing) return;
    const r = await session.api.post<{ edited: boolean }>(`/v1/videos/${videoId}/comments/${editing.id}`, { action: 'edit', words: editing.words, editedAt: new Date().toISOString() });
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    setEditing(null);
    setNote(w.t('edits.saved'));
    void load();
  };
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
  const send = () => {
    const text = words.trim();
    if (!text) return setNote(w.t('video.writeFirst'));
    setWords('');
    setNote(null);
    const parent = replying?.id ?? null;
    const parentWas = replying;
    setReplying(null);
    // Undo send: the comment waits 5 seconds on this phone before it goes.
    undo.offer(w.t('undo.sending'), async () => {
      const ok = await session.queue('video.commented', newId('comment'), { video: videoId, words: text, ...(parent ? { parent } : {}) }, 'essential');
      setNote(ok ? w.t('video.commentSent') : w.t('yuhshi.full'));
    }, () => {
      // Undo puts the words back in the box, ready to fix.
      setWords(text);
      if (parentWas) setReplying(parentWas);
    });
  };
  const shown = useMemo(() => (list ?? []).filter((c) => c.id !== hidden), [list, hidden]);
  const lastMine = [...(list ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).reverse().find((c) => c.mine && secondsLeft(c) > 0 && (c.editsLeft ?? 0) > 0);
  return {
    videoId, owner, list, shown, links, error, words, setWords, note, editing, setEditing, openThreads, setOpenThreads, replying,
    now, undo, bar, mentions, secondsLeft, act, remove, saveEdit, startReply, cancelReply, send, lastMine, reactionOf, react, reacting, setReacting,
  };
}
export type CommentsState = ReturnType<typeof useComments>;

/** The list: newest first, each thread folded under "View N replies". */
export function CommentList({ c }: { c: CommentsState }) {
  const { w } = useApp();
  return (
    <View style={{ gap: C.itemGap }} testID={`comments-${c.videoId}`}>
      {c.list === null ? (
        c.error ? <Text variant="body.secondary" tone="secondary">{w.t('video.needsConnection')}</Text> : <Skeleton shape="list" />
      ) : c.shown.length === 0 ? (
        <Text variant="body.secondary" tone="secondary">{w.t('video.noComments')}</Text>
      ) : (
        <>
          <Text variant="meta.footnote" tone="secondary" testID={`comments-order-${c.videoId}`}>{w.t('comments.newest')}</Text>
          {arrange(c.shown).map(({ top, replies }) => {
            const open = c.openThreads.includes(top.id);
            return (
              <View key={top.id} style={{ gap: space.sm }}>
                <One c={c} item={top} top={top.id} isReply={false} />
                {replies.length ? (
                  <View style={{ gap: space.md, paddingStart: C.threadIndent }} testID={`thread-${top.id}`}>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={open ? 'collapse' : 'expand'}
                      label={open ? w.t('replies.hide') : w.tn('replies.view', replies.length)}
                      selected={open}
                      onPress={() => c.setOpenThreads((o) => (open ? o.filter((x) => x !== top.id) : [...o, top.id]))}
                      testID={`thread-toggle-${top.id}`}
                    />
                    {open ? replies.map((r) => <One key={r.id} c={c} item={r} top={top.id} isReply />) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </>
      )}
      <UndoBar state={c.undo} testID={`comment-undo-${c.videoId}`} />
    </View>
  );
}

/** One comment: avatar, name · time, words, and its small actions. */
function One({ c, item, top, isReply }: { c: CommentsState; item: Comment; top: string; isReply: boolean }) {
  const { w } = useApp();
  const [exact, setExact] = useState(false);
  if (item.status === 'removed') {
    return <Text variant="body.secondary" tone="secondary" testID={`comment-${item.id}`}>{w.t('replies.removed')}</Text>;
  }
  const name = item.person?.displayName ?? item.person?.username ?? w.t('video.someone');
  const left = item.mine ? c.secondsLeft(item) : 0;
  const canEdit = left > 0 && (item.editsLeft ?? 0) > 0;
  const ago = w.ago(item.at, c.now);
  const when = w.when(item.at);
  const mineKind = c.reactionOf(item);
  return (
    // The React drop-down sits under the whole comment, not in the column beside the picture, so it has room on narrow screens and at large text.
    <View style={{ gap: space.xs }} testID={`comment-${item.id}`}>
    <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
      <Avatar name={name} size={isReply ? C.replyAvatar : C.avatar} />
      <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.xs }}>
          <Text variant={control.label} style={{ flexShrink: 1 }}>
            {`⁨${name}⁩`}
            {item.person?.nameScript ? <Text variant={control.label} tone="secondary">{` · ⁨${item.person.nameScript}⁩`}</Text> : null}
          </Text>
          {/* How long ago on this device's own clock and time zone; tap for the exact date and time. */}
          <Pressable accessibilityRole="button" accessibilityLabel={w.t('comments.timeSpoken', { time: ago.spoken, exact: when })} onPress={() => setExact((x) => !x)} hitSlop={space.sm} testID={`comment-time-${item.id}`}>
            <Text variant="meta.footnote" tone="secondary">{`· ${exact ? when : ago.short}`}</Text>
          </Pressable>
        </View>
        {item.person?.previousUsername || item.person?.changedName ? (
          <Text variant="meta.footnote" tone="secondary" testID={item.person?.changedName ? 'changed-name' : undefined}>
            {[item.person?.username ? handleText(item.person.username) : null, item.person?.previousUsername ? w.t('edits.wasUsername', { name: handleText(item.person.previousUsername) }) : null, item.person?.changedName ? w.t('edits.changedName') : null].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
        {isReply && item.replyTo?.username ? (
          <Text variant="meta.footnote" tone="secondary" testID={`replying-to-${item.id}`}>{w.t('replies.replyingTo', { name: handleText(item.replyTo.username) })}</Text>
        ) : null}
        {c.editing?.id === item.id ? (
          <View style={{ gap: space.sm }}>
            <TextField label={w.t('edits.editComment')} hint={w.t('edits.timeLeft', { time: clockOf(left) })} value={c.editing.words} onChangeText={(t) => c.setEditing({ id: item.id, words: t })} multiline maxLength={video.posting.commentMaxChars} autoFocus testID={`comment-edit-words-${item.id}`} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" label={w.t('edits.save')} disabled={!c.editing.words.trim()} onPress={() => void c.saveEdit()} testID={`comment-edit-save-${item.id}`} />
              <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => c.setEditing(null)} />
            </View>
          </View>
        ) : (
          // Isolated, so words in another direction never pull the Edited label across them; @mentions open people.
          <MentionText
            text={item.words}
            links={c.links}
            after={item.edited ? <Text variant="meta.footnote" tone="secondary" accessibilityLabel={w.t('edits.editedSpoken')}>{` · ${w.t('edits.edited')}`}</Text> : null}
            testID={`comment-words-text-${item.id}`}
          />
        )}
        {item.status === 'waiting' ? <Text variant="meta.footnote" tone="secondary">{c.owner ? w.t('video.waitingYou') : w.t('video.waitingCreator')}</Text> : null}
        {item.mine && item.reactions ? <Totals totals={item.reactions} testID={`comment-reactions-${item.id}`} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs, marginStart: -space.sm }}>
          {c.owner && item.status === 'waiting' ? <Button size="sm" label={w.t('video.approve')} onPress={() => void c.act(item.id, 'approve')} testID={`approve-${item.id}`} /> : null}
          {item.status === 'shown' && !item.mine && c.editing?.id !== item.id ? (
            // React opens the drop-down; once chosen, the button shows your reaction (never a count).
            <Button
              size="sm"
              variant="ghost"
              label={mineKind ? w.t(`video.reaction.${mineKind}` as WordKey) : w.t('comments.react')}
              accessibilityLabel={mineKind ? w.t('comments.reacted', { name, kind: w.t(`video.reaction.${mineKind}` as WordKey) }) : w.t('comments.reactTo', { name })}
              selected={!!mineKind || c.reacting === item.id}
              onPress={() => c.setReacting(c.reacting === item.id ? null : item.id)}
              testID={`react-${item.id}`}
            />
          ) : null}
          {item.status === 'shown' && !item.mine && c.editing?.id !== item.id ? (
            <Button size="sm" variant="ghost" label={w.t('replies.reply')} accessibilityLabel={w.t('replies.replyTo', { name })} onPress={() => c.startReply(item, top)} testID={`reply-${item.id}`} />
          ) : null}
          {canEdit && c.editing?.id !== item.id ? (
            <Button size="sm" variant="ghost" label={w.t('edits.editFor', { time: clockOf(left) })} accessibilityLabel={w.t('edits.editSpoken', { time: clockOf(left), n: item.editsLeft ?? 0 })} onPress={() => c.setEditing({ id: item.id, words: item.words })} testID={`comment-edit-${item.id}`} />
          ) : null}
          {c.owner || item.mine ? <Button size="sm" variant="ghost" label={w.t('video.removeComment')} onPress={() => c.remove(item.id)} testID={`remove-${item.id}`} /> : null}
        </View>
      </View>
    </View>
    {c.reacting === item.id && item.status === 'shown' && !item.mine ? <ReactPanel name={name} chosen={mineKind} onPick={(k) => c.react(item, k)} testID={`react-panel-${item.id}`} /> : null}
    </View>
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
    <View key={k} style={{ alignItems: 'center', width: C.reactionTile }}>
      <IconButton icon={REACTION_ICONS[k] ?? 'rail-react'} accessibilityLabel={w.t(`video.reaction.${k}` as WordKey)} selected={chosen === k} onPress={() => onPick(k)} testID={`${testID}-${k}`} />
      <Text variant="meta.footnote" tone={chosen === k ? 'primary' : 'secondary'} numberOfLines={2} style={{ textAlign: 'center' }}>{w.t(`video.reaction.${k}` as WordKey)}</Text>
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
      <Text variant="meta.footnote" tone="secondary">{w.t('comments.reactPrivate', { name })}</Text>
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

/** The docked bar: "Comment as Ama", Replying to Name · Cancel, and Send. */
export function CommentBar({ c }: { c: CommentsState }) {
  const { w, snap } = useApp();
  const me = snap.me?.displayName ?? snap.me?.username ?? null;
  const replyName = c.replying ? (c.replying.person?.displayName ?? c.replying.person?.username ?? w.t('video.someone')) : null;
  return (
    <Composer
      ref={c.bar}
      label={me ? w.t(c.replying ? 'comments.replyAs' : 'comments.commentAs', { name: me }) : c.replying ? w.t('replies.yourReply') : w.t('video.writeComment')}
      hint={w.t('video.commentHint')}
      value={c.words}
      onChangeText={c.setWords}
      onSend={c.send}
      sendLabel={w.t('video.send')}
      replying={c.replying && replyName ? { lead: w.t('comments.replyingLead'), name: replyName, cancelLabel: w.t('common.cancel'), onCancel: c.cancelReply } : null}
      mentions={c.mentions}
      maxLength={video.posting.commentMaxChars}
      note={c.note}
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

/** Comments in a sheet: the count as its title, the list scrolling, the bar docked at the bottom on the keyboard. */
export function CommentsSheet({ videoId, owner, onClose, overlay, testID }: { videoId: string; owner: boolean; onClose: () => void; overlay?: { side: boolean; sideWidth: number }; testID?: string }) {
  const { w } = useApp();
  const c = useComments(videoId, owner);
  const n = c.list ? shownCount(c.list) : 0;
  // Rule 24: the docked comment bar takes the bottom bar's place, keyboard up or down.
  useWritingBar();
  return (
    <AppSheet
      open
      title={n ? w.tn('comments.count', n) : w.t('video.comments')}
      onClose={onClose}
      {...(overlay ? { layer: 'overlay' as const, side: overlay.side, sideWidth: overlay.sideWidth } : {})}
      footer={<CommentBar c={c} />}
      testID={testID}
    >
      <CommentList c={c} />
    </AppSheet>
  );
}
