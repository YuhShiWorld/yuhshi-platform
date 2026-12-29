/**
 * The rows of YuhChat, shared by your chats and Keep Ups: the picture with its YuhYarn ring, the name, the last words,
 * how long ago, the sign of your last message, and YuhShi's spark when something is new (never a number).
 */
import { PersonDoor } from './PersonDoor';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { chat as C } from '@yuhshi/registers/chat';
import { parts, space } from '@yuhshi/tokens';
import { Avatar, Bridge, DoingRing, MenuGroup, NewSpark, Row, Text, threadHue, useTheme, YarnRing } from '@yuhshi/ui';
import { useApp } from '../context';
import { openChat, type ChatPerson } from '../chat';
import { setChatUnread } from '../dots';
import { doingWords, signWords, useDoingList, type ChatDoing, type SignState } from '../chat-signs';
import { onChatSent, useOutgoing } from '../chat-store';
import { coverFor } from '../kind-words';
import { whatWords } from './ChatMessage';
import type { Navigate } from '../screens/Shell';

const P = parts.chat;
const S = parts.signs;
type W = ReturnType<typeof useApp>['w'];
export const chatName = (w: W, p: ChatPerson | null | undefined) => p?.displayName ?? (p?.username ? `@${p.username}` : w.t('chat.deleted'));
export const shortName = (w: W, p: ChatPerson | null | undefined) => (p?.displayName || p?.username ? chatName(w, p).split(' ')[0]! : chatName(w, p));

type ChatRow = { person: ChatPerson | null; /** Their first message waits for an answer. */ first?: boolean; /** "This is fine between us" (Kind Words). */ fine?: boolean; unread: boolean; last: { id: string; mine: boolean; at: string; removed: boolean; words: string; what: string; sign?: SignState } };

/** Your chats, newest first: from YuhShi, or from what this phone kept while offline. */
export function useChats() {
  const { session, snap, lang } = useApp();
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<{ chats: ChatRow[]; unread: boolean }>(`/v1/chat/list?lang=${encodeURIComponent(lang)}`);
    if (r.ok) {
      setChats(r.data.chats);
      setFailed(false);
      setChatUnread(r.data.unread);
      return void session.keep('chat:list', r.data.chats);
    }
    const kept = await session.kept<ChatRow[]>('chat:list');
    setChats((c) => c ?? kept);
    setFailed(true);
  }, [session, lang]);
  useEffect(() => {
    void load();
    const off = onChatSent(() => void load());
    if (snap.connection === 'offline') return off;
    const t = setInterval(() => void load(), C.refreshSeconds.list * 1000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [load, snap.connection]);
  return { chats, failed, load };
}

/** Whose YuhYarns are waiting: the ring round their picture. */
export function useRings(): Record<string, 'new' | 'watched'> {
  const { session } = useApp();
  const [rings, setRings] = useState<Record<string, 'new' | 'watched'>>({});
  useEffect(() => {
    void session.api.get<{ yarns: Array<{ seen: boolean; creator: { userId: string } | null }> }>('/v1/yarns').then((r) => {
      if (!r.ok) return;
      const out: Record<string, 'new' | 'watched'> = {};
      for (const y of r.data.yarns ?? []) if (y.creator) out[y.creator.userId] = !y.seen || out[y.creator.userId] === 'new' ? 'new' : 'watched';
      setRings(out);
    });
  }, [session]);
  return rings;
}

export function Face({ person, name, ring, size = P.face, door = true }: { /** False where the place round it opens the profile. */ door?: boolean; person: ChatPerson | null; name: string; ring?: 'new' | 'watched' | undefined; size?: number }) {
  const picture = <Avatar name={name} size={size as never} hue={threadHue(person?.userId)} />;
  const face = door ? <PersonDoor person={person} inside>{picture}</PersonDoor> : picture;
  return ring ? <YarnRing state={ring}>{face}</YarnRing> : face;
}

export function ChatRowView({ c, ring, doing }: { c: ChatRow; ring?: 'new' | 'watched' | undefined; doing?: ChatDoing | undefined }) {
  const { w, prefs } = useApp();
  const name = chatName(w, c.person);
  const covered = !c.last.mine && !!coverFor(c.last.words, { cover: prefs.kindCover, mask: prefs.kindMask, fine: c.fine });
  const words = covered ? w.t('kw.coveredRow') : c.last.words || whatWords(w, c.last.what);
  const ago = w.ago(c.last.at);
  const said = c.last.mine ? w.t('chat.you', { words }) : words;
  const last = c.first ? `${w.t('person.firstRow')}: ${said}` : doing ? doingWords(w, doing, shortName(w, c.person)) : said;
  // One still on this phone comes first: the last thing you said is Waiting or Not sent.
  const out = useOutgoing().filter((o) => o.to === c.person?.userId).at(-1);
  const sign = out && out.state !== 'sent' ? (out.state === 'refused' ? 'failed' : 'waiting') : c.last.sign;
  const hue = threadHue(c.person?.userId);
  return (
    <Row
      leading={doing ? <DoingRing hue={hue} recording={doing === 'video'} size={ring ? S.ring : P.face}><Face person={c.person} name={name} size={ring ? S.face : S.faceSmall} /></DoingRing> : <Face person={c.person} name={name} ring={ring} />}
      title={name}
      detail={last.length > C.lastWordsMax ? `${last.slice(0, C.lastWordsMax).trimEnd()}…` : last}
      accessibilityLabel={[w.t('chat.rowSpoken', { name }), c.unread ? w.t('chat.new') : null, last, sign ? signWords(w, sign) : null, ago.spoken].filter(Boolean).join('. ')}
      accessibilityHint={w.t('chat.openHint')}
      action
      trailing={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Text variant="meta.footnote" tone="secondary">{ago.short}</Text>
          {c.unread ? <NewSpark testID="chat-new" /> : sign ? <Bridge state={sign} hue={hue} /> : null}
        </View>
      }
      onPress={() => c.person && openChat({ with: c.person.userId })}
      testID={`chat-row-${c.person?.userId}`}
    />
  );
}

/** A sheet's group of choices: A-Z for the reader, risky ones last (rule "menu-order"). */
export function SheetRows({ children, testID }: { children: ReactNode; testID?: string }) {
  const { colors } = useTheme();
  return <View style={{ borderRadius: parts.group.radius, overflow: 'hidden', backgroundColor: colors.background.secondary, marginTop: parts.group.gap }} testID={testID}><MenuGroup>{children}</MenuGroup></View>;
}

/** In Keep Ups: your three newest chats, and the way to all of them. */
export function ChatsInKeepUps({ nav }: { nav: Navigate }) {
  const { w } = useApp();
  const { chats } = useChats();
  const rings = useRings();
  const doing = useDoingList();
  const rows = (chats ?? []).filter((c) => c.person).slice(0, C.inKeepUps);
  return (
    <>
      {rows.map((c) => <ChatRowView key={c.person!.userId} c={c} ring={rings[c.person!.userId]} doing={doing[c.person!.userId]} />)}
      <Row icon="yuh-chat" title={w.t(rows.length ? 'chat.all' : 'chat.start')} {...(rows.length ? {} : { detail: w.t('chat.startHint') })} onPress={() => nav.open('keepups.chat')} testID="keepups-chat" />
    </>
  );
}
