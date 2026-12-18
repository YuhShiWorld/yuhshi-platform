// YuhBlog (B25, step 8; owner 2026-12-17; registers/blog.v1.json): YuhShi's own voice. Shared by the API, the Console,
// the public site and the app: the words of a post as blocks, the checks while writing, addresses and reading time.
import blogRegister from '../../../registers/blog.v1.json';
import { sentenceCaseProblems } from './case';

export const blog = blogRegister;
export const L = blogRegister.limits;

/** A post's words, written in a small, safe form: headings, paragraphs, lists, quotes, links, pictures and YuhShi videos. */
export type Inline = { t: 'text'; text: string } | { t: 'strong'; text: string } | { t: 'em'; text: string } | { t: 'link'; text: string; href: string };
export type Block =
  | { t: 'h2' | 'h3'; text: string; id: string }
  | { t: 'p'; parts: Inline[] }
  | { t: 'ul' | 'ol'; items: Inline[][] }
  | { t: 'quote'; parts: Inline[] }
  | { t: 'picture'; id: string; alt: string }
  | { t: 'video'; code: string };

/** The address-safe form of a heading or a title: lower case, letters and numbers joined by hyphens. */
export function slugFor(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, L.slugMax)
    .replace(/-+$/g, '');
}

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Inline words: **strong**, *em* and [links](https://…). Anything else is plain text (never HTML). */
export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > at) out.push({ t: 'text', text: text.slice(at, m.index) });
    if (m[1] !== undefined) out.push({ t: 'strong', text: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'em', text: m[2] });
    else if (m[3] !== undefined && m[4] !== undefined && safeHref(m[4])) out.push({ t: 'link', text: m[3], href: m[4] });
    else out.push({ t: 'text', text: m[0] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ t: 'text', text: text.slice(at) });
  return out;
}

/** Links go to https addresses or YuhShi's own paths; never scripts or data. */
export function safeHref(href: string): boolean {
  return /^https:\/\/[^\s]+$/i.test(href) || /^\/[^/\s][^\s]*$/.test(href);
}

/** Is this a link to another site (it then goes through the outside-link notice, F1)? */
export function isOutside(href: string): boolean {
  if (href.startsWith('/')) return false;
  try {
    const host = new URL(href).host;
    return host !== 'yuhshi.com' && !host.endsWith('.yuhshi.com');
  } catch {
    return true;
  }
}

/**
 * The words as blocks. Lines starting "## " and "### " are headings, "- " and "1. " lists, "> " quotes;
 * "![alt](picture:pic_…)" a picture and "::video {code}" a YuhShi video. Blank lines end a block.
 */
export function blocksOf(words: string): Block[] {
  const out: Block[] = [];
  const ids = new Set<string>();
  const idFor = (text: string) => {
    let id = slugFor(text) || 'part';
    for (let n = 2; ids.has(id); n++) id = `${slugFor(text) || 'part'}-${n}`;
    ids.add(id);
    return id;
  };
  const lines = words.replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = [];
  let list: { t: 'ul' | 'ol'; items: Inline[][] } | null = null;
  const flush = () => {
    if (para.length) out.push({ t: 'p', parts: inline(para.join(' ')) });
    para = [];
    if (list) out.push(list);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^(#{2,3})\s+(.+)$/))) {
      flush();
      out.push({ t: m[1] === '##' ? 'h2' : 'h3', text: m[2]!.trim(), id: idFor(m[2]!) });
    } else if ((m = line.match(/^!\[([^\]]*)\]\(picture:(pic_[A-Za-z0-9]+)\)$/))) {
      flush();
      out.push({ t: 'picture', id: m[2]!, alt: m[1]!.trim() });
    } else if ((m = line.match(/^::video\s+([a-z0-9]{6,12})$/))) {
      flush();
      out.push({ t: 'video', code: m[1]! });
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      flush();
      out.push({ t: 'quote', parts: inline(m[1]!) });
    } else if ((m = line.match(/^(-|\d+\.)\s+(.+)$/))) {
      if (para.length) {
        out.push({ t: 'p', parts: inline(para.join(' ')) });
        para = [];
      }
      const t = m[1] === '-' ? 'ul' : 'ol';
      if (list && list.t !== t) {
        out.push(list);
        list = null;
      }
      list = list ?? { t, items: [] };
      list.items.push(inline(m[2]!));
    } else {
      if (list) {
        out.push(list);
        list = null;
      }
      para.push(line);
    }
  }
  flush();
  return out;
}

/** The plain words of a post (for reading time, search and read-aloud). */
export function plainWords(words: string): string {
  return blocksOf(words)
    .map((b) => ('text' in b ? b.text : 'parts' in b ? b.parts.map((p) => p.text).join('') : 'items' in b ? b.items.map((i) => i.map((p) => p.text).join('')).join(' ') : b.t === 'picture' ? b.alt : ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function readingMinutes(words: string): number {
  const n = plainWords(words).split(' ').filter(Boolean).length;
  return Math.max(1, Math.round(n / L.wordsPerMinute));
}

export interface PostDraft {
  title: string;
  summary: string;
  words: string;
  cover: { id: string; alt: string } | null;
  topics: string[];
  inShort?: string[];
}

/** One thing to fix before a post can go out, in plain words, and whether it stops publishing. */
export type Check = { id: string; words: string; blocks: boolean };

const OLD_SPELLING = /\bYuhshi(?:'s|s)?\b/;
/** Yuh names written right: "Yuh" then a capital (YuhHop, not Yuhhop or yuh hop). */
const WRONG_YUH = /\b(?:Yuh[a-z]{3,}|yuh[A-Z][a-zA-Z]+)\b/;

/** The checks while writing (brief improvement 21), in plain words. Those that block must be fixed to publish. */
export function postChecks(p: PostDraft): Check[] {
  const out: Check[] = [];
  const title = p.title.trim();
  const summary = p.summary.trim();
  if (title.length < L.titleMin || title.length > L.titleMax) out.push({ id: 'title-length', words: `The title is ${title.length} characters; keep it between ${L.titleMin} and ${L.titleMax} for search and sharing.`, blocks: true });
  // Sentence case (owner, 2026-12-18): only the first word and names start with a capital.
  const tc = sentenceCaseProblems(title);
  // A title starts with a capital (unless its first word is a name written small, like iPhone).
  if (/^\p{Ll}/u.test(title) && !/^\p{Ll}+\p{Lu}/u.test(title)) tc.unshift(title.split(/\s+/)[0]!);
  if (tc.length) out.push({ id: 'sentence-case', words: `Write the title in sentence case, with only the first word and names starting with a capital: ${tc.join(', ')}.`, blocks: true });
  if (summary.length < L.summaryMin || summary.length > L.summaryMax) out.push({ id: 'summary-length', words: `The summary is ${summary.length} characters; keep it between ${L.summaryMin} and ${L.summaryMax}.`, blocks: true });
  if (!p.cover) out.push({ id: 'cover', words: 'Add a cover picture.', blocks: true });
  else if (p.cover.alt.trim().length < L.altMin) out.push({ id: 'cover-alt', words: 'Describe the cover picture (alt text) in a few words.', blocks: true });
  if (!p.topics.length) out.push({ id: 'topics', words: 'Choose at least one topic.', blocks: true });
  if (p.topics.length > L.topicsMax) out.push({ id: 'topics-max', words: `A post can be in up to ${L.topicsMax} topics.`, blocks: true });
  const blocks = blocksOf(p.words);
  if (!blocks.length) out.push({ id: 'words', words: 'Write the post.', blocks: true });
  let level = 1;
  for (const b of blocks) {
    if (b.t === 'h2' || b.t === 'h3') {
      const n = b.t === 'h2' ? 2 : 3;
      if (n > level + 1) out.push({ id: `heading-order-${b.id}`, words: `"${b.text}" skips a heading level; use a main heading (##) before it.`, blocks: true });
      level = n;
      const hc = sentenceCaseProblems(b.text);
      if (hc.length) out.push({ id: `heading-case-${b.id}`, words: `Write the heading "${b.text}" in sentence case, with only the first word and names starting with a capital: ${hc.join(', ')}.`, blocks: true });
    }
    if (b.t === 'picture' && b.alt.length < L.altMin) out.push({ id: `alt-${b.id}`, words: 'A picture in the post needs alt text that says what it shows.', blocks: true });
  }
  const all = `${title} ${summary} ${p.words}`;
  if (OLD_SPELLING.test(all)) out.push({ id: 'spelling', words: 'Write YuhShi with a capital S.', blocks: true });
  const yuh = all.match(WRONG_YUH);
  if (yuh) out.push({ id: 'yuh-names', words: `"${yuh[0]}": Yuh names start "Yuh" and then a capital (YuhHop, YuhKin).`, blocks: true });
  const raw = p.words.match(/(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g) ?? [];
  if (raw.some((l) => !safeHref(l.replace(LINK, '$2')))) out.push({ id: 'links', words: 'A link must be a full https:// address or a YuhShi path.', blocks: true });
  const long = plainWords(p.words)
    .split(/(?<=[.!?])\s+/)
    .filter((s) => s.split(/\s+/).length > L.longSentenceWords).length;
  if (long) out.push({ id: 'readability', words: `Long sentences: ${long}. Shorter ones read better in every language.`, blocks: false });
  for (const [k, line] of (p.inShort ?? []).entries()) if (line.length > L.inShortLineMax) out.push({ id: `in-short-${k}`, words: `"In short" line ${k + 1} is long; keep it under ${L.inShortLineMax} characters.`, blocks: false });
  return out;
}

/** Whether a post shows on the public site at this moment (published and past its time and any embargo). */
export function isPublic(p: { status: string; publishAt: string | null; embargoUntil: string | null }, now: Date): boolean {
  if (p.status !== 'published' && p.status !== 'scheduled') return false;
  const at = p.publishAt ? Date.parse(p.publishAt) : 0;
  const embargo = p.embargoUntil ? Date.parse(p.embargoUntil) : 0;
  return now.getTime() >= Math.max(at, embargo);
}
