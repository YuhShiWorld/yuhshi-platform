/**
 * The build sessions' screens (claude/build-split-m1-m5.md): each session lists its own, by screen id from
 * registers/navigation.v1.json, so Shell never changes for them. A lane's screen takes the place of Shell's own, so
 * YuhMarket's real screen replaces the one that says it opens soon.
 */
import type { ReactNode } from 'react';
import type { WordKey } from '@yuhshi/i18n';
import type { Navigate } from '../screens/Shell';
import { m1 } from './m1';
import { m2 } from './m2';
import { m3 } from './m3';
import { m4 } from './m4';
import { m5 } from './m5';
import { noticeScreens } from './notice';

export type LaneScreens = Record<string, { title: WordKey; show: (nav: Navigate) => ReactNode }>;

export const laneScreens: LaneScreens = { ...m1, ...m2, ...m3, ...m4, ...m5, ...noticeScreens };

export const laneTitles: Record<string, WordKey> = Object.fromEntries(Object.entries(laneScreens).map(([id, s]) => [id, s.title]));
