/** What a button needs before it may go ahead, in the reader's words (rule "ready-to-send"; `needs` on `Button`). */
import type { NeedLine } from '@yuhshi/ui';
import type { Words } from '@yuhshi/i18n';

/** Something that only works with a connection: said when it is tapped, and what was typed stays. */
export const online = (w: Words, offline: boolean): NeedLine | false => offline && { say: w.t('need.online'), tone: 'attention' };
