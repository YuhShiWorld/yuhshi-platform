/** The Console tabs of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { LaneTab } from './index';
import { EmailsView } from '../EmailsView';
import { LetterView } from '../LetterView';
import { SupportView } from '../SupportView';

export const m1: LaneTab[] = [
  { id: 'm1-letter', label: 'YuhLetter', role: 'blog', area: 'Content', show: (announce) => <LetterView announce={announce} /> },
  { id: 'm1-emails', label: 'Emails', role: 'connections', area: 'Connections', show: (announce) => <EmailsView announce={announce} /> },
  // The role becomes "support" once Console.tsx has it (registers/support.v1.json waitsFor.role).
  { id: 'm1-support', label: 'YuhSupport', role: 'feedback', area: 'Feedback', show: (announce) => <SupportView announce={announce} /> },
];
