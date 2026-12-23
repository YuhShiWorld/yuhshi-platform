/**
 * Database changes of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.
 * Ids: 'm1_001_what_it_does', 'm1_002_…', in order. A change here may use tables from ../migrations.ts, never
 * another session's. Never edit one that has been merged: add a new one.
 */
export const m1Migrations: Array<{ id: string; sql: string }> = [];
