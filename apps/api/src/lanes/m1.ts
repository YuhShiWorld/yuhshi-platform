/** The server modules and timed jobs of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import { chatModule, sweepChatVersions } from '../modules/chat';
import { chatSignsModule } from '../modules/chat-signs';
import { letterModule, makeDayEdition, sendLetters } from '../modules/letter';
import { emailsModule } from '../modules/emails';
import { leaveModule } from '../modules/leave';
import { sweepLeaving } from '../leave/delete';
import { sweepDownloads } from '../leave/download';
import { supportModule, sweepSupport } from '../modules/support';
import { assignSupport, supportLiveModule } from '../modules/support-live';
import { supportRoutingModule } from '../modules/support-routing';
import { importantLiveModule } from '../modules/important-live';
import { noticeActionsModule, sendReminders } from '../modules/notice-actions';
import { keepUpNewsModule, sendRoundUps, tellEvents, tellKeepUps } from '../modules/keep-up-news';
import { keepUpThingsModule, noteThings, sweepThings } from '../modules/keep-up-things';
import { pushModule, sendAlerts } from '../modules/push';
import { searchModule, sweepSearch } from '../modules/search';
import { yarnRepliesModule } from '../modules/yarn-replies';
import { findPost, sendDated, sendMonthly, sendSummaries } from '../post/finders';
import { sendWaiting, sweepPost } from '../post/send';
import type { Lane } from './index';

export const m1: Lane = {
  modules: [chatModule, chatSignsModule, yarnRepliesModule, letterModule, leaveModule, supportLiveModule, supportRoutingModule, supportModule, searchModule, keepUpNewsModule, keepUpThingsModule, pushModule, noticeActionsModule, importantLiveModule, emailsModule],
  jobs: [{ name: 'chat-versions', every: 24 * 60 * 60 * 1000, run: sweepChatVersions }, { name: 'yuhletter-day', every: 60 * 60 * 1000, run: makeDayEdition }, { name: 'yuhletter', every: 60 * 60 * 1000, run: sendLetters }, { name: 'leaving', every: 10 * 60 * 1000, run: sweepLeaving }, { name: 'account-downloads', every: 60 * 1000, run: sweepDownloads }, { name: 'support-assign', every: 5 * 1000, run: assignSupport }, { name: 'support', every: 5 * 60 * 1000, run: sweepSupport }, { name: 'search', every: 60 * 1000, run: sweepSearch }, { name: 'keep-up-news', every: 60 * 1000, run: tellKeepUps }, { name: 'event-alerts', every: 60 * 1000, run: tellEvents }, { name: 'round-ups', every: 5 * 60 * 1000, run: sendRoundUps }, { name: 'keep-up-noted', every: 5 * 60 * 1000, run: noteThings }, { name: 'keep-up-things', every: 24 * 60 * 60 * 1000, run: sweepThings }, { name: 'reminders', every: 60 * 1000, run: sendReminders }, { name: 'alerts', every: 5 * 1000, run: sendAlerts }, { name: 'emails', every: 60 * 1000, run: findPost }, { name: 'emails-waiting', every: 60 * 1000, run: sendWaiting }, { name: 'email-summaries', every: 15 * 60 * 1000, run: sendSummaries }, { name: 'email-months', every: 60 * 60 * 1000, run: sendMonthly }, { name: 'email-dates', every: 60 * 60 * 1000, run: sendDated }, { name: 'emails-kept', every: 24 * 60 * 60 * 1000, run: sweepPost }],
};
