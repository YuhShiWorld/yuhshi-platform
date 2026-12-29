/** Shapes the API returns for the private side, and the plain words the screens use for them. */
export type Env = 'test' | 'live';

export interface EnvState {
  fieldsFilled: string[];
  ready: boolean;
  countriesOn: string[];
  lastTest: { at: string; ok: boolean; message: string } | null;
  contract: { reference: string; signedOn: string } | null;
  waitingApprovals: Array<{ id: string; countries: string[]; requestedBy: string; requestedAt: string }>;
}

export interface Connector {
  id: string;
  name: string;
  roles: string[];
  status: string;
  countries: string[] | 'global';
  integration: string;
  apply: string;
  docs: string;
  note?: string;
  howSure: { level: string; source: string; note: string } | null;
  fields: Array<{ id: string; label: string; secret: boolean; hint?: string }>;
  automaticTest: boolean;
  requestMessage: string;
  environments: Record<Env, EnvState>;
}

export interface CountrySlot {
  slot: string;
  what: string;
  gap?: string;
  partners: Array<{ id: string; name: string; next: NextStep }>;
}

export type NextStep = 'request-keys' | 'test' | 'switch-on-test' | 'go-live' | 'live';

export const NEXT_WORDS: Record<NextStep, string> = {
  'request-keys': 'Request keys',
  test: 'Run the test',
  'switch-on-test': 'Switch on in test',
  'go-live': 'Go live',
  live: 'Live',
};

export const ROLE_WORDS: Record<string, string> = {
  alerts: 'Alerts to Android phones',
  'age-check': 'Age check',
  'seller-check': 'Seller check',
  'identity-check': 'ID check to get back in',
  payments: 'Payments',
  payouts: 'Payouts',
  'local-payment-methods': 'Local ways to pay',
  'text-and-ussd': 'Text messages and USSD',
  email: 'Email',
  gifs: 'GIFs (free, no ads)',
  'file-check': 'YuhCheck: viruses in files',
  'link-check': 'YuhCheck: harmful sites',
  'safety-support': 'Safety support',
  insurance: 'Insurance',
  hosting: 'Hosting',
  translation: 'Translation',
  ai: 'AI',
  'secret-vault': 'Key vault',
  'file-storage': 'File storage',
  'sign-in': 'Sign-in',
  'share-out': 'Posting to other platforms',
  music: 'Music for Add sound'
};

export const STATUS_WORDS: Record<string, string> = {
  chosen: 'Chosen partner',
  'chosen-backup': 'Chosen backup',
  decided: 'Decided',
  ready: 'Ready to request',
};

export const HOW_SURE_WORDS: Record<string, string> = {
  listed: 'Countries listed by the partner',
  'listed-recheck': 'Partner list, recheck before signing',
  'provider-claim': 'Partner says it serves these countries',
  secondary: 'From another source: confirm with the partner',
};

/** Where one environment of a connector stands, in a few words. */
export function envSummary(c: Pick<Connector, 'fields'>, e: EnvState): { tone: 'none' | 'progress' | 'good' | 'attention'; words: string } {
  if (e.waitingApprovals.length) return { tone: 'progress', words: 'Waiting for a second approval' };
  if (e.countriesOn.length) return { tone: 'good', words: `On in ${e.countriesOn.length} ${e.countriesOn.length === 1 ? 'country' : 'countries'}` };
  if (e.lastTest && !e.lastTest.ok) return { tone: 'attention', words: 'Test did not pass' };
  if (e.lastTest?.ok) return { tone: 'progress', words: 'Test passed, no countries on' };
  if (c.fields.length && e.ready) return { tone: 'progress', words: 'Keys saved, not tested' };
  if (e.fieldsFilled.length) return { tone: 'attention', words: `${e.fieldsFilled.length} of ${c.fields.length} keys saved` };
  return { tone: 'none', words: 'No keys yet' };
}

const names = typeof Intl !== 'undefined' && 'DisplayNames' in Intl ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;

export function countryName(code: string): string {
  try {
    return names?.of(code) ?? code;
  } catch {
    return code;
  }
}
