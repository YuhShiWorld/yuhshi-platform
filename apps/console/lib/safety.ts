/** Plain labels for the reviewer's outcome choices; one per outcome in registers/safety.v1.json. */
export const OUTCOME_LABEL: Record<string, string> = {
  'no-breach': 'No breach',
  reminder: 'Reminder',
  'content-removed': 'Remove the content',
  limit: 'Limit for 7 days',
  suspension: 'Suspend for 30 days',
  removal: 'Remove the account',
};
