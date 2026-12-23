import type { m5En } from './m5.en';

/** Arabic words of build session M5: every key of ./m5.en.ts, and the extra plural forms Arabic needs. Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m5Ar: Readonly<Record<keyof typeof m5En, string>> & Readonly<Record<string, string>> = {};
