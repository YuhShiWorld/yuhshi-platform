/**
 * The build sessions' Console tabs (claude/build-split-m1-m5.md): each session lists its own, so Console.tsx never
 * changes for them.
 */
import type { ReactNode } from 'react';
import type { Role } from '../Console';
import { ExhibitionsTab, FirstMeetingsTab, MaintenanceTab, StatusTab, TransparencyTab, TwinDaysTab, WelcomeCircleTab, YuhCheckTab } from './m';
import { m1 } from './m1';
import { m2 } from './m2';
import { m3 } from './m3';
import { m4 } from './m4';
import { m5 } from './m5';

export interface LaneTab {
  /** Starts with the session's name, for example 'm3-listings'. */
  id: `m${number}-${string}` | `m-${string}`;
  label: string;
  role: Role;
  area: string;
  show: (announce: (words: string) => void) => ReactNode;
}

export const laneTabs: readonly LaneTab[] = [...m1, ...m2, ...m3, ...m4, ...m5, ExhibitionsTab, FirstMeetingsTab, MaintenanceTab, StatusTab, TransparencyTab, TwinDaysTab, WelcomeCircleTab, YuhCheckTab];
