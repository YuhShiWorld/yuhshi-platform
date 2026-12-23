import { contacts } from '@yuhshi/registers';

/**
 * Email through the provider layer (Master Blueprint L4, L14). Code never types an address:
 * senders are looked up by their register id. Every email carries the member's anti-phishing
 * word when they have one, and nothing tracks whether it was opened.
 */
export type SenderId = 'no-reply' | 'notifications' | 'receipts' | 'invoices' | 'billing-sender' | 'bookings' | 'developers-sender' | 'status' | 'updates';

export interface OutgoingEmail {
  from: SenderId;
  to: string;
  subject: string;
  text: string;
  /** The same words laid out, for news like YuhLetter. `text` always goes too, and carries everything. */
  html?: string;
  /**
   * One-click unsubscribe (RFC 8058): the mail app's own Unsubscribe button posts to this address. Only for news a
   * person signed up for, never for security or receipts.
   */
  unsubscribeUrl?: string;
  /** reply+(token) address for replies that belong to a record. */
  replyToken?: string;
  antiPhishingWord?: string;
}

export interface SentEmail extends Omit<OutgoingEmail, 'from' | 'unsubscribeUrl'> {
  from: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

/** What an email partner says later about an address: it doesn't exist any more, or the person called it junk. */
export type EmailNotice = { email: string; kind: 'bounced' | 'complaint' };

export interface EmailProvider {
  readonly name: string;
  send(email: OutgoingEmail): Promise<void>;
  /**
   * The partner's signed notices about addresses. Null when the signature is wrong. A partner without notices leaves it out.
   */
  readNotices?(input: { headers: Record<string, string | undefined>; body: string }): EmailNotice[] | null;
}

export function senderAddress(id: SenderId): string {
  const c = contacts.contacts.find((x) => x.id === id && x.kind === 'sending');
  if (!c) throw new Error(`"${id}" is not a sending address in registers/contacts.v1.json`);
  return c.address;
}

export function replyAddress(token: string): string {
  const pattern = contacts.contacts.find((x) => x.id === 'reply-token')!.address;
  return pattern.replace('(token)', token);
}

/** Builds the message exactly as it leaves YuhShi (shared by every real provider). */
export function render(email: OutgoingEmail): SentEmail {
  const { from, replyToken, antiPhishingWord, unsubscribeUrl, ...rest } = email;
  const sent: SentEmail = { ...rest, from: senderAddress(from) };
  if (replyToken) sent.replyTo = replyAddress(replyToken);
  if (unsubscribeUrl) sent.headers = { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
  if (antiPhishingWord && sent.html) throw new Error('A laid-out email carries the safety word in its own words');
  if (antiPhishingWord) sent.text = `Your safety word: ${antiPhishingWord}\n\n${sent.text}`;
  return sent;
}

/** Keeps emails in memory; used in tests and on a laptop. Never sends anything. */
export class TestEmailProvider implements EmailProvider {
  readonly name = 'test';
  readonly outbox: SentEmail[] = [];
  async send(email: OutgoingEmail): Promise<void> {
    this.outbox.push(render(email));
  }
  last(): SentEmail | undefined {
    return this.outbox.at(-1);
  }
}
