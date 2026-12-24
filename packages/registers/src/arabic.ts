// Arabic words as people write them (YuhAssist; build session M1): "the", "and", "for" and "my" are joined to the word,
// and one root is written in several ways ("أسجل الخروج", "تسجيل الخروج"). Words are compared whole, never from the middle.
// Every word given here is folded already (`foldForSearch`: no marks, no hamza on its letter).

const ARABIC = /^[\u0621-\u064a]+$/;
const LONG = 3;
const strip = (x: string, start: RegExp) => { const y = x.replace(start, ''); return y !== x && y.length >= LONG ? y : null; };

/** The word itself: the end written one way, without "the". */
function base(word: string): string {
  const x = word.replace(/ة$/, 'ه').replace(/ى$/, 'ي');
  return strip(x, /^ال/) ?? x;
}

/** What a written word can be, once "and", "for", "with", "the" and "my", "your", "our" are taken off. */
function readings(word: string): Set<string> {
  const x = word.replace(/ة$/, 'ه').replace(/ى$/, 'ي');
  const starts = [x, base(x)];
  for (const p of [/^[وف]?[بكل]?ال/, /^[وف]?لل/, /^[وفبكل]/, /^[وف][بكل]/]) {
    const y = strip(x, p);
    if (y) starts.push(y);
  }
  const out = new Set(starts);
  for (const s of starts) {
    const y = s.replace(/(ي|ك|ه|ها|نا|كم|هم)$/, '');
    // "صورتي" is "صورة" and "my"; "أصدقائي" is "أصدقاء" and "my".
    if (y !== s && y.length >= LONG) out.add(y).add(y.replace(/ت$/, 'ه')).add(y.replace(/[يو]$/, 'ء'));
  }
  return out;
}

/** The letters that carry the meaning: "تسجيل", "أسجل" and "سجل" are all سجل. Null when too few are left to be sure. */
function root(word: string): string | null {
  const x = base(word).replace(/ه$/, '');
  const y = (x.length > LONG ? x.replace(/^[اتني]/, '') : x).replace(/[اويء]/g, '');
  return y.length >= LONG ? y : null;
}

/**
 * Whether one written word is the word looked for. By the root only inside a phrase (`inPhrase`), where the words round it
 * make it sure: alone, "كتاب" (book) and "كتابة" (writing) would be the same.
 */
export function sameArabicWord(written: string, looked: string, inPhrase: boolean): boolean {
  if (written === looked) return true;
  if (!ARABIC.test(written) || !ARABIC.test(looked)) return false;
  const all = readings(written);
  if (all.has(base(looked))) return true;
  if (!inPhrase) return false;
  const r = root(looked);
  return !!r && [...all].some((x) => root(x) === r);
}
/** Whether folded words, one space between them, hold a phrase as whole words in the same order. */
export function standsIn(text: string, phrase: string): boolean {
  if (` ${text} `.includes(` ${phrase} `)) return true;
  if (!/[\u0621-\u064a]/.test(phrase)) return false;
  const t = text.split(' ');
  const p = phrase.split(' ');
  for (let i = 0; i + p.length <= t.length; i++) if (p.every((x, j) => sameArabicWord(t[i + j]!, x, p.length > 1))) return true;
  return false;
}
