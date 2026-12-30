/** The app screens of NOTICE (claude/patches/build-brief-2026-12-25-notice.md). */
import { part } from '../part';
import type { LaneScreens } from './index';

const NewPhone = part('NewPhone.NewPhone', () => import('../screens/NewPhone').then((m) => m.NewPhone));
const Sounds = part('Sounds.Sounds', () => import('../screens/Sounds').then((m) => m.Sounds));
const ThisDevice = part('ThisDevice.ThisDevice', () => import('../screens/ThisDevice').then((m) => m.ThisDevice));

export const noticeScreens: LaneScreens = {
  'settings.sounds': { title: 'tones.title', show: () => <Sounds /> },
  'settings.new-phone': { title: 'newPhone.title', show: (nav) => <NewPhone nav={nav} /> },
  'settings.this-device': { title: 'here.title', show: (nav) => <ThisDevice nav={nav} /> },
};
