/** The server modules and timed jobs of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import { chatModule, sweepChatVersions } from '../modules/chat';
import { chatSignsModule } from '../modules/chat-signs';
import { letterModule, sendLetters } from '../modules/letter';
import { leaveModule } from '../modules/leave';
import { sweepLeaving } from '../leave/delete';
import { sweepDownloads } from '../leave/download';
import { supportModule, sweepSupport } from '../modules/support';
import { searchModule, sweepSearch } from '../modules/search';
import { yarnRepliesModule } from '../modules/yarn-replies';
import type { Lane } from './index';

export const m1: Lane = {
  modules: [chatModule, chatSignsModule, yarnRepliesModule, letterModule, leaveModule, supportModule, searchModule],
  jobs: [{ name: 'chat-versions', every: 24 * 60 * 60 * 1000, run: sweepChatVersions }, { name: 'yuhletter', every: 60 * 60 * 1000, run: sendLetters }, { name: 'leaving', every: 10 * 60 * 1000, run: sweepLeaving }, { name: 'account-downloads', every: 60 * 1000, run: sweepDownloads }, { name: 'support', every: 5 * 60 * 1000, run: sweepSupport }, { name: 'search', every: 60 * 1000, run: sweepSearch }],
};
