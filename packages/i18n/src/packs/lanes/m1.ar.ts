import type { m1En } from './m1.en';

/** Arabic words of build session M1: every key of ./m1.en.ts, and the extra plural forms Arabic needs. Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m1Ar: Readonly<Record<keyof typeof m1En, string>> & Readonly<Record<string, string>> = {
  // YuhChat
  "chat.name": "YuhChat",
  "chat.withPerson": "YuhChat مع {name}",
  "chat.soon": "ستتمكنان من الكتابة هنا مع الجزء القادم من YuhChat.",
  "chat.onlyKeepUps": "YuhChat لمن يتابع كل منهم الآخر. يمكنكما الكتابة حين تتابعان بعضكما.",
};
