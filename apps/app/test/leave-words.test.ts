/** The reasons staff read in the Console are the words people chose from (registers/leave.v1.json). */
import { expect, it } from 'vitest';
import { words } from '@yuhshi/i18n';
import { leave } from '@yuhshi/registers/leave';

it('says the reasons for leaving in the same words to staff', () => {
  for (const id of leave.reasons.ids) expect((leave.reasons.words as Record<string, string>)[id], id).toBe(words('en').t(`leave.why.${id}` as never));
  expect(Object.keys(leave.reasons.words).sort()).toEqual([...leave.reasons.ids].sort());
});
