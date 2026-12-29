/** Plain labels for the reviewer's outcome choices; one per outcome in registers/safety.v1.json. */
export const OUTCOME_LABEL: Record<string, string> = {
  'no-breach': 'No breach',
  reminder: 'Reminder',
  warning: 'Warning for 7 days',
  'content-removed': 'Remove the content',
  limit: 'Limit for 7 days',
  suspension: 'Suspend for 30 days',
  removal: 'Remove the account',
};

const FROM_WORDS: Record<string, string> = { post: 'a video', exchange: 'a YuhShi' };
/** What the report is about and, when it came from content, where: its creator, or someone else taking part. */
export function aboutWords(item: { subjectKind: string; from?: { kind: string; id: string } | null }): string {
  const about = item.subjectKind === 'person' ? 'About a person' : item.subjectKind === 'post' ? 'About a video' : `About a ${item.subjectKind}`;
  if (!item.from) return about;
  const where = FROM_WORDS[item.from.kind] ?? `a ${item.from.kind}`;
  if (item.subjectKind === item.from.kind) return `${about} and its creator`;
  return `${about} taking part in ${where}`;
}
