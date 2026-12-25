/**
 * YuhShi on basic phones (registers/basic-phone.v1.json; owner approved, 2026-12-25): the one menu that is dialled,
 * texted and read aloud. Pure: it is given the words and the facts, and says what the phone shows and what to do.
 */
import register from '../../../registers/basic-phone.v1.json';
import cultureRegister from '../../../registers/culture-notes.v1.json';

export const basicPhone = register;
const R = register;
export type BasicWant = keyof typeof R.wants;
export const BASIC_WANTS = Object.keys(R.wants) as BasicWant[];
export type Page =
  | 'main' | 'phrase' | 'say' | 'daily' | 'started' | 'adults' | 'texted' | 'calling' | 'noTexts' | 'noCalls' | 'noVoice' | 'enough'
  | 'notLinked' | 'code' | 'locked' | 'news' | 'account' | 'who' | 'stopped' | 'lost' | 'lostDone'
  | 'help' | 'report' | 'tell' | 'answer' | 'thanks' | 'language' | 'resume';
/** Where someone is in the menu. Never holds a phone code or the words of a report. */
export interface Talk { on: Page; trail: Page[]; page: number; at: number; want?: 'news' | 'account'; kind?: number; known?: boolean; bad?: boolean; odd?: boolean; case?: string; reported?: string; /** Harmless page to go back to after the line dropped. */ kept?: Talk }
export interface Facts {
  linked: boolean;
  /** Emergency number and a free line to talk, from the crisis register; none checked for this place yet. */
  help: { call: string | null; line: string | null };
  news: string[];
  who: string[];
  languages: { code: string; name: string }[];
  /** What works here: texts, calls. `voice`: which languages a call can say. */
  texts: boolean;
  calls: boolean;
  triesLeft: number;
  /** The menu is being read aloud: nothing can be typed. */
  voice?: boolean;
}
export type Do =
  | { do: 'text-phrase' } | { do: 'call'; what: 'phrase' | 'menu' } | { do: 'daily' } | { do: 'code'; code: string } | { do: 'stop' } | { do: 'lost' }
  | { do: 'report'; kind: string; words: string } | { do: 'answer'; yes: boolean } | { do: 'language'; code: string };
/** `k` without its "basic." */
export type Say = (k: string, v?: Record<string, string | number>) => string;
export type NameOf = (languageCode: string) => string;

const GSM = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/;
/** Letters a basic phone draws, and nothing invisible: typographic marks cost twice the room. */
export const plain = (t: string): string => t.replace(/[‘’ʼ]/g, "'").replace(/[“”«»]/g, '"').replace(/[–—‑]/g, '-').replace(/…/g, '...').replace(/[\u00a0\u202f]/g, ' ').replace(/[\u200b-\u200f\u2060-\u2069\u202a-\u202e]/g, '');
export const roomFor = (t: string): number => (GSM.test(t) ? R.page.plain : R.page.wide);

/** 9 and 0 are always More and Back, so a list goes 1 to 8, then 10, 11 … */
export const keyOf = (i: number): number => (i < 8 ? i + 1 : i + 2 + Math.floor((i - 8) / 90));
const indexOf = (key: string, n: number): number => (/^[1-9]\d?$/.test(key) ? Array.from({ length: n }, (_, i) => keyOf(i)).indexOf(Number(key)) : -1);

/** Pages of a screen. Each fits every network; the rest comes with More. A line too long for a page is cut at a word. */
export function fit(lines: string[], foot: string[], more: string): string[] {
  const all = [...lines, ...foot].join('\n');
  if (all.length <= roomFor(all)) return [all];
  const room = roomFor(all);
  const tail = [more, ...foot].join('\n');
  const free = room - tail.length - 1;
  const cut: string[] = [];
  for (const line of lines) {
    let rest = line;
    while (rest.length > free) {
      const at = rest.lastIndexOf(' ', free);
      cut.push(rest.slice(0, at > 0 ? at : free));
      rest = rest.slice(at > 0 ? at + 1 : free);
    }
    cut.push(rest);
  }
  const out: string[] = [];
  let cur: string[] = [];
  for (const line of cut) {
    if (cur.length && [...cur, line, tail].join('\n').length > room) {
      out.push([...cur, tail].join('\n'));
      cur = [];
    }
    cur.push(line);
  }
  out.push([...cur, ...foot].join('\n'));
  return out;
}

export type Phrase = { lang: string; words: string; note?: undefined } | { lang: null; words: null; note: string };
const greetings = cultureRegister.greetings.byLanguage as unknown as Record<string, string[]>;
/** Languages to say good morning in: every one with a greeting, but not the reader's own. */
export const sayIn = (own: string): string[] => R.phrases.languages.filter((l) => l !== own && greetings[l]);
/** The phrase of the day moves on by one each day, the same everywhere; Another one moves on from there. */
export function phraseAt(at: number, own: string): Phrase {
  const list: Phrase[] = [];
  const langs = sayIn(own);
  cultureRegister.notes.forEach((n, i) => {
    for (const l of langs.slice(i * 2, i * 2 + 2)) list.push({ lang: l, words: greetings[l]![0]! });
    list.push({ lang: null, words: null, note: n.id });
  });
  for (const l of langs.slice(cultureRegister.notes.length * 2)) list.push({ lang: l, words: greetings[l]![0]! });
  return list[((at % list.length) + list.length) % list.length]!;
}
export const dayNumber = (now: Date): number => Math.floor(now.getTime() / 86_400_000);
export const phraseWords = (p: Phrase, t: Say, nameOf: NameOf): string => plain(p.lang ? `${t('good', { language: nameOf(p.lang) })}\n${p.words}` : t(`note:${p.note}`));

export const begin = (now: Date, kept?: Talk | null): Talk => (kept ? { on: 'resume', trail: [], page: 0, at: kept.at, kept } : { on: 'main', trail: [], page: 0, at: dayNumber(now) });
export const mayGoOn = (s: Talk): boolean => R.talk.mayGoOn.includes(s.on);

/** What is on the phone now. */
export function show(s: Talk, f: Facts, t: Say, nameOf: NameOf, own: string): string[] {
  const back = plain(t('back'));
  const numbered = (items: string[]) => items.map((x, i) => `${keyOf(i)} ${plain(x)}`);
  const P = (head: string, items: string[] = [], foot = [back]) => fit([...(head ? plain(head).split('\n') : []), ...numbered(items)], foot, plain(t('more')));
  const yesNo = [t('yes'), t('no')];
  const call = f.help.call;
  const pages = ((): string[] => {
    switch (s.on) {
      case 'main': return P('YuhShi', R.menu.map((x) => t(`menu.${x}`)), []);
      case 'phrase': return P(phraseWords(phraseAt(s.at, own), t, nameOf), [t('another'), t('textIt'), t('callIt'), t('everyDay')]);
      case 'say': return P(t('sayIn'), sayIn(own).map(nameOf));
      case 'daily': return P(t('dailyAsk'), yesNo);
      case 'code': return P(s.bad ? t('codeWrong', { n: f.triesLeft }) : t('codeAsk'));
      case 'news': return P(f.news.length ? `${t('newsHead')}\n${f.news.join('\n')}` : t('newsNone'));
      case 'account': return P('', [t('whoAmI'), t('stopTexts'), t('lostPhone')]);
      case 'who': return P(f.who.join('\n'));
      case 'lost': return P(t('lostAsk', { hours: R.lost.holdHours }), [t('lostYes'), t('no')]);
      case 'help': return P([call ? t('helpNow', { number: call }) : t('helpNowNone'), f.help.line ? `${t('helpTalk')}\n${f.help.line}` : '', t('helpQuiet')].filter(Boolean).join('\n'));
      case 'report': return P(t('reportHead'), R.reports.map((r) => t(`report.${r.id}`)));
      case 'tell': return P(`${call && R.reports[s.kind ?? 0]?.callFirst ? `${t('callFirst', { number: call })}\n` : ''}${t('tell')}`);
      case 'answer': return P(t('answerAsk'), yesNo);
      case 'thanks': return P(t('thanks', { number: s.case ?? '' }));
      case 'language': return P(t('languageHead'), f.languages.map((l) => l.name));
      case 'resume': return P(t('dropped'), [t('goOn'), t('mainMenu')], []);
      default: return P(t(s.on, { days: R.texts.perDay, hours: R.code.lockHours }), [], [back, plain(t('home'))]);
    }
  })();
  if (!s.odd) return pages;
  const first = `${plain(t('odd'))}\n${pages[Math.min(s.page, pages.length - 1)]!}`;
  // The hint is shown only where it fits; the page itself always stays whole.
  return first.length <= roomFor(first) ? pages.map((p, i) => (i === Math.min(s.page, pages.length - 1) ? first : p)) : pages;
}

/** What a key or typed words do. `act` is for the server; the page shown already says what happens when it goes well. */
export function press(was: Talk, raw: string, f: Facts, pagesNow: number, own: string): { s: Talk; act?: Do } {
  const k = raw.trim();
  const s: Talk = { ...was };
  delete s.odd;
  delete s.bad;
  const to = (on: Page, more: Partial<Talk> = {}): Talk => ({ ...s, page: 0, ...more, on, trail: [...s.trail, s.on].slice(-8) });
  const odd = { s: { ...s, odd: true } };
  const back = (): Talk => {
    const trail = [...s.trail];
    let on = trail.pop() ?? 'main';
    while (on === 'code' || on === 'tell' || on === 'answer' || on === 'resume') on = trail.pop() ?? 'main';
    return { ...s, on, trail, page: 0 };
  };
  if (k === R.keys.home) return { s: { ...s, on: 'main', trail: [], page: 0 } };
  if (k === R.keys.back) return { s: back() };
  if (k === R.keys.more && pagesNow > s.page + 1) return { s: { ...s, page: s.page + 1 } };
  const n = (count: number) => indexOf(k, count);
  const own_ = (on: 'news' | 'account'): Talk => (!f.linked ? to('notLinked') : s.known ? to(on) : f.triesLeft < 1 ? to('locked') : to('code', { want: on }));
  switch (s.on) {
    case 'main': {
      const item = R.menu[n(R.menu.length)];
      if (item === 'phrase') return { s: to('phrase') };
      if (item === 'say') return { s: to('say') };
      if (item === 'news' || item === 'account') return { s: own_(item) };
      if (item === 'help') return { s: to('help') };
      if (item === 'report') return { s: to('report') };
      if (item === 'language') return { s: to('language') };
      if (item === 'read') return f.voice ? { s: { ...s, page: 0 } } : f.calls ? { s: to('calling'), act: { do: 'call', what: 'menu' } } : { s: to('noCalls') };
      return odd;
    }
    case 'phrase': {
      const i = n(4);
      if (i === 0) return { s: { ...s, page: 0, at: s.at + 1 } };
      if (i === 1) return f.texts ? { s: to('texted'), act: { do: 'text-phrase' } } : { s: to('noTexts') };
      if (i === 2) {
        if (f.voice) return { s: { ...s, page: 0 } };
        const lang = phraseAt(s.at, own).lang ?? own;
        return !f.calls ? { s: to('noCalls') } : !(lang in R.voices) ? { s: to('noVoice') } : { s: to('calling'), act: { do: 'call', what: 'phrase' } };
      }
      if (i === 3) return { s: f.texts ? to('daily') : to('noTexts') };
      return odd;
    }
    case 'say': {
      const lang = sayIn(own)[n(sayIn(own).length)];
      if (!lang) return odd;
      let at = 0;
      while (phraseAt(at, own).lang !== lang) at++;
      return { s: to('phrase', { at }) };
    }
    case 'daily': return n(2) === 0 ? { s: to('started'), act: { do: 'daily' } } : n(2) === 1 ? { s: to('adults') } : odd;
    case 'code': return new RegExp(`^\\d{${R.code.digits}}$`).test(k) ? { s, act: { do: 'code', code: k } } : { s: { ...s, bad: true } };
    case 'account': {
      const i = n(3);
      if (i === 0) return { s: to('who') };
      if (i === 1) return { s: to('stopped'), act: { do: 'stop' } };
      return i === 2 ? { s: to('lost') } : odd;
    }
    case 'lost': return n(2) === 0 ? { s: { ...to('lostDone'), known: false, trail: [] }, act: { do: 'lost' } } : n(2) === 1 ? { s: back() } : odd;
    case 'report': {
      const kind = n(R.reports.length);
      if (kind < 0) return odd;
      // Read aloud, nothing can be typed: the report says what it is about, and a person can text the rest.
      return f.voice ? { s: to(f.texts ? 'answer' : 'thanks', { kind }), act: { do: 'report', kind: R.reports[kind]!.id, words: '' } } : { s: to('tell', { kind }) };
    }
    case 'tell': return k.length < 3 ? { s: { ...s, odd: true } } : { s: to(f.texts ? 'answer' : 'thanks'), act: { do: 'report', kind: R.reports[s.kind ?? 0]!.id, words: k.slice(0, 1000) } };
    case 'answer': return n(2) === 0 || n(2) === 1 ? { s: to('thanks'), act: { do: 'answer', yes: n(2) === 0 } } : odd;
    case 'language': {
      const l = f.languages[n(f.languages.length)];
      return l ? { s: { ...s, on: 'main', trail: [], page: 0 }, act: { do: 'language', code: l.code } } : odd;
    }
    case 'resume': return n(2) === 0 && s.kept ? { s: s.kept } : { s: { on: 'main', trail: [], page: 0, at: s.at } };
    default: return odd;
  }
}

/** After the server looked at the phone code. */
export const afterCode = (s: Talk, how: 'right' | 'wrong' | 'locked'): Talk =>
  how === 'right' ? { ...s, on: s.want ?? 'news', known: true, bad: false, page: 0 } : how === 'locked' ? { ...s, on: 'locked', bad: false, page: 0 } : { ...s, bad: true, page: 0 };

/** A phone code someone could guess in a try or two. */
export const weakCode = (c: string): boolean => /^(\d)\1+$/.test(c) || '01234567890123'.includes(c) || '98765432109876'.includes(c) || /^(\d{2})\1\1$/.test(c) || /^(\d{3})\1$/.test(c);
/** The word at the start of a text, in capitals or not, and what follows it. */
export function readText(text: string): { word: string | null; rest: string } {
  const m = plain(text).trim().match(/^([a-z]+)\b[\s:.,-]*([\s\S]*)$/i);
  const word = m && (R.texts.words as Record<string, string>)[m[1]!.toUpperCase()];
  return word ? { word, rest: m![2]!.trim() } : { word: null, rest: text.trim() };
}
export const isWant = (x: unknown): x is BasicWant => typeof x === 'string' && (BASIC_WANTS as string[]).includes(x);
