/** The Console tabs of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
import type { LaneTab } from './index';
import { LetterView } from '../LetterView';

export const m1: LaneTab[] = [{ id: 'm1-letter', label: 'YuhLetter', role: 'blog', area: 'Content', show: (announce) => <LetterView announce={announce} /> }];
