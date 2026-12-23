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
  'yuhcheck.checkIn': 'اطمئنان',
  'yuhcheck.stage.time-up': 'انتهى الوقت المخطط',
  'yuhcheck.choice.end-live': 'إنهاء YuhPub',
  'yuhcheck.choice.end-everyone': 'إنهاء للجميع',
  'yuhcheck.choice.block': 'حظر',
  'yuhcheck.choice.report': 'إبلاغ',
  'yuhcheck.waiting': 'في انتظار الاتصال',
  'yuhcheck.wrapRead': 'الاختتام: بقيت دقيقة واحدة.',
  'yuhcheck.wrapEnded': 'انتهى وقت الاختتام. لا شيء ينتهي من تلقاء نفسه.',
  // YuhHop's on-phone nudity check (registers/now.v1.json safety.onPhoneNudityCheck).
  "nudity.cantStart": "لا يستطيع هذا المتصفح تشغيل فحص الأمان في YuhHop، لذلك لا يمكن بدء YuhHop هنا. جرّب Chrome أو Edge أو Firefox أو Safari.",
  "nudity.blurred": "طمسنا هذه المكالمة وأوقفنا كاميرتك. أبلغ عمّا رأيته إن أردت؛ تنتهي المكالمة عند إغلاق هذا.",
  "nudity.ended": "انتهت المكالمة. طُمست الصورتان.",
};
