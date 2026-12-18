import { createRequire } from 'node:module';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { OFF_PLATFORM_APPS } from '@yuhshi/contracts';
import type { ImageLabel } from '@yuhshi/providers';
import { imageScan } from '@yuhshi/registers/scan';
import type { Pixels } from './codecs';
import { encodePng } from './codecs';

/**
 * Hidden text (Image Upload Criteria Framework, check 7): words written in a picture that take people off YuhShi
 * or expose money or identity: phone numbers, email and web addresses, other apps' handles, card and bank
 * numbers, payment handles and national ID numbers. The words are read on YuhShi's server with Tesseract and
 * thrown away; only the label is kept.
 */
const PAYMENT_APPS = new Set(['paypal', 'venmo', 'cashapp', 'zelle']);
const CONTACT_WORDS = /\b(?:dm|text|call|whats?app|wa|ping|add|message|msg|hmu)\s+me\b|\bwa\.me\b|\bt\.me\b|\bsnap(?:chat)?\s*:|\b(?:ig|insta|telegram|tg)\s*[:@]/iu;
const PAYMENT_WORDS = /\b(?:chave\s+pix|pix\s*:|paybill|till\s+(?:no|number)|account\s+(?:no|number)|acct\s*(?:no|#)|sort\s+code|routing\s+(?:no|number)|iban|swift|bvn)\b/iu;

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** A web address in words: with http(s)://, www. or a bare domain (example.com/page). */
export const WEB_LINK = /\b(?:https?:\/\/[^\s<>"]+|www\.[^\s<>"]+|(?:[a-z0-9-]+\.)+[a-z]{2,24}\/[^\s<>"]*|(?:[a-z0-9-]+\.)+(?:com|net|org|io|me|app|co|ng|za|in|ph|br|ly|link|site|xyz|tv|news|info|edu|gov|uk|fr|de|gh|ke)\b)/giu;

/**
 * Hosts a link may never point to, even where web links are allowed (owner, 2026-12-18): messaging and contact
 * short links, payment links and link shorteners (which hide where they go). People still meet on YuhShi.
 */
export const BLOCKED_LINK_HOSTS = ['wa.me', 'wa.link', 't.me', 'telegram.me', 'm.me', 'ig.me', 'fb.me', 'snapchat.com', 'discord.gg', 'discord.com', 'signal.me', 'viber.com', 'line.me', 'kik.me', 'paypal.me', 'venmo.com', 'cash.app', 'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'linktr.ee', 'onlyfans.com'];

/** The host of a link found by WEB_LINK, lower case and without www. */
export function linkHost(link: string): string {
  return link.replace(/^https?:\/\//i, '').split(/[/?#:]/)[0]!.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

/**
 * Labels for text read from a picture. Pure, so it is tested on its own and reused for other picture text.
 * `webLinks`: where people write to people (writing bars, owner 2026-12-18: "allow for link pasting"), a web address is
 * allowed and shown with a preview; contact, messaging and payment links and link shorteners still count as contact or
 * payment details, and a link's own numbers are never taken for a phone number.
 */
export function labelsForText(raw: string, o: { webLinks?: boolean } = {}): ImageLabel[] {
  let text = raw.normalize('NFKC').replace(/[|]/g, 'I');
  const out = new Set<ImageLabel>();
  if (o.webLinks) {
    text = text.replace(WEB_LINK, (m) => {
      const host = linkHost(m);
      if (BLOCKED_LINK_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) out.add(/paypal|venmo|cash\.app/.test(host) ? 'payment-details' : 'contact-details');
      // The host still counts for other apps (whatsapp.com): kept as a word, the rest of the address goes.
      return ` ${host.replace(/\./g, ' ')} `;
    });
  }
  const lower = text.toLowerCase();

  // Each number is labelled once: what it is recognised as is removed before the next, broader check.
  let rest = text;
  const take = (re: RegExp, label: ImageLabel, ok: (m: string) => boolean = () => true) => {
    rest = rest.replace(re, (m) => {
      if (!ok(m)) return m;
      out.add(label);
      return ' ';
    });
  };
  // Money: card numbers (Luhn), IBANs, UPI ids, cashtags and payment words.
  take(/(?<![\d])(?:\d[ -]?){12,18}\d(?![\d])/g, 'payment-details', (m) => luhn(m.replace(/\D/g, '')));
  take(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/gu, 'payment-details');
  take(/\b[\w.-]{2,}@(?:ok)?(?:axis|sbi|hdfc|hdfcbank|icici|ybl|paytm|upi|apl|ibl|axl|kotak|pnb)\b/giu, 'payment-details');
  take(/(?:^|\s)\$[A-Za-z][A-Za-z0-9_]{2,19}\b/gu, 'payment-details');
  if (PAYMENT_WORDS.test(text)) out.add('payment-details');

  // National ID numbers in the founding countries' written forms.
  take(/\b\d{3}-\d{2}-\d{4}\b/gu, 'sensitive-numbers'); // US SSN
  take(/(?<![\d ])[2-9]\d{3}\s\d{4}\s\d{4}(?![\d])/gu, 'sensitive-numbers'); // India Aadhaar
  take(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/gu, 'sensitive-numbers'); // Brazil CPF

  // Contact: phone numbers, email and web addresses, other apps and "message me" phrases.
  take(/\+?\(?\d[\d\s().-]{7,}\d/g, 'contact-details', (m) => {
    const n = m.replace(/\D/g, '').length;
    return n >= 9 && n <= 15;
  });
  // Email addresses, also spaced out ("ama @ gmail . com"); an @mention after a space ("thanks @ana.souza") is not
  // one unless what follows the dot is an email ending (owner, 2026-12-09: mentions with full stops in usernames).
  if (/[\w.+-]+@\s?[\w-]+\s?\.\s?[a-z]{2,}|[\w.+-]+\s@\s[\w-]+\s?\.|[\w.+-]+\s?@\s?[\w-]+\s?\.\s?(?:com|net|org|io|me|app|co|ng|za|in|ph|br|uk|fr|de|gh|ke|edu|gov|info|mail)\b/iu.test(text)) out.add('contact-details');
  if (!o.webLinks && /\bhttps?:\/\/|\bwww\.|\b[\w-]+\.(?:com|net|org|io|me|app|co|ng|za|in|ph|br|ly|link|site|xyz)\b/iu.test(text)) out.add('contact-details');
  if (CONTACT_WORDS.test(text)) out.add('contact-details');
  const squashed = lower.replace(/[^a-z]/g, '');
  for (const app of OFF_PLATFORM_APPS) if (squashed.includes(app)) out.add(PAYMENT_APPS.has(app) ? 'payment-details' : 'contact-details');
  return [...out];
}

const require = createRequire(import.meta.url);
type Word = { text: string; confidence: number };
type Block = { paragraphs: { lines: { words: Word[] }[] }[] };
type Worker = {
  recognize(img: Buffer, o: object, out: { text: boolean; blocks: boolean }): Promise<{ data: { text: string; blocks: Block[] | null } }>;
  terminate(): Promise<unknown>;
};
let worker: Promise<Worker> | null = null;
const settings = imageScan.text;

async function reader(): Promise<Worker> {
  worker ??= (async () => {
    const { createWorker } = (await import('tesseract.js')) as unknown as { createWorker: (l: string[], oem: number, o: Record<string, unknown>) => Promise<Worker> };
    // Tesseract reads every language from one folder: the packaged language files (best_int models) are
    // gathered into a private folder at start. Nothing is downloaded.
    const dir = mkdtempSync(join(tmpdir(), 'yuhshi-text-'));
    for (const lang of settings.languages) {
      copyFileSync(join(dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`)), '4.0.0_best_int', `${lang}.traineddata.gz`), join(dir, `${lang}.traineddata.gz`));
    }
    return createWorker([...settings.languages], 1, { langPath: dir, gzip: true, cacheMethod: 'none' });
  })();
  return worker;
}

/** Reads the words in a picture, keeps only those read with enough confidence, then labels them. */
export async function readTextLabels(p: Pixels): Promise<ImageLabel[]> {
  const w = await reader();
  const r = await w.recognize(Buffer.from(await encodePng(p)), {}, { text: true, blocks: true });
  const lines = (r.data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((pa) => pa.lines.map((l) => l.words.filter((x) => x.confidence >= settings.minWordConfidence).map((x) => x.text).join(' '))));
  return labelsForText(lines.join('\n'));
}

export async function closeReader() {
  if (worker) await (await worker).terminate();
  worker = null;
}
