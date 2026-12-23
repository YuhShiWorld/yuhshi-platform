import type { m3En } from './m3.en';

/** Arabic words of build session M3: every key of ./m3.en.ts, and the extra plural forms Arabic needs. Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m3Ar: Readonly<Record<keyof typeof m3En, string>> & Readonly<Record<string, string>> = {};
