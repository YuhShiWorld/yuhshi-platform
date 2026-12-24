/** The app screens of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';

const Chat = lazy(() => import('../screens/Chat').then((m) => ({ default: m.Chat })));
const ChatWith = lazy(() => import('../screens/Chat').then((m) => ({ default: m.ChatWith })));
const Assist = lazy(() => import('../screens/Assist').then((m) => ({ default: m.Assist })));

const Letter = lazy(() => import('../screens/Letter').then((m) => ({ default: m.Letter })));

const Leave = lazy(() => import('../screens/Leave').then((m) => ({ default: m.Leave })));
const MyData = lazy(() => import('../screens/Leave').then((m) => ({ default: m.MyData })));
const sup = (name: 'Support' | 'SupportWrite' | 'SupportCase' | 'HelpCentre') => lazy(() => import('../screens/Support').then((m) => ({ default: m[name] })));
const Support = sup('Support');
const SupportWrite = sup('SupportWrite');
const SupportCase = sup('SupportCase');
const HelpCentre = sup('HelpCentre');

const KeepUpNews = lazy(() => import('../screens/KeepUpNews').then((m) => ({ default: m.KeepUpNews })));
const KeepUpsAll = lazy(() => import('../screens/KeepUpsAll').then((m) => ({ default: m.KeepUpsAll })));
const Emails = lazy(() => import('../screens/Emails').then((m) => ({ default: m.Emails })));
const Permissions = lazy(() => import('../screens/Permissions').then((m) => ({ default: m.Permissions })));

export const m1: LaneScreens = {
  'settings.permissions': { title: 'perm.title', show: (nav) => <Permissions nav={nav} /> },
  'settings.emails': { title: 'emails.title', show: (nav) => <Emails nav={nav} /> },
  'settings.keep-ups': { title: 'keepAll.title', show: (nav) => <KeepUpsAll nav={nav} /> },
  'keep-up-news': { title: 'news.screen', show: (nav) => <KeepUpNews nav={nav} /> },
  'keepups.chat': { title: 'chat.name', show: () => <Chat /> },
  'keepups.chat.with': { title: 'chat.one', show: (nav) => <ChatWith nav={nav} /> },
  'profile.assist': { title: 'assist.name', show: (nav) => <Assist nav={nav} /> },
  'settings.leave': { title: 'leave.title', show: (nav) => <Leave nav={nav} /> },
  'settings.my-data': { title: 'leave.download.title', show: () => <MyData /> },
  'profile.support': { title: 'support.name', show: (nav) => <Support nav={nav} /> },
  'profile.support.write': { title: 'support.write', show: (nav) => <SupportWrite nav={nav} /> },
  'profile.support.case': { title: 'support.case', show: (nav) => <SupportCase nav={nav} /> },
  'profile.help': { title: 'support.centre', show: (nav) => <HelpCentre nav={nav} /> },
  'profile.letter': { title: 'letter.title', show: (nav) => <Letter nav={nav} /> },
};
