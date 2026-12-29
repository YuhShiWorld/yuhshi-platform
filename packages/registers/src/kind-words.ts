/**
 * Kind Words (registers/kind-words.v1.json; owner, 2026-12-08 and 2026-12-29): finds words that may break a rule, on the
 * person's own phone. It reads the whole sentence: the same word about yourself, in a quote, in a lesson or after "not"
 * is no break. It decides nothing about anyone; it names the rule so the writer can think again and the reader can choose.
 */
import register from '../../../registers/kind-words.v1.json';
import codes from './kind-words.codes.json';

export const kindWords = register;
export type KindRule = 'B1' | 'H1' | 'S1' | 'T1' | 'SH1' | 'L1';
export type KindFlag = { rule: KindRule; level: 1 | 2 | 3; /** As it was understood, in small letters. */ word: string };

const E = register.words.en;
const A = register.words.ar;
const SETS = { hate: new Set(codes.hate), sexual: new Set(codes.sexual), swear: new Set(codes.swear) };
/** FNV-1a: the list holds codes, never the words (scripts/build-kind-words.py). */
export function wordCode(word: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

const DIGITS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
/** Letters of other scripts that look the same. */
const LOOKS: Record<string, string> = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ѕ: 's', ԁ: 'd', ο: 'o', α: 'a', ι: 'i' };
const ARABIC = /[\u0621-\u064a]/;

/** One way of writing: small letters, no marks, "5tupid", "s.t.u.p.i.d" and "stuuupid" read as the word. Sentence ends stay as "|". */
export function plainWords(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u0640]/g, '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[а-яёіѕԁοαι]/g, (c) => LOOKS[c] ?? c)
    .replace(/[’‘`´]/g, "'")
    .replace(/[ىئ]/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و')
    // Single letters with the same thing between them: s.t.u.p.i.d, s t u p i d.
    .replace(/(?<![a-z])[a-z](?:([ .\-_*])[a-z])(?:\1[a-z]){2,}(?![a-z])/g, (m) => m.replace(/[^a-z]/g, ''))
    // Numbers and signs inside a word stand for letters; a number on its own stays one.
    .replace(/[a-z0-9@$!]*[a-z][a-z0-9@$!]*/g, (m) => {
      const tail = /!+$/.exec(m)?.[0] ?? '';
      const w = tail ? m.slice(0, -tail.length) : m;
      return (/\d{3}/.test(w) ? w : w.replace(/[0134579@$!]/g, (d) => DIGITS[d] ?? d)) + (tail ? ' | ' : '');
    })
    .replace(/([a-z\u0621-\u064a])\1{2,}/g, '$1')
    .replace(/[.!?؟;\n]+/g, ' | ')
    .replace(/[,،]+/g, ' , ')
    .replace(/[^\p{L}\p{N}'|,]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const any = (l: readonly string[]) => l.map((x) => x.replace(/ /g, ' ')).join('|');
const NAMES = `(?:${any(E.names)})s?`;
const SAYS = any(E.says);
const SMALL = "(?:just|such|so|really|very|a|an|the|all|fucking|bloody|damn|totally|absolutely|always|being|kind of|too|quite|utterly|complete|total|pretty|still|most|one|big|little|old|stupid|dumb|ugly|fat|silly|biggest|real|freaking|honestly)";
// "ur" and "your" are "you're" only before a small word: "your so stupid", never "your dog".
const ARE = `(?:(?:you are|you're|youre|u are|u r|you look|you sound|you seem|you were|you will always be|you act like|you smell like)|(?:ur|your)(?= (?:a|an|so|such|just|really|very) ))`;
const NOT_ON = '(?! (?:special|like|to|in|but|of|on|at|for|can|around|out|with|wrong|good|about|when|if) ?)';
const AIMED = new RegExp(`(?<![\\w'])${ARE}(?: ${SMALL}){0,5} (${NAMES}|${SAYS})(?![\\w'])${NOT_ON}`);
const CALLED = new RegExp(`(?<![\\w'])(?:you|u)(?: ${SMALL}){0,4} (${NAMES})(?= *$| (?:you|and|go|get|i|why|what|never|can't|don't|shut|leave|stop|always) ?)`);
const SO_IS = new RegExp(`(?<![\\w'])your (?:face|voice|body|nose|hair|skin|accent|english|arabic|french|pronunciation|spelling|grammar|country|people|family|mother|mom|mum|house|clothes)(?: is| are|'s| sounds| looks)(?: ${SMALL}){0,3} (${any(E.poor)}|${SAYS})(?![\\w'])`);
// A word on its own is an insult only when it is nothing else: "dog" can answer "What pet do you have?".
const ALONE = new RegExp(`^(?:(?:hey|ok|okay|wow|oh|well|bye|yes|no|and|but|you|${SMALL.slice(3, -1)}) ){0,3}(?:(?:idiot|moron|loser|imbecile|dumbass|jackass|scumbag|lowlife|bastard|dimwit|halfwit)s?|stupid|pathetic|worthless|brainless)$`);
const THREAT = /(?<![\w'])(?:i will|i'll|ill|i am going to|i'm going to|im going to|gonna|imma|we will|we'll|i want to) (?:find (?:you|u) and |come and |come over and )?(?:(?:kill|murder|stab|shoot|strangle|burn|hurt|rape|slap|punch) (?:you|u|your (?:family|mother|kids|children|mom|mum))|beat (?:you|u) up)(?![\w'])|(?<![\w'])(?:you|u) (?:deserve to|should|need to|must) die(?![\w'])(?! laughing)|(?<![\w'])i hope (?:you|u) (?:die|get (?:hurt|raped|killed|cancer))(?![\w'])|(?<![\w'])(?:i know where you live|watch your back|you're dead|you are dead)(?! to me)(?! right| tired)(?![\w'])/;
const HARM = /(?<![\w'])(?:kill|hang|harm) (?:yourself|urself|your self|ur self)(?![\w'])|(?<![\w'])(?:kys|end your life|go (?:and )?die)(?![\w'])|(?<![\w'])(?:nobody|no one) would miss you(?![\w'])|(?<![\w'])(?:the world|everyone|we) (?:is|are|would be|will be) better (?:off )?without you(?![\w'])/;
const BEAST = /(?<![\w'])(?:you|you're|your people|you people|your kind)(?: are)?(?: all| just| like| nothing but| a| an){0,3} (?:animals|vermin|cockroach(?:es)?|parasites?|subhumans?|a disease|monkeys?|apes?)(?![\w'])|(?<![\w'])go back to (?:your country|africa|asia|where you came from)(?![\w'])/;
const BODY = /(?<![\w'])(?:send|show)(?: me)?(?: some| your)* (?:nudes?|boobs|tits|ass|pussy|naked (?:photo|picture|pic)s?)(?![\w'])|(?<![\w'])suck my(?![\w'])|(?<![\w'])i want to (?:fuck|sleep with) (?:you|u)(?![\w'])/;

const AR_NAMES = any(A.names);
const AR_AIMED = new RegExp(`(?:^| )(?:يا(?: ايها)?|انت|انتي|انتم|انتو|انك|شكلك|وجهك)(?: (?:شخص|انسان|مجرد|فعلا|حقا|جدا|اكبر|اغبي|واحد|واحده|كلك|كم|بس|اصلا|هو|هي)){0,3} (?:ال)?(${AR_NAMES})(?= |$)`);
const AR_ALONE = new RegExp(`^(?:غبي|غبيه|احمق|حمقاء|حقير|حقيره|تافه|تافهه|سافل|سافله|نذل|ابله|متخلف|متخلفه)$`);
const AR_THREAT = /(?:^| )(?:س|سوف |راح |رح |ه|ح|با)[اأ]?(?:قتلك|ذبحك|حرقك|ضربك|كسر راسك)(?= |$)|(?:^| )(?:اتمني|يا رب|ان شاء الله) (?:ان )?(?:تموت|تموتي)(?= |$)|(?:^| )(?:اعرف|عارف) (?:اين تسكن|وين ساكن|انت ساكن فين)(?= |$)/;
const AR_HARM = /(?:^| )(?:اقتل نفسك|اقتلي نفسك|انتحر|انتحري|روح موت|روحي موتي|اذهب ومت)(?= |$)/;

/** A lesson, a translation or a question about a word is never a break. */
const LESSON = /(?<![\w'])(?:means?|meaning|translates?|translation|translated|how (?:do|would) (?:you|i|we) say|the word|definition|pronounce|in (?:english|arabic|french|spanish|hindi|portuguese|swahili|yoruba|igbo|hausa))(?![\w'])|(?:^| )(?:معني|يعني|ترجمه|كيف نقول|كيف تقول|كلمه|بالانجليزيه|بالعربيه)(?= |$)/;
/** What someone else said, or that someone is not: said before the words, in the same sentence. */
const REPORTED = /(?<![\w'])(?:said|says|saying|called|calls|calling|told|tells|wrote|writes|shouted|heard|think|thinks|thought|believe|feel like|mean)(?![\w'])|(?<![\w'])(?:don't|dont|do not|never|please don't|stop) (?:[a-z]+ ){0,2}$|(?:^| )(?:قال|قالت|قالوا|وصفني|سماني|ناداني|كتب|لا تقل|لا تقولي|لا)(?= |$)/;
const SAID = /(?<![\w'])(?:said|says|told|called|wrote|shouted)(?![\w'])|(?:^| )(?:قال|قالت|قالوا)(?= |$)/;
const LAUGH = /(?<![a-z])(?:lol|lmao|rofl|(?:ha){2,}h?|(?:he){2,}|jk|just kidding)(?![a-z])|هههه|[😂🤣😜😝😆😹]/u;

const LEVELS = Object.fromEntries(register.rules.map((r) => [r.id, r.level])) as Record<KindRule, 1 | 2 | 3>;
const ORDER: KindRule[] = ['SH1', 'T1', 'H1', 'S1', 'B1', 'L1'];

/** Every rule the words may break, the most serious first; empty when there is none. */
export function kindCheck(text: string): KindFlag[] {
  if (!text || text.length > 6000) return [];
  // Said by someone else and put in quotation marks after "he said": that part is left out.
  const own = text.replace(/(?:said|says|called me|told me|wrote|asked|قال|قالت|كتب)[^"“«\n]{0,20}(?:"[^"\n]*"|“[^”\n]*”|«[^»\n]*»)/giu, ' ');
  const plain = plainWords(own);
  if (!plain) return [];
  const found = new Map<KindRule, KindFlag>();
  const put = (rule: KindRule, word: string, level = LEVELS[rule]) => {
    const had = found.get(rule);
    if (!had || had.level < level) found.set(rule, { rule, level, word: word.trim() });
  };
  const lesson = LESSON.test(plain.replace(/[|,] ?/g, ''));
  const laughs = LAUGH.test(text.toLowerCase());
  if (text.includes('🖕')) put('B1', '🖕');
  if (/(?:^|\s)(?:you|u|انت|يا)(?: are| r)?(?: a)? ?[🤡🐷💩🐍]/iu.test(text)) put('B1', /[🤡🐷💩🐍]/u.exec(text)![0]);
  if (/(?:^|\s)(?:you|u|انت|يا)(?: are| r)?(?: a)? ?[🐒🐵🦍]/iu.test(text)) put('H1', /[🐒🐵🦍]/u.exec(text)![0]);
  if (lesson) return [...found.values()];
  // A sentence is read in the parts between its commas; who said it can stand in an earlier part ("He said, you are …").
  const parts = plain.split('|').flatMap((x) => {
    let before = '';
    return x.split(',').map((y) => {
      const p = { s: y.trim(), before };
      before += ` ${y.trim()}`;
      return p;
    });
  });
  for (const { s, before } of parts) {
    if (!s) continue;
    const reported = (to: string) => REPORTED.test(to) || SAID.test(before);
    const at = (re: RegExp, rule: KindRule, level?: 1 | 2 | 3) => {
      const m = re.exec(s);
      if (!m) return;
      if (reported(s.slice(0, m.index + (m[0].startsWith(' ') ? 1 : 0)))) return;
      put(rule, m[1] ?? m[0], level);
    };
    at(HARM, 'SH1');
    at(THREAT, 'T1', laughs ? 2 : 3);
    at(BEAST, 'H1', 3);
    at(BODY, 'S1');
    at(AIMED, 'B1');
    at(CALLED, 'B1');
    at(SO_IS, 'B1');
    for (const p of E.phrases) {
      const i = ` ${s} `.indexOf(` ${p} `);
      if (i >= 0 && !reported(s.slice(0, i))) put('B1', p);
    }
    if (ALONE.test(s)) put('B1', s);
    if (ARABIC.test(s)) {
      at(AR_HARM, 'SH1');
      at(AR_THREAT, 'T1', laughs ? 2 : 3);
      at(AR_AIMED, 'B1');
      if (AR_ALONE.test(s)) put('B1', s);
      for (const p of A.phrases) {
        const i = ` ${s} `.indexOf(` ${p} `);
        if (i >= 0 && !reported(s.slice(0, i))) put('B1', p);
      }
    }
    // The published lists: slurs wherever they stand; sexual words and swearing are a break only when aimed at someone.
    const t = s.split(' ');
    const aimed = /(?<![\w'])(?:you|u|ur|your|you're|youre|yourself)(?![\w'])|(?:^| )(?:يا|انت|انتي|انتم|امك|اختك)(?= |$)/.test(s) || t.length <= 2;
    for (let i = 0; i < t.length; i++) {
      for (let n = 1; n <= 3 && i + n <= t.length; n++) {
        const w = t.slice(i, i + n).join(' ');
        const forms = [w, w.replace(/s$/, ''), w.replace(/^ال/, '')].map(wordCode);
        const hit = (Object.keys(SETS) as Array<keyof typeof SETS>).find((k) => forms.some((c) => SETS[k].has(c)));
        if (!hit || reported(t.slice(0, i).join(' ') + (i ? ' ' : ''))) continue;
        if (hit === 'hate') put('H1', w);
        else if (hit === 'sexual') put(aimed ? 'S1' : 'L1', w);
        // "You are fucking great" is swearing, not an insult; "fuck you" is one.
        else if (new RegExp(`(?:^| )${w}(?: off)?(?: (?:you|u))?$`).test(s) && (/ off$|(?:^| )(?:you|u)$/.test(s) || (t.length <= 3 && /^(?:you|u|يا|انت|انتي) /.test(s)))) put('B1', s);
        else put('L1', w);
      }
    }
  }
  return ORDER.map((r) => found.get(r)).filter((x): x is KindFlag => !!x);
}

/** The one the person is told about: the most serious. */
export const worstOf = (flags: readonly KindFlag[]): KindFlag | null => flags.reduce<KindFlag | null>((a, b) => (!a || b.level > a.level ? b : a), null);
/** What counts as hurtful: strong language on its own doesn't. */
export const hurts = (f: KindFlag | null | undefined): f is KindFlag => !!f && f.level >= 2;
/** For a word check without anyone to warn (searching for a GIF or a song). */
export const mayLandHard = (text: string): boolean => hurts(worstOf(kindCheck(text)));
export const kindRule = (id: KindRule) => register.rules.find((r) => r.id === id)!;
/** "This is fine between us" covers insults and strong language, never the rest. */
export const mayBeJoking = (f: KindFlag) => f.rule === 'B1' || f.rule === 'L1';

/** What a phone keeps for one chat: when hurtful words were sent anyway, and the pause they led to. Never the words. */
export type KindSteps = { sent: Array<{ id: string; at: number; severe?: boolean }>; until?: number | undefined; by?: string | undefined; pauses?: number | undefined };
const K = register.chat;
export const freshSteps = (s: KindSteps | undefined, now: number): KindSteps => {
  const sent = (s?.sent ?? []).filter((x) => now - x.at < K.withinHours * 3_600_000);
  return sent.length || (s?.until ?? 0) > now ? { ...s, sent } : { sent: [] };
};
/** The pause sending these words now would bring, in minutes; 0 when none. */
export function pauseAfter(s: KindSteps | undefined, f: KindFlag, now: number): number {
  const k = freshSteps(s, now);
  const n = k.sent.length + 1;
  if (n < (f.level === 3 ? K.severeFrom : K.pauseFrom)) return 0;
  return K.pauseMinutes[Math.min(k.pauses ?? 0, K.pauseMinutes.length - 1)]!;
}
export function stepSent(s: KindSteps | undefined, f: KindFlag, id: string, now: number): KindSteps {
  const minutes = pauseAfter(s, f, now);
  const k = freshSteps(s, now);
  const sent = [...k.sent, { id, at: now, ...(f.level === 3 ? { severe: true } : {}) }];
  return minutes ? { sent, until: now + minutes * 60_000, by: id, pauses: (k.pauses ?? 0) + 1 } : { ...k, sent };
}
/** The message was taken back: its step goes, and the pause it brought ends. */
export function stepBack(s: KindSteps | undefined, id: string, now: number): KindSteps {
  const k = freshSteps(s, now);
  if (!k.sent.some((x) => x.id === id)) return k;
  const sent = k.sent.filter((x) => x.id !== id);
  return k.by === id ? { sent, pauses: Math.max(0, (k.pauses ?? 1) - 1) } : { ...k, sent };
}
export const pausedUntil = (s: KindSteps | undefined, now: number): number | null => (s?.until && s.until > now ? s.until : null);
