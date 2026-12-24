/**
 * The ID check for getting back into an account (Sign-Up and Sign-In Framework, decision F): the identity partner
 * compares a government ID and a live selfie with the account's real name and answers only whether they match.
 * No document, selfie, number or birth date ever reaches YuhShi (L19), and only yes or no is kept.
 */
export type IdentityOutcome = 'match' | 'no-match' | 'pending' | 'failed';

/** What it is for: getting back into an account (when left out), or getting paid. The partner's page says which. */
export type IdentityPurpose = 'account-recovery' | 'getting-paid';

export interface IdentityCheckProvider {
  readonly name: string;
  /** `country` narrows the ID types offered to the account's country, where the partner needs it. */
  start(input: { requestId: string; realName: string; returnUrl: string; country?: string | null; purpose?: IdentityPurpose }): Promise<{ ref: string; url: string }>;
  /** The real name is compared in memory with the name on the ID and never sent or kept. */
  outcome(ref: string, realName: string): Promise<IdentityOutcome>;
  /** Whether a partner is switched on for a country; absent means always available (test partner). */
  available?(country: string | null): Promise<boolean>;
}

/** Test partner: every check is pending until the test sets its outcome. */
export class TestIdentityCheckProvider implements IdentityCheckProvider {
  readonly name = 'test';
  private outcomes = new Map<string, IdentityOutcome>();
  private n = 0;
  async start(input: { requestId: string; realName: string; returnUrl: string; country?: string | null }) {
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
