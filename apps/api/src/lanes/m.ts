/** The server modules and timed jobs of M, the master session, that stand on several sessions' work. */
import { status } from '@yuhshi/registers/status';
import { lookAtStatus, statusModule } from '../modules/status';
import { tellSearchEngines } from '../search-news';
import { sweepYuhcheck, yuhcheckModule } from '../modules/yuhcheck';
import type { Lane } from './index';
import { tellOpenings, worldDaysModule } from '../modules/world-days';
import { voicesModule } from '../modules/voices';
import { maintenanceModule } from '../modules/maintenance';
import { countSafetyDays, transparencyModule } from '../modules/transparency';
import { exhibitionsModule } from '../modules/exhibitions';
import { quiltModule } from '../modules/quilt';
import { askWelcomers, welcomeCircleModule } from '../modules/welcome-circle';

export const m: Lane = {
  modules: [worldDaysModule, voicesModule, quiltModule, welcomeCircleModule, yuhcheckModule, statusModule, maintenanceModule, transparencyModule, exhibitionsModule],
  jobs: [
    { name: 'openings', every: 60 * 60_000, run: async (ctx) => void (await tellOpenings(ctx)) },
    { name: 'welcome-circle', every: 60 * 60_000, run: askWelcomers },
    { name: 'yuhcheck', every: 60 * 60_000, run: sweepYuhcheck },
    { name: 'status', every: status.looks.everySeconds * 1000, run: lookAtStatus },
    { name: 'safety-days', every: 60 * 60_000, run: countSafetyDays },
    { name: 'search-news', every: 60 * 60_000, run: async (ctx) => void (await tellSearchEngines(ctx)) },
  ],
};
