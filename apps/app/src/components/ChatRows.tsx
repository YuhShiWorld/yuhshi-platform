/**
 * The rows of YuhChat, shared by your chats and Keep Ups: the picture with its YuhYarn ring, the name, the last words,
 * how long ago, and a dot when something is new (never a number).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { chat as C } from '@yuhshi/registers/chat';
import { parts, space } from '@yuhshi/tokens';
import { Avatar, MenuGroup, Row, Text, threadHue, useTheme, YarnRing } from '@yuhshi/ui';
import { useApp } from '../context';
import { openChat, type ChatPerson } from '../chat';
import { onChatSent } from '../chat-store';
import { whatWords } from './ChatMessage';
import type { Navigate } from '../screens/Shell';

const P = parts.chat;
type W = ReturnType<typeof useApp>['w'];
export const chatName = (w: W, p: ChatPerson | null | undefined) => p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone'));
export const shortName = (w: W, p: ChatPerson | null | undefined) => chatName(w, p).split(' ')[0]!;

type ChatRow = { person: ChatPerson | null; unread: boolean; last: { id: string; mine: boolean; at: string; removed: boolean; words: string; what: string } };
let unreadNow = false;
const unreadListeners = new Set<() => void>();
/** Something new in YuhChat: for the Keep Ups tab's dot, never a number. */
export const chatUnread = () => unreadNow;
export const onChatUnread = (l: () => void) => {
  unreadListeners.add(l);
  return () => void unreadListeners.delete(l);
};

/** Your chats, newest first: from YuhShi, or from what this phone kept while offline. */
export function useChats() {
  const { session, snap } = useApp();
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<{ chats: ChatRow[]; unread: boolean }>('/v1/chat/list');
    if (r.ok) {
      setChats(r.data.chats);
      setFailed(false);
      if (unreadNow !== r.data.unread) {
        unreadNow = r.data.unread;
        unreadListeners.forEach((l) => l());
      }
      return void session.keep('chat:list', r.data.chats);
    }
    const kept = await session.kept<ChatRow[]>('chat:list');
    setChats((c) => c ?? kept);
    setFailed(true);
  }, [session]);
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

export function Face({ person, name, ring }: { person: ChatPerson | null; name: string; ring?: 'new' | 'watched' | undefined }) {
  const face = <Avatar name={name} size={P.face as never} hue={threadHue(person?.userId)} />;
  return ring ? <YarnRing state={ring}>{face}</YarnRing> : face;
}

function Dot() {
  const { colors } = useTheme();
  return <View aria-hidden style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand.bright }} testID="chat-dot" />;
}

export function ChatRowView({ c, ring }: { c: ChatRow; ring?: 'new' | 'watched' | undefined }) {
  const { w } = useApp();
  const name = chatName(w, c.person);
  const words = c.last.words || whatWords(w, c.last.what);
  const ago = w.ago(c.last.at);
  const last = c.last.mine ? w.t('chat.you', { words }) : words;
  return (
    <Row
      leading={<Face person={c.person} name={name} ring={ring} />}
      title={name}
      detail={last.length > C.lastWordsMax ? `${last.slice(0, C.lastWordsMax).trimEnd()}…` : last}
      accessibilityLabel={[w.t('chat.rowSpoken', { name }), c.unread ? w.t('chat.new') : null, last, ago.spoken].filter(Boolean).join('. ')}
      accessibilityHint={w.t('chat.openHint')}
      action
      trailing={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Text variant="meta.footnote" tone="secondary">{ago.short}</Text>
          {c.unread ? <Dot /> : null}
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
  const rows = (chats ?? []).filter((c) => c.person).slice(0, C.inKeepUps);
  return (
    <>
      {rows.map((c) => <ChatRowView key={c.person!.userId} c={c} ring={rings[c.person!.userId]} />)}
      <Row icon="text" title={w.t(rows.length ? 'chat.all' : 'chat.start')} {...(rows.length ? {} : { detail: w.t('chat.startHint') })} onPress={() => nav.open('keepups.chat')} testID="keepups-chat" />
    </>
  );
}
