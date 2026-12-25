/** The app screens of NOTICE (claude/patches/build-brief-2026-12-25-notice.md). */
import { lazy } from 'react';
import type { LaneScreens } from './index';

const Sounds = lazy(() => import('../screens/Sounds').then((m) => ({ default: m.Sounds })));

export const noticeScreens: LaneScreens = {
  'settings.sounds': { title: 'tones.title', show: () => <Sounds /> },
};
