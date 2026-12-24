import { describe, expect, it } from 'vitest';
import { assistFind, assistPosts, callTip } from '../src/assist';
import { keepRequest } from '../src/assist-keep';
import { m1Ar } from '../../i18n/src/packs/lanes/m1.ar';

const ar = (k: string) => (m1Ar as Record<string, string>)[k] ?? '';
const best = (q: string) => assistFind(q, ar)[0]?.id ?? null;

/** Everyday ways of asking, as people type them: joined words, verbs, no marks. */
const ASKED: Record<string, string[]> = {
  signOut: ['كيف أسجل الخروج', 'كيف اسجل خروج', 'أريد تسجيل خروجي من هذا الهاتف', 'كيف أخرج من حسابي'],
  language: ['كيف أغير اللغة؟', 'اريد تغيير لغتي', 'كيف أضع التطبيق باللغة العربية', 'غير اللغه'],
  security: ['نسيت كلمة السر', 'كيف أغير كلمة مروري', 'تم اختراق حسابي'],
  picture: ['كيف أغير صورتي', 'أريد تغيير الصورة', 'كيف أضع صورة لي'],
  username: ['كيف أغير اسم المستخدم'],
  names: ['كيف أغير اسمي'],
  notifications: ['كيف أوقف الإشعارات', 'لا أريد إشعارات بالليل', 'التنبيهات لا تصل'],
  display: ['كيف أجعل الشاشة داكنة', 'الوضع الداكن', 'أريد تكبير النص'],
  block: ['كيف أحظر شخصًا', 'أريد إلغاء الحظر عن صديق', 'حظرت شخصا بالخطأ'],
  report: ['كيف أبلغ عن شخص', 'أريد الإبلاغ عن فيديو', 'هذا الحساب محتال'],
  safety: ['شخص يهددني في الدردشة', 'أنا خائفة', 'هددني شخص', 'يبتزونني بصوري', 'أريد أن أقتل نفسي', 'لا أريد أن أعيش', 'أفكر في الانتحار', 'صديقي في خطر'],
  storage: ['الذاكرة ممتلئة', 'كيف أمسح التنزيلات'],
  video: ['الفيديو بطيء جدًا', 'كيف أوفر البيانات'],
  editMessage: ['كيف أعدل رسالة أرسلتها', 'كيف أحذف رسالتي', 'أريد حذف الرسالة'],
  chat: ['كيف أكتب لصديقي', 'كيف أرسل رسالة'],
  keepUp: ['كيف أتابع شخصًا', 'أريد متابعة أمينة', 'أين أصدقائي'],
  myVideos: ['كيف أحذف الفيديو', 'أين فيديوهاتي', 'كيف أعدل فيديو نشرته'],
  leave: ['كيف أحذف حسابي', 'أريد حذف الحساب', 'أريد إغلاق حسابي', 'كيف ألغي حسابي'],
  data: ['كيف أنزل بياناتي', 'أريد نسخة من بياناتي'],
  wallet: ['أين رصيدي', 'كيف أرسل هدية'],
  rights: ['سرق شخص عملي', 'شخص يستخدم عملي'],
  events: ['كيف أنشئ فعالية'],
  spaces: ['كيف أنضم إلى مجموعة'],
  ageCheck: ['كيف أتحقق من عمري'],
  letter: ['كيف ألغي الاشتراك في النشرة'],
  support: ['أريد التحدث مع شخص', 'كيف أتواصل معكم'],
};

describe('YuhAssist in Arabic', () => {
  for (const [id, asked] of Object.entries(ASKED)) for (const q of asked) it(`${id}: ${q}`, () => expect(best(q)).toBe(id));
  it('still says nothing when it has no answer, and never matches the middle of a word', () => {
    for (const q of ['ما حالة الطقس يوم الجمعة', 'من فاز في الانتخابات', 'أحب القهوة في الصباح', 'كم الساعة الآن', 'قرأت كتابًا جميلًا', 'والدي في البيت', 'أكره عملي', '؟؟؟']) expect(best(q), q).toBeNull();
  });
  it('reads joined words in blog posts, call tips and somebody’s alerts too', () => {
    const posts = [{ title: 'المشغل العائم', summary: 'واصل المشاهدة.' }];
    expect(assistPosts('كيف أستخدم مشغل عائم', 'كيف, أستخدم', posts)).toEqual(posts);
    // A sensitive word keeps YuhAssist silent, joined or not.
    expect(callTip(['نطبخ الأرز في المطبخ', 'وصفة جدتي'], new Set(), ar)?.topic).toBe('food');
    expect(callTip(['نطبخ الأرز في المطبخ', 'وصفة جدتي', 'كانت في المستشفى'], new Set(), ar)).toBeNull();
    const people = [{ id: 4, n: 'أمل' }];
    expect(keepRequest('أريد الإشعارات من أمل كل أسبوع', people, (p) => [p.n], ar)).toEqual({ person: people[0], preset: 'weekly' });
  });
});
