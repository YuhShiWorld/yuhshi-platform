/** The server work of NOTICE (claude/patches/build-brief-2026-12-25-notice.md): calls that ring on closed devices, and new sign-ins. */
import { tellWorksAgain } from '../cause';
import { alarmsModule, followAlarms, ringAlarms } from '../modules/alarms';
import { comingModule } from '../modules/coming';
import { kindlyModule } from '../modules/kindly';
import { sendAnswers } from '../modules/chat';
import { forgetBrought, newPhoneModule } from '../modules/new-phone';
import { quietHourModule } from '../modules/quiet-hour';
import { closeElsewhere } from '../modules/push';
import { sendRings, sweepRings, tellSignIns } from '../modules/ring';
import { sendCallBacks } from '../modules/now';
import type { Lane } from './index';

export const noticeLane: Lane = {
  modules: [alarmsModule, comingModule, kindlyModule, newPhoneModule, quietHourModule],
  jobs: [
    { name: 'ready-answers', every: 1000, run: sendAnswers },
    { name: 'close-elsewhere', every: 3000, run: closeElsewhere },
    { name: 'rings', every: 1000, run: sendRings },
    { name: 'alarms', every: 5000, run: ringAlarms },
    { name: 'alarms-follow', every: 5 * 60_000, run: followAlarms },
    { name: 'call-backs', every: 15_000, run: sendCallBacks },
    { name: 'new-sign-ins', every: 15_000, run: tellSignIns },
    { name: 'works-again', every: 30_000, run: tellWorksAgain },
    { name: 'new-phone-forget', every: 60_000, run: forgetBrought },
    { name: 'rings-kept', every: 60 * 60_000, run: sweepRings },
  ],
};
