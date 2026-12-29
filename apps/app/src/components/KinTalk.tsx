/**
 * Talking in a YuhKin (registers/kin.v1.json): what YuhShi announces, the posts, and the answers under each, drawn with
 * the one thread design (rule 24) and written in the one docked bar. A tap on YuhReply writes to that person; the
 * bar goes back to a new post with Cancel. Everything is read in the reader's own language (rule 40).
 */
import { needChoice } from '../needs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { adSpots } from '@yuhshi/registers/ads';
import { kin as K } from '@yuhshi/registers/kin';
import { mayLandHard } from '@yuhshi/registers/video';
import { parts, space } from '@yuhshi/tokens';
import { Avatar, Button, Check, Choice, Composer, handleText, IconButton, ReadMore, RemovedAvatar, Skeleton, Text, ThreadItem, ThreadLine, ThreadToggle, threadHue, useInputKind, useSpacing, useTheme, type ComposerHandle } from '@yuhshi/ui';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import { useWritingBar } from '../typing';
import type { Navigate } from '../screens/Shell';
import { AdSlot } from './AdSlot';
import { AppSheet } from './AppSheet';
import { Padded, Section } from './Chrome';
import { LinkPreviewFor, linkWhileWriting } from './LinkPreview';
import { MentionText, PersonSheet } from './Mentions';
import { Picker } from './Picker';
import { SupportFace } from './SupportFace';
import { useShopWords, type ShopWords } from './ShopWords';

type Person = { userId: string; username: string | null; displayName: string | null; country: string | null };
export type KinPost = { id: string; author: Person | null; body: string; at: string; yours: boolean; removed?: boolean; replies?: number };
type KinReply = { id: string; author: Person; replyTo: Person | null; body: string; at: string; yours: boolean };
type News = { id: string; body: string; at: string };
type Answers = { replies: KinReply[]; more: boolean };
type Item = { post: string; reply?: string; yours: boolean; author: Person };
type ReasonId = (typeof safety.reasons)[number]['id'];
type W = { t: (k: WordKey) => string };

const nameOf = (w: W, p: Person | null) => (p?.username ? handleText(p.username) : (p?.displayName ?? w.t('video.someone')));
const problemOf = (w: W, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('kin.offline') : (r.message ?? w.t('common.somethingWrong')));

export type KinTalkState = ReturnType<typeof useKinTalk>;
/** Everything the feed and the bar share. `first`: the post a notice opened, which comes first with its answers open. */
export function useKinTalk(group: string | null, first: string | null) {
  const { w, session } = useApp();
  const [posts, setPosts] = useState<KinPost[] | null>(null);
  const [news, setNews] = useState<News[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string[]>(first ? [first] : []);
  const [answers, setAnswers] = useState<Record<string, Answers | 'failed'>>({});
  const [replying, setReplying] = useState<{ post: string; to: string | null; person: Person } | null>(null);
  const [item, setItem] = useState<Item | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const bar = useRef<ComposerHandle>(null);
  const load = useCallback(async () => {
    if (!group) return;
    const r = await session.api.get<{ posts: KinPost[]; announcements?: News[] }>(`/v1/kin/${group}/posts${first ? `?post=${encodeURIComponent(first)}` : ''}`);
    setFailed(!r.ok);
    if (!r.ok) return;
    setPosts(r.data.posts);
    setNews(r.data.announcements ?? []);
  }, [group, first, session]);
  const read = useCallback(async (post: string) => {
    const r = await session.api.get<Answers>(`/v1/kin/${group}/posts/${post}/replies`);
    setAnswers((a) => (r.ok ? { ...a, [post]: { replies: r.data.replies, more: r.data.more } } : a[post] ? a : { ...a, [post]: 'failed' }));
  }, [group, session]);
  const earlier = async (post: string) => {
    const has = answers[post];
    if (!has || has === 'failed' || !has.replies[0]) return;
    const r = await session.api.get<Answers>(`/v1/kin/${group}/posts/${post}/replies?before=${has.replies[0].id}`);
    if (r.ok) setAnswers((a) => ({ ...a, [post]: { replies: [...r.data.replies, ...has.replies.filter((x) => !r.data.replies.some((y) => y.id === x.id))], more: r.data.more } }));
    else setNote(problemOf(w, r));
  };
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (first) void read(first);
  }, [first, read]);
  const toggle = (post: string) => {
    if (!open.includes(post)) void read(post);
    setOpen((o) => (o.includes(post) ? o.filter((x) => x !== post) : [...o, post]));
  };
  const handle = (p: Person | null | undefined) => (p?.username ? `@${p.username} ` : '');
  const reply = (post: string, to: string | null, person: Person) => {
    // Answering someone else instead takes the first name out again; what was written stays.
    const was = handle(replying?.person);
    setWords((x) => handle(person) + (was && x.startsWith(was) ? x.slice(was.length) : x));
    setReplying({ post, to, person });
    if (!open.includes(post)) toggle(post);
    setTimeout(() => bar.current?.focus(), 0);
  };
  const cancel = () => {
    const was = handle(replying?.person);
    setWords((x) => (was && x.startsWith(was) ? x.slice(was.length) : x));
    setReplying(null);
  };
  const send = async (): Promise<string | null> => {
    const to = replying;
    const r = await session.api.post(to ? `/v1/kin/${group}/posts/${to.post}/replies` : `/v1/kin/${group}/posts`, { body: words, ...(to?.to ? { to: to.to } : {}) });
    if (!r.ok) return problemOf(w, r);
    setWords('');
    setReplying(null);
    await Promise.all([load(), to ? read(to.post) : null]);
    return null;
  };
  const remove = async (it: Item) => {
    setItem(null);
    const r = await session.api.post(`/v1/kin/${group}/posts/${it.post}${it.reply ? `/replies/${it.reply}` : ''}/delete`);
    setNote(r.ok ? w.t(it.reply ? 'kinTalk.replyDeleted' : 'kin.deleted') : problemOf(w, r));
    if (it.reply) void read(it.post);
    void load();
  };
  const report = async (it: Item, reason: ReasonId, alsoBlock: boolean) => {
    setItem(null);
    // Kept on the phone first, so it goes without a connection too; what was reported is gone from here at once.
    const ok = await session.queue('report.filed', newId('report'), { subjectKind: it.reply ? 'kin-reply' : 'kin-post', subjectId: it.reply ?? it.post, userId: it.author.userId, reason, alsoBlock });
    setNote(ok ? w.t('kin.reported') : w.t('yuhshi.full'));
    if (!ok) return;
    const gone = (author: Person | null, id: string) => id === (it.reply ?? it.post) || (alsoBlock && author?.userId === it.author.userId);
    setPosts((l) => l?.filter((p) => !gone(p.author, p.id)) ?? null);
    setAnswers((a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v === 'failed' ? v : { ...v, replies: v.replies.filter((r) => !gone(r.author, r.id)) }])));
  };
  return { group, first, posts, news, failed, load, open, answers, read, earlier, toggle, replying, reply, cancel, send, words, setWords, bar, item, setItem, remove, report, note, setNote };
}

/** What YuhShi announces here, above the posts: signed YuhShi, ends by itself. */
export function KinAnnouncements({ t }: { t: KinTalkState }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { cardPadding } = useSpacing();
  const said = useShopWords(t.group && t.news.length ? `/v1/kin/${t.group}` : null, t.news.map((n) => n.id).join());
  if (!t.news.length) return null;
  return (
    <Padded>
      <View style={{ gap: space.sm, paddingTop: space.md }}>
        {t.news.map((n) => (
          <View key={n.id} accessibilityRole="summary" style={{ flexDirection: 'row', gap: space.md, padding: cardPadding ?? parts.card.padding, borderRadius: parts.card.radius, backgroundColor: colors.background.card, borderWidth: 1, borderColor: colors.border.default }} testID={`kin-news-${n.id}`} {...({ dataSet: { part: 'card' } } as object)}>
            <SupportFace size={parts.thread.avatar} />
            <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
              <Text variant="meta.footnote" tone="secondary">{`${isolate(w.t('kinTalk.fromYuhShi'))} · ${w.ago(n.at).short}`}</Text>
              <MentionText text={said.say(n.id, 'words', n.body)} testID={`kin-news-words-${n.id}`} />
              {said.line(n.id)}
            </View>
          </View>
        ))}
      </View>
      {said.sheet((id) => t.news.find((n) => n.id === id)?.body ?? '')}
    </Padded>
  );
}

/** The posts, each with its answers folded under it. */
export function KinFeed({ nav, t, joined, interest }: { nav: Navigate; t: KinTalkState; joined: boolean; interest: string }) {
  const { w } = useApp();
  const said = useShopWords(t.group && t.posts?.length ? `/v1/kin/${t.group}` : null, (t.posts ?? []).map((p) => p.id).join());
  const [person, setPerson] = useState<string | null>(null);
  if (t.posts === null)
    return (
      <Padded>
        {t.failed ? (
          <View style={{ gap: space.sm, paddingVertical: space.md, alignItems: 'flex-start' }} testID="kin-feed-problem">
            <Text variant="body.secondary" tone="secondary">{w.t('kinTalk.noLoad')}</Text>
            <Button size="sm" variant="secondary" label={w.t('age.tryAgain')} onPress={() => void t.load()} testID="kin-feed-again" />
          </View>
        ) : (
          <Skeleton shape="list" rows={3} />
        )}
      </Padded>
    );
  if (!t.posts.length)
    return (
      <Padded>
        <Text variant="body.secondary" tone="secondary" testID="kin-no-posts">{w.t('kin.noPosts')}</Text>
      </Padded>
    );
  const lead = t.first ? t.posts.filter((p) => p.id === t.first) : [];
  const rest = t.posts.filter((p) => !lead.includes(p));
  const one = (p: KinPost) => <PostThread key={p.id} t={t} p={p} joined={joined} said={said} onPerson={setPerson} />;
  return (
    <>
      {lead.length ? <Section title={w.t('kinTalk.answered')}><Padded>{lead.map(one)}</Padded></Section> : null}
      {rest.length ? (
        <Section title={w.t('kin.feedTitle')}>
          <Padded>
            {rest.map((p, k) => (
              <View key={p.id}>
                {/* One promoted post now and then, matched to the group's YuhInterest (registers/ads.v1.json places.kin). */}
                {adSpots('kin', rest.length).includes(k) ? <AdSlot nav={nav} place="kin" topic={interest} /> : null}
                {one(p)}
              </View>
            ))}
          </Padded>
        </Section>
      ) : null}
      {said.sheet((id) => t.posts?.find((p) => p.id === id)?.body ?? '')}
      {person ? <PersonSheet username={person} onClose={() => setPerson(null)} /> : null}
      <ItemSheet t={t} />
    </>
  );
}

function PostThread({ t, p, joined, said, onPerson }: { t: KinTalkState; p: KinPost; joined: boolean; said: ShopWords; onPerson: (username: string) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const open = t.open.includes(p.id);
  const got = t.answers[p.id];
  const has = got && got !== 'failed' ? got : null;
  const under = useShopWords(open && has?.replies.length ? `/v1/kin/${t.group}/posts/${p.id}` : null, (has?.replies ?? []).map((r) => r.id).join());
  const count = has ? Math.max(has.replies.length, p.replies ?? 0) : (p.replies ?? 0);
  // Only an answer that comes while you read arrives with the spark.
  const seen = useRef<Set<string> | null>(null);
  if (seen.current === null && has) seen.current = new Set(has.replies.map((r) => r.id));
  // Everyone talking here can be opened from an @username in the words.
  const links = useMemo(() => Object.fromEntries([p.author, ...(has?.replies ?? []).flatMap((r) => [r.author, r.replyTo])].flatMap((x) => (x?.username ? [[x.username.toLowerCase(), x.username]] : []))), [p.author, has]);
  const hue = threadHue(p.author?.userId);
  const both = { t, joined, links, onPerson };
  // The post's own words come with the feed; one older than the page comes with its answers.
  const mine = said.has([p.id]) || !under.has([p.id]) ? said : under;
  return (
    <View testID={`kin-thread-${p.id}`}>
      <One {...both} said={mine} id={p.id} author={p.author} body={p.body} at={p.at} yours={p.yours} removed={p.removed} lineBelow={count ? hue : null} onReply={p.author ? () => t.reply(p.id, null, p.author!) : undefined} onMore={p.author ? () => t.setItem({ post: p.id, yours: p.yours, author: p.author! }) : undefined} testID={`kin-post-${p.id}`} />
      {count ? <ThreadToggle label={open ? w.t('replies.hide') : w.tn('replies.count', count)} accessibilityLabel={open ? w.t('replies.hide') : w.tn('replies.view', count)} open={open} color={hue} continues={open && !!has?.replies.length} onPress={() => t.toggle(p.id)} testID={`kin-toggle-${p.id}`} /> : null}
      {open && !has && count ? (
        got === 'failed' ? <Button size="sm" variant="ghost" label={w.t('age.tryAgain')} accessibilityLabel={w.t('kinTalk.noReplies')} onPress={() => void t.read(p.id)} testID={`kin-replies-again-${p.id}`} /> : <Skeleton shape="list" rows={1} />
      ) : null}
      {open && has ? (
        <>
          {has.more ? (
            <ThreadLine color={hue}>
              <Pressable accessibilityRole="button" onPress={() => void t.earlier(p.id)} style={{ marginStart: parts.thread.toggleIndent, minHeight: parts.thread.toggleHeight, justifyContent: 'center', alignSelf: 'flex-start' }} testID={`kin-earlier-${p.id}`}>
                <Text variant="body.secondary" color={colors.brand.text} style={{ fontWeight: '700' }}>{w.t('kinTalk.earlier')}</Text>
              </Pressable>
            </ThreadLine>
          ) : null}
          {has.replies.map((r, i) => (
            <One key={r.id} {...both} said={under} reply id={r.id} author={r.author} replyTo={r.replyTo} body={r.body} at={r.at} yours={r.yours} elbow={threadHue(r.author.userId)} spark={!!seen.current && !seen.current.has(r.id)} lineBelow={i < has.replies.length - 1 ? hue : null} onReply={() => t.reply(p.id, r.id, r.author)} onMore={() => t.setItem({ post: p.id, reply: r.id, yours: r.yours, author: r.author })} testID={`kin-reply-${r.id}`} />
          ))}
          {under.sheet((id) => (id === p.id ? p.body : (has.replies.find((r) => r.id === id)?.body ?? '')))}
        </>
      ) : null}
    </View>
  );
}

function One({ joined, said, links, onPerson, id, author, replyTo, body, at, yours, removed = false, reply = false, lineBelow, elbow, spark, onReply, onMore, testID }: { t: KinTalkState; joined: boolean; said: ShopWords; links: Record<string, string>; onPerson: (username: string) => void; id: string; author: Person | null; replyTo?: Person | null; body: string; at: string; yours: boolean; removed?: boolean; reply?: boolean; lineBelow?: string | null; elbow?: string | null; spark?: boolean; onReply?: () => void; onMore?: () => void; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  if (removed || !author) return <ThreadItem reply={reply} elbow={elbow} lineBelow={lineBelow} avatar={<RemovedAvatar reply={reply} />} meta={<Text variant="body.secondary" tone="secondary">{w.t('kinTalk.removed')}</Text>} testID={testID} />;
  const name = nameOf(w, author);
  const ago = w.ago(at);
  const canReply = joined && !!onReply;
  const showing = said.say(id, 'words', body);
  return (
    <ThreadItem
      reply={reply}
      elbow={elbow}
      spark={spark}
      lineBelow={lineBelow}
      onSwipeReply={canReply ? onReply : undefined}
      testID={testID}
      avatar={<Avatar name={author.displayName ?? author.username ?? ''} size={(reply ? parts.thread.replyAvatar : parts.thread.avatar) as never} hue={threadHue(author.userId)} />}
      meta={
        <Pressable accessibilityRole="button" accessibilityLabel={`${name}. ${ago.spoken}`} accessibilityHint={w.t('mentions.opens')} disabled={!author.username || yours} onPress={() => author.username && onPerson(author.username)} hitSlop={space.sm} style={{ alignSelf: 'flex-start', maxWidth: '100%' }} testID={`kin-person-${id}`}>
          <Text variant="meta.footnote" tone="secondary" style={{ fontWeight: '500' }}>{`${isolate(name)} · ${ago.short}`}</Text>
        </Pressable>
      }
      actions={
        <View style={{ flexDirection: 'row', alignItems: 'center', marginStart: -space.sm }}>
          {canReply ? <IconButton icon="reply" accessibilityLabel={w.t('replies.replyTo', { name })} color={colors.text.secondary} onPress={onReply!} testID={`kin-answer-${id}`} /> : null}
          <View style={{ flex: 1 }} />
          <IconButton icon="more" accessibilityLabel={w.t('comments.moreFor', { name })} color={colors.text.secondary} onPress={() => onMore?.()} testID={`kin-more-${id}`} />
        </View>
      }
    >
      {replyTo ? <Text variant="meta.footnote" tone="secondary">{w.t('replies.replyingTo', { name: nameOf(w, replyTo) })}</Text> : null}
      <ReadMore moreLabel={w.t('comments.readMore')} lessLabel={w.t('comments.showLess')} testID={`kin-read-more-${id}`} render={(lines, measuring) => <MentionText plain={measuring} card={false} text={showing} links={links} lines={lines} testID={measuring ? undefined : `kin-words-${id}`} />} />
      <LinkPreviewFor words={body} testID={`kin-post-link-${id}`} />
      {said.line(id)}
    </ThreadItem>
  );
}

/** Delete your own; report someone else's, with Block at the same time. */
function ItemSheet({ t }: { t: KinTalkState }) {
  const { w } = useApp();
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [block, setBlock] = useState(true);
  const it = t.item;
  useEffect(() => {
    setReason(null);
    setBlock(true);
  }, [it]);
  return (
    <AppSheet open={it !== null} title={it && !it.yours ? w.t(it.reply ? 'kinTalk.reportReply' : 'kinTalk.reportPost') : w.t('spaces.itemTitle')} onClose={() => t.setItem(null)} testID="kin-item-sheet">
      <View style={{ gap: space.md }}>
        {it?.yours ? (
          <Button fullWidth variant="destructive" icon="delete" label={w.t(it.reply ? 'kinTalk.deleteReply' : 'kin.delete')} onPress={() => void t.remove(it)} testID="kin-item-delete" />
        ) : it ? (
          <>
            <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="kin-item-reason" flush />
            <Check flush label={w.t('safety.alsoBlock')} hint={w.t('kinTalk.blockHint', { name: nameOf(w, it.author) })} checked={block} onChange={setBlock} testID="kin-item-block" />
            <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'kin-item-reason' })]} onPress={() => reason && void t.report(it, reason, block)} testID="kin-item-report" />
          </>
        ) : null}
      </View>
    </AppSheet>
  );
}

/** The docked bar: a new post, or an answer to someone. */
export function KinBar({ t }: { t: KinTalkState }) {
  const { w, snap } = useApp();
  const { colors } = useTheme();
  const [note, setNote] = useState<string | null>(null);
  const [emoji, setEmoji] = useState(false);
  const [ask, setAsk] = useState(false);
  const touch = !useInputKind().buttons;
  useWritingBar();
  const me = snap.me?.displayName ?? snap.me?.username ?? null;
  const to = t.replying;
  const max = to ? K.replies.max : K.posts.max;
  const send = async (anyway = false) => {
    setEmoji(false);
    // Kind Words: one gentle question before words that may land hard; it never blocks.
    if (!anyway && mayLandHard(t.words, w.lang)) {
      // The question takes the keyboard's room, so it and its two buttons show whole on small screens too.
      Keyboard.dismiss();
      return setAsk(true);
    }
    setAsk(false);
    setNote(await t.send());
  };
  return (
    <Composer
      ref={t.bar}
      draftLabel={w.t('composer.draft')}
      foldedLabel={w.t('composer.folded')}
      label={to ? (me ? w.t('comments.replyAs', { name: me }) : w.t('replies.yourReply')) : me ? w.t('spaces.postAs', { name: me }) : w.t('spaces.writePost')}
      hint={w.t('spaces.postHint', { n: max })}
      value={t.words}
      onChangeText={(x) => {
        setAsk(false);
        t.setWords(x);
      }}
      link={linkWhileWriting(t.words, 'kin-post-link-writing')}
      replying={to ? { lead: w.t('comments.replyingLead'), name: nameOf(w, to.person), cancelLabel: w.t('common.cancel'), onCancel: t.cancel } : null}
      mentions={(h) => to?.person.username?.toLowerCase() === h}
      above={
        ask ? (
          <View style={{ gap: space.xs, padding: space.md, borderRadius: parts.card.radius, backgroundColor: colors.background.secondary }} accessibilityLiveRegion="polite" testID="kin-kind">
            <Text variant="body.secondary" style={{ fontWeight: '700' }}>{w.t('kind.title')}</Text>
            <Text variant="meta.footnote" tone="secondary">{w.t('kind.body')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" variant="secondary" label={w.t('kind.edit')} onPress={() => {
                setAsk(false);
                t.bar.current?.focus();
              }} testID="kin-kind-edit" />
              <Button size="sm" variant="ghost" label={w.t('kind.post')} onPress={() => void send(true)} testID="kin-kind-post" />
            </View>
          </View>
        ) : null
      }
      onSend={() => void send()}
      sendLabel={to ? w.t('video.send') : w.t('spaces.post')}
      maxLength={max}
      note={note}
      tools={<IconButton icon={emoji && touch ? 'keyboard' : 'add'} accessibilityLabel={emoji && touch ? w.t('composer.backToTyping') : w.t('comments.emoji')} selected={emoji && !touch} onPress={() => setEmoji((x) => !x)} testID="kin-post-emoji" />}
      panel={emoji ? <Picker onEmoji={(e) => t.setWords((x) => x + e)} testID="kin-post-emojis" /> : null}
      onPanelClose={() => setEmoji(false)}
      panelCloseLabel={w.t('composer.backToTyping')}
      testID="kin-post"
      sendTestID="kin-post-send"
    />
  );
}
