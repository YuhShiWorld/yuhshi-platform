/** The server modules and timed jobs of M, the master session, that stand on several sessions' work. */
import { sweepYuhcheck, yuhcheckModule } from '../modules/yuhcheck';
import type { Lane } from './index';

export const m: Lane = {
  modules: [yuhcheckModule],
  jobs: [{ name: 'yuhcheck', every: 60 * 60_000, run: sweepYuhcheck }],
};
