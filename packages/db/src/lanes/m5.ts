/**
 * Database changes of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.
 * Ids: 'm5_001_what_it_does', 'm5_002_…', in order. A change here may use tables from ../migrations.ts, never
 * another session's. Never edit one that has been merged: add a new one.
 */
export const m5Migrations: Array<{ id: string; sql: string }> = [];
