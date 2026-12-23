/**
 * Database changes of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.
 * Ids: 'm4_001_what_it_does', 'm4_002_…', in order. A change here may use tables from ../migrations.ts, never
 * another session's. Never edit one that has been merged: add a new one.
 */
export const m4Migrations: Array<{ id: string; sql: string }> = [
  {
    // The pictures of a report could only name a YuhHop or YuhGo call (a rule left from the first version), so a report
    // with pictures from a YuhEvent, a YuhSpace room, a G-YuhGo or a YuhPub failed and was lost. The report itself
    // says what was reported; the pictures only need to belong to it.
    id: 'm4_000_report_evidence',
    sql: 'ALTER TABLE now_evidence DROP CONSTRAINT IF EXISTS now_evidence_call_id_fkey;',
  },
];
