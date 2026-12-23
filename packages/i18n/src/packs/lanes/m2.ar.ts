import type { m2En } from './m2.en';

/** Arabic words of build session M2: every key of ./m2.en.ts, and the extra plural forms Arabic needs. Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m2Ar: Readonly<Record<keyof typeof m2En, string>> & Readonly<Record<string, string>> = {};
