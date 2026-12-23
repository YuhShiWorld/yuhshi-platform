import type { m2En } from './m2.en';

/** Arabic words of build session M2: every key of ./m2.en.ts, and the extra plural forms Arabic needs. Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m2Ar: Readonly<Record<keyof typeof m2En, string>> & Readonly<Record<string, string>> = {
  // YuhDrop: the drop card
  "drops.card.open": "يفتح YuhDrop",
  "drops.card.loading": "جارٍ تحميل YuhDrop",
  "drops.card.withdrawn": "تم سحب YuhDrop هذا",
  "drops.card.unavailable": "YuhDrop هذا غير متاح",
  "drops.card.problem": "تعذّر التحميل · أعد المحاولة",
  "drops.card.offline": "أنت غير متصل · أعد المحاولة",
};
