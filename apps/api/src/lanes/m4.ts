/** The server modules and timed jobs of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { Lane } from './index';
import { sweepLearnSales } from '../learn-sales';
import { sweepSwapGames } from '../swap-games';
import { sweepTurnWings } from '../turn-wings';
import { groupsModule, sweepGroups } from '../modules/groups';
import { duetsModule, sweepDuets } from '../modules/duets';
import { lensesModule } from '../modules/lenses';
import { exploreModule, sweepExploreReminders } from '../modules/explore';
import { kinTalkModule } from '../modules/kin-talk';
import { learnModule } from '../modules/learn';
import { learnPublicModule } from '../modules/learn-public';
import { liveClassesModule, sweepClassReminders } from '../modules/live-classes';
import { invitesModule, sweepInvites } from '../modules/invites';
import { sharedLinksModule } from '../modules/shared-links';
import { liveMomentsModule, sweepLiveMoments } from '../modules/live-moments';
import { sweepYuhshiDay, yuhshiDayModule } from '../modules/yuhshi-day';

export const m4: Lane = { modules: [learnModule, learnPublicModule, liveClassesModule, exploreModule, yuhshiDayModule, invitesModule, groupsModule, liveMomentsModule, duetsModule, lensesModule, kinTalkModule, sharedLinksModule], jobs: [{ name: 'explore-reminders', every: 60_000, run: sweepExploreReminders }, { name: 'class-reminders', every: 60_000, run: sweepClassReminders }, { name: 'learn-sales', every: 60_000, run: sweepLearnSales }, { name: 'yuhshi-day', every: 60_000, run: sweepYuhshiDay }, { name: 'invites', every: 60_000, run: sweepInvites }, { name: 'swap-games', every: 3_600_000, run: sweepSwapGames }, { name: 'turn-wings', every: 3_600_000, run: sweepTurnWings }, { name: 'groups', every: 60_000, run: sweepGroups }, { name: 'live-moments', every: 3_600_000, run: sweepLiveMoments }, { name: 'duets', every: 60_000, run: sweepDuets }] };
