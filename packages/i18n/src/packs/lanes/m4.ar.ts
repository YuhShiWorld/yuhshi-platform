import type { m4En } from './m4.en';

/** Arabic words of build session M4: every key of ./m4.en.ts, and the extra plural forms Arabic needs. Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m4Ar: Readonly<Record<keyof typeof m4En, string>> & Readonly<Record<string, string>> = {};
