/** The app screens of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';

const Chat = lazy(() => import('../screens/Chat').then((m) => ({ default: m.Chat })));
const ChatWith = lazy(() => import('../screens/Chat').then((m) => ({ default: m.ChatWith })));
const Assist = lazy(() => import('../screens/Assist').then((m) => ({ default: m.Assist })));

const Letter = lazy(() => import('../screens/Letter').then((m) => ({ default: m.Letter })));

const Leave = lazy(() => import('../screens/Leave').then((m) => ({ default: m.Leave })));
const MyData = lazy(() => import('../screens/Leave').then((m) => ({ default: m.MyData })));

export const m1: LaneScreens = {
  'keepups.chat': { title: 'chat.name', show: () => <Chat /> },
  'keepups.chat.with': { title: 'chat.one', show: (nav) => <ChatWith nav={nav} /> },
  'profile.assist': { title: 'assist.name', show: (nav) => <Assist nav={nav} /> },
  'settings.leave': { title: 'leave.title', show: (nav) => <Leave nav={nav} /> },
  'settings.my-data': { title: 'leave.download.title', show: () => <MyData /> },
  'profile.letter': { title: 'letter.title', show: (nav) => <Letter nav={nav} /> },
};
