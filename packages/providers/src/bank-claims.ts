/**
 * A payment a buyer asked their own bank to take back (card disputes, chargebacks; registers/billing.v1.json claims). The
 * bank decides; the partner tells YuhShi, takes YuhShi's answer to the bank, and says how it ended. Every partner has its
 * own words for this, and here they become the same few.
 */
import type { Money } from '@yuhshi/contracts';
import { currencyDigits } from '@yuhshi/registers';

export type ClaimReason = 'fraud' | 'not-received' | 'not-right' | 'twice' | 'no-refund' | 'other';
/** 'answer': the bank waits for YuhShi. 'waiting': answered, the bank decides. 'look': ended in a way only a person can tell. */
export type ClaimState = 'answer' | 'waiting' | 'won' | 'lost' | 'look';
export interface BankClaim {
  /** The partner's own number for it, with the partner's name in front ("stripe:du_…"). */
  ref: string;
  /** The payment it is about, as YuhShi knows it; null when the partner can't say. */
  paymentRef: string | null;
  /** How much the bank asks back; null when the partner doesn't say, or not in which currency. */
  amount: Money | null;
  state: ClaimState;
  reason: ClaimReason;
  /** The bank only asks: no money has been taken yet. */
  asking: boolean;
  /** The last moment to answer, where the partner says. */
  answerBy: Date | null;
}
/** What YuhShi tells the bank: facts, in English. `lines` are the same facts for a partner that wants a document. */
export interface ClaimAnswer {
  ref: string;
  key: string;
  what: string;
  lines: readonly string[];
}
export interface ClaimDoor {
  get(ref: string): Promise<BankClaim | null>;
  /** The newest ones, for a notice that never came. Empty where the partner has no list. */
  since(from: Date): Promise<BankClaim[]>;
  /** Sends YuhShi's answer to the bank. It can be sent once. */
  answer(a: ClaimAnswer): Promise<void>;
  /** The buyer keeps the money. Can't be undone. False where that is done by not answering. */
  accept(ref: string): Promise<boolean>;
}

const REASONS: Array<[RegExp, ClaimReason]> = [
  [/fraud|unrecogni[sz]ed|unauthori[sz]ed|not[_ -]?recogni[sz]ed|stolen|counterfeit|bulletin/i, 'fraud'],
  [/not[_ -]?(as[_ -]?described|acceptable)|unacceptable|defective|quality/i, 'not-right'],
  [/not[_ -]?(received|provided|delivered|rendered)|non[_ -]?receipt|undelivered/i, 'not-received'],
  [/duplicate|twice|paid[_ -]?by[_ -]?other/i, 'twice'],
  [/credit[_ -]?not|refund|subscription|cancel/i, 'no-refund'],
];
/** The partner's own word for why, as one of YuhShi's few. */
export const claimReason = (...said: unknown[]): ClaimReason => {
  const words = said.filter((s): s is string => typeof s === 'string').join(' ');
  return REASONS.find(([r]) => r.test(words))?.[1] ?? 'other';
};
export const unixDate = (s: unknown): Date | null => (Number(s) > 0 ? new Date(Number(s) * 1000) : null);
export const claimMoney = (amount: unknown, currency: unknown, minor = false): Money | null => {
  const n = Number(amount);
  if (typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency) || !Number.isFinite(n) || n <= 0) return null;
  const c = currency.toUpperCase();
  return { minor: minor ? Math.round(n) : Math.round(n * 10 ** currencyDigits(c)), currency: c };
};

/** Letters a plain PDF font has. Anything else (a title in Arabic) is left out, because its own words follow in English. */
const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
const wrap = (s: string, max: number): string[] => {
  const out: string[] = [];
  let line = '';
  for (const word of s.split(' ')) {
    if (line && line.length + 1 + word.length > max) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
    while (line.length > max) {
      out.push(line.slice(0, max));
      line = line.slice(max);
    }
  }
  return line ? [...out, line] : out;
};
/** The answer as a small PDF, for banks that only take a document. Plain letters only, so it can travel as text. */
export function claimPdf(title: string, lines: readonly string[]): string {
  const rows = lines.flatMap((l) => [...wrap(plain(l), 88), '']);
  const pages: string[][] = [];
  for (let i = 0; i < Math.max(1, rows.length); i += 48) pages.push(rows.slice(i, i + 48));
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((p, i) => {
    const text = `BT /F1 ${i === 0 ? 16 : 10} Tf 56 780 Td 14 TL ${i === 0 ? `(${esc(plain(title))}) Tj T* T* /F1 10 Tf ` : ''}${p.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  });
  let pdf = '%PDF-1.4\n';
  const at = objects.map((o, i) => {
    const start = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const xref = pdf.length;
  return `${pdf}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}
