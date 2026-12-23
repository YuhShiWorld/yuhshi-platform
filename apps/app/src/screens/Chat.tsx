/**
 * YuhChat with one person (open build list B14; build session M1). This first part is what `openChat` opens: it says
 * who, and says honestly that writing arrives with the rest of YuhChat (rule 47).
 */
import { useEffect, useState } from 'react';
import { EmptyState } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page } from '../components/Chrome';
import { canChat, chatPerson, chatRequest, loadChatPeople, onChatChanged, onChatPeople, onChatRequest } from '../chat';
import type { Navigate } from './Shell';

/** Mounted once with the app: `openChat` from anywhere opens the chat screen. */
export function ChatHost({ nav }: { nav: Navigate }) {
  useEffect(() => onChatRequest(() => nav.open('keepups.chat')), [nav]);
  return null;
}

export function Chat() {
  const { w, session } = useApp();
  const [, redraw] = useState(0);
  useEffect(() => {
    const again = () => redraw((n) => n + 1);
    const a = onChatChanged(again);
    const b = onChatPeople(again);
    void loadChatPeople(session).then(again);
    return () => {
      a();
      b();
    };
  }, [session]);
  const asked = chatRequest()?.with ?? null;
  const person = asked && canChat(asked) ? chatPerson(asked) : null;
  const name = person?.displayName ?? (person?.username ? `@${person.username}` : null);
  return (
    <Page testID="chat">
      <EmptyState kind="first-use" icon="text" title={name ? w.t('chat.withPerson', { name }) : w.t('chat.name')} body={w.t(asked && !person ? 'chat.onlyKeepUps' : 'chat.soon')} testID="chat-soon" />
    </Page>
  );
}
