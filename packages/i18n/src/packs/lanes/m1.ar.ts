import type { m1En } from './m1.en';

/** Arabic words of build session M1: every key of ./m1.en.ts, and the extra plural forms Arabic needs. Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m1Ar: Readonly<Record<keyof typeof m1En, string>> & Readonly<Record<string, string>> = {};
