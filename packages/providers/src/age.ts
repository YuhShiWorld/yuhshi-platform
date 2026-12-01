import type { AgeCheckMethod } from '@yuhshi/contracts';

/**
 * Age checks through a licensed partner (Master Blueprint L4). Yuhshi pays for every check.
 * The partner tells us only whether the person is an adult; no birth date, document or face
 * image ever reaches Yuhshi.
 */
export type AgeCheckOutcome = 'adult' | 'not-adult' | 'pending' | 'failed';

export interface AgeCheckStart {
  /** The partner's reference for this check. */
  ref: string;
  /** Where the person goes next: a partner page, or a check that runs on the phone. */
  next: { kind: 'redirect'; url: string } | { kind: 'on-device' };
}

export interface AgeCheckProvider {
  readonly name: string;
  methods: readonly AgeCheckMethod[];
  start(input: { checkId: string; method: AgeCheckMethod; returnUrl: string }): Promise<AgeCheckStart>;
  outcome(ref: string): Promise<AgeCheckOutcome>;
}

/** Test partner: every check is pending until the test sets its outcome. */
export class TestAgeCheckProvider implements AgeCheckProvider {
  readonly name = 'test';
  readonly methods = ['face-estimate-on-device', 'mobile-network', 'licensed-id'] as const;
  private outcomes = new Map<string, AgeCheckOutcome>();
  private n = 0;
  async start(input: { checkId: string; method: AgeCheckMethod; returnUrl: string }): Promise<AgeCheckStart> {
    const ref = `test-${++this.n}`;
    this.outcomes.set(ref, 'pending');
    return input.method === 'face-estimate-on-device'
      ? { ref, next: { kind: 'on-device' } }
      : { ref, next: { kind: 'redirect', url: `https://age.test/check/${ref}?return=${encodeURIComponent(input.returnUrl)}` } };
  }
  async outcome(ref: string): Promise<AgeCheckOutcome> {
    return this.outcomes.get(ref) ?? 'failed';
  }
  set(ref: string, outcome: AgeCheckOutcome) {
    this.outcomes.set(ref, outcome);
  }
  lastRef(): string {
    return `test-${this.n}`;
  }
}
