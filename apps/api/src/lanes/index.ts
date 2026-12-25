/**
 * The build sessions' server modules (claude/build-split-m1-m5.md): each session lists its own in its own file, so
 * server.ts and main.ts never change for them.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { AppContext } from '../server';
import { m } from './m';
import { m1 } from './m1';
import { m2 } from './m2';
import { m3 } from './m3';
import { m4 } from './m4';
import { m5 } from './m5';
import { noticeLane } from './notice';

export interface Lane {
  modules: Array<(ctx: AppContext) => FastifyPluginAsync>;
  /** Work done by the clock: `every` in milliseconds. Tests call `run` themselves. */
  jobs: Array<{ name: string; every: number; run: (ctx: AppContext) => Promise<unknown> }>;
}

export const lanes: readonly Lane[] = [m1, m2, m3, m4, m5, m, noticeLane];
