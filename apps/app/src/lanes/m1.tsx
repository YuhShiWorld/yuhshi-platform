/** The app screens of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';

const Chat = lazy(() => import('../screens/Chat').then((m) => ({ default: m.Chat })));
const ChatWith = lazy(() => import('../screens/Chat').then((m) => ({ default: m.ChatWith })));

export const m1: LaneScreens = {
  'keepups.chat': { title: 'chat.name', show: () => <Chat /> },
  'keepups.chat.with': { title: 'chat.name', show: (nav) => <ChatWith nav={nav} /> },
};
