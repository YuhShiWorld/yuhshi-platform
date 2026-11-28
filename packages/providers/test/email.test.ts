import { describe, expect, it } from 'vitest';
import { render, senderAddress, TestEmailProvider } from '../src/index';

describe('email provider layer', () => {
  it('sends from register addresses only, on the sending subdomains', () => {
    expect(senderAddress('no-reply')).toMatch(/@mail\.yuhshi\.com$/);
    expect(senderAddress('updates')).toMatch(/@news\.yuhshi\.com$/);
    expect(() => senderAddress('nope' as never)).toThrow();
  });
  it('adds the reply address and the anti-phishing word', () => {
    const m = render({ from: 'receipts', to: 'a@b.co', subject: 'Receipt', text: 'Thanks', replyToken: 'abc123', antiPhishingWord: 'mango' });
    expect(m.replyTo).toBe('reply+abc123@mail.yuhshi.com');
    expect(m.text.startsWith('Your safety word: mango')).toBe(true);
  });
  it('the test provider keeps mail in memory', async () => {
    const p = new TestEmailProvider();
    await p.send({ from: 'no-reply', to: 'a@b.co', subject: 'S', text: 'T' });
    expect(p.last()?.to).toBe('a@b.co');
  });
});
