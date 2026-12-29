/** The app screens of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { part } from '../part';
import { lazy } from 'react';
import type { LaneScreens } from './index';

const Chat = part(() => import('../screens/Chat').then((m) => m.Chat));
const ChatWith = part(() => import('../screens/Chat').then((m) => m.ChatWith));
const Assist = part(() => import('../screens/Assist').then((m) => m.Assist));

const Letter = part(() => import('../screens/Letter').then((m) => m.Letter));

const Leave = part(() => import('../screens/Leave').then((m) => m.Leave));
const MyData = part(() => import('../screens/Leave').then((m) => m.MyData));
const sup = (name: 'Support' | 'SupportWrite' | 'SupportCase' | 'HelpCentre') => part(() => import('../screens/Support').then((m) => m[name]));
const Support = sup('Support');
const SupportWrite = sup('SupportWrite');
const SupportCase = sup('SupportCase');
const HelpCentre = sup('HelpCentre');

const KeepUpNews = part(() => import('../screens/KeepUpNews').then((m) => m.KeepUpNews));
const KeepUpsAll = part(() => import('../screens/KeepUpsAll').then((m) => m.KeepUpsAll));
const Emails = part(() => import('../screens/Emails').then((m) => m.Emails));
const Permissions = part(() => import('../screens/Permissions').then((m) => m.Permissions));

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
