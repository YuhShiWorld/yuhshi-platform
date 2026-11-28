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
  /** reply+(token) address for replies that belong to a record. */
  replyToken?: string;
  antiPhishingWord?: string;
}

export interface SentEmail extends Omit<OutgoingEmail, 'from'> {
  from: string;
  replyTo?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(email: OutgoingEmail): Promise<void>;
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

/** Builds the message exactly as it leaves Yuhshi (shared by every real provider). */
export function render(email: OutgoingEmail): SentEmail {
  const { from, replyToken, antiPhishingWord, ...rest } = email;
  const sent: SentEmail = { ...rest, from: senderAddress(from) };
  if (replyToken) sent.replyTo = replyAddress(replyToken);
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
