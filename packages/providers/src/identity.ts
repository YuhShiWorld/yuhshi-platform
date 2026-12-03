/**
 * The ID check for getting back into an account (Sign-Up and Sign-In Framework, decision F): the identity partner
 * compares a government ID and a live selfie with the account's real name and answers only whether they match.
 * No document, selfie, number or birth date ever reaches Yuhshi (L19), and only yes or no is kept.
 */
export type IdentityOutcome = 'match' | 'no-match' | 'pending' | 'failed';

export interface IdentityCheckProvider {
  readonly name: string;
  start(input: { requestId: string; realName: string; returnUrl: string }): Promise<{ ref: string; url: string }>;
  outcome(ref: string): Promise<IdentityOutcome>;
}

/** Test partner: every check is pending until the test sets its outcome. */
export class TestIdentityCheckProvider implements IdentityCheckProvider {
  readonly name = 'test';
  private outcomes = new Map<string, IdentityOutcome>();
  private n = 0;
  async start(input: { requestId: string; realName: string; returnUrl: string }) {
    const ref = `idc-${++this.n}`;
    this.outcomes.set(ref, 'pending');
    return { ref, url: `https://identity.test/check/${ref}?return=${encodeURIComponent(input.returnUrl)}` };
  }
  async outcome(ref: string): Promise<IdentityOutcome> {
    return this.outcomes.get(ref) ?? 'failed';
  }
  set(ref: string, outcome: IdentityOutcome) {
    this.outcomes.set(ref, outcome);
  }
  lastRef(): string {
    return `idc-${this.n}`;
  }
}
