/**
 * Text messages only for features people choose on basic phones (Master Blueprint L14, P-F) and, since the owner's
 * decision of 2026-12-03 (Sign-Up and Sign-In Framework), for 6-digit sign-in codes. Never for marketing or reminders.
 */
export type TextPurpose = 'basic-phone-reply' | 'basic-phone-alert' | 'sign-in-code';

export interface TextMessageProvider {
  readonly name: string;
  send(input: { to: string; text: string; purpose: TextPurpose }): Promise<{ ref: string }>;
}

export class TestTextMessageProvider implements TextMessageProvider {
  readonly name = 'test';
  readonly sent: Array<{ to: string; text: string; purpose: TextPurpose }> = [];
  async send(input: { to: string; text: string; purpose: TextPurpose }) {
    if (input.text.length > 459) throw new Error('A text message is at most three parts (459 characters).');
    this.sent.push(input);
    return { ref: `sms-${this.sent.length}` };
  }
}
