/**
 * Real partners chosen per country (L21, D4). A partner is used only where it is switched on for that country on the
 * Connections page, in this server's environment, after a passing test; its keys come from the vault each time. The
 * order is the provider directory's (`registers/coverage.v1.json`), so Infobip is tried before Africa's Talking and
 * Twilio. If one fails, the next is tried. Where none is switched on, nothing is sent and the person is told plainly.
 */
import parsePhone from 'libphonenumber-js/max';
import {
  incodeIdentity,
  smileIdentity,
  textPartner,
  TextNotSent,
  vaultName,
  type IdentityCheckProvider,
  type IdentityOutcome,
  type JsonFetch,
  type PostFetch,
  type SmileIdType,
  type TextMessageProvider,
  type TextPurpose,
} from '@yuhshi/providers';
import { connectors, coverageFor } from '@yuhshi/registers/partners';
import type { Db } from '@yuhshi/db';
import { partnersOn } from './switches';
import type { SecretVault } from '@yuhshi/providers';

export interface PartnerContext {
  db: Db;
  vault: SecretVault;
  environment: 'test' | 'live';
  /** The server's fetch (tests pass their own). */
  fetch: unknown;
  siteOrigin: string;
}

/** Partners switched on for a slot in a country, in the directory's order. */
export async function switchedOn(p: PartnerContext, slot: 'text-messages' | 'identity-check' | 'card-payments' | 'local-payment-methods' | 'payouts', country: string): Promise<string[]> {
  let order: string[] = [];
  try {
    const entry = coverageFor(country)[slot];
    order = 'partners' in entry ? entry.partners : [];
  } catch {
    return [];
  }
  if (!order.length) return [];
  const rows = await p.db.query<{ connector_id: string }>(
    'SELECT connector_id FROM connections WHERE environment = $1 AND $2 = ANY(countries) AND last_test_ok = true',
    [p.environment, country.toUpperCase()],
  );
  const on = new Set(rows.map((r) => r.connector_id));
  // Switched off by staff (Console, Switches): the next partner for this place is used instead.
  return partnersOn(p.db, order.filter((id) => on.has(id)), country.toUpperCase());
}

/** A partner's keys for this environment, from the vault; null when any is missing. */
export async function creds(p: PartnerContext, connector: string): Promise<Record<string, string> | null> {
  const c = connectors.connectors.find((x) => x.id === connector);
  if (!c) return null;
  const out: Record<string, string> = {};
  for (const f of c.fields) {
    const v = await p.vault.get(vaultName(connector, p.environment, f.id));
    if (!v) return null;
    out[f.id] = v;
  }
  return out;
}

export class NoPartner extends Error {
  constructor(readonly country: string | null) {
    super(`No partner is switched on for ${country ?? 'this number'}.`);
  }
}

/** Text messages through the partners switched on for the number's country. */
export function partnerTextMessages(p: PartnerContext): TextMessageProvider & { lastTried: string[] } {
  const tried: string[] = [];
  return {
    name: 'partners',
    lastTried: tried,
    async send(input: { to: string; text: string; purpose: TextPurpose }) {
      tried.length = 0;
      const country = parsePhone(input.to)?.country ?? null;
      if (!country) throw new NoPartner(null);
      for (const id of await switchedOn(p, 'text-messages', country)) {
        const keys = await creds(p, id);
        const partner = keys ? textPartner(id, keys, p.fetch as unknown as PostFetch) : undefined;
        if (!partner) continue;
        tried.push(id);
        try {
          return await partner.send(input);
        } catch (err) {
          // The next partner gets a chance; a refused message is never retried with the same partner here.
          if (!(err instanceof TextNotSent)) throw err;
        }
      }
      throw new NoPartner(country);
    },
  };
}

type SmileConfig = { idTypes: SmileIdType[]; passCodes: string[] };
const smileConfig = (connectors.connectors.find((c) => c.id === 'smile-id') as { identityCheck?: SmileConfig } | undefined)?.identityCheck ?? { idTypes: [], passCodes: [] };

/** The Smile ID adapter with its keys, for checking callbacks; null when it is not connected here. */
export async function smilePartner(p: PartnerContext) {
  const keys = await creds(p, 'smile-id');
  if (!keys) return null;
  return smileIdentity(
    { partnerId: keys.partnerId!, apiKey: keys.apiKey! },
    {
      sandbox: p.environment === 'test',
      callbackUrl: `${connectors.webhookBase}/smile-id`,
      privacyUrl: `${p.siteOrigin}/en/privacy`,
      idTypes: smileConfig.idTypes,
      passCodes: smileConfig.passCodes,
    },
    p.fetch as unknown as JsonFetch,
  );
}

/** The ID check through the first identity partner switched on for the account's country. */
export function partnerIdentityCheck(p: PartnerContext): IdentityCheckProvider {
  const adapter = async (id: string): Promise<IdentityCheckProvider | null> => {
    if (id === 'smile-id') return smilePartner(p);
    if (id === 'incode') {
      const keys = await creds(p, 'incode');
      if (!keys) return null;
      return incodeIdentity({ apiKey: keys.apiKey!, baseUrl: keys.baseUrl!, flowId: keys.flowId!, ...(keys.clientId ? { clientId: keys.clientId } : {}) }, p.fetch as unknown as JsonFetch);
    }
    return null;
  };
  return {
    name: 'partners',
    async available(country) {
      return !!country && (await switchedOn(p, 'identity-check', country)).length > 0;
    },
    async start(input) {
      const country = input.country ?? null;
      for (const id of country ? await switchedOn(p, 'identity-check', country) : []) {
        const a = await adapter(id);
        if (a) return a.start(input);
      }
      throw new NoPartner(country);
    },
    async outcome(ref: string, realName: string): Promise<IdentityOutcome> {
      const a = await adapter(ref.split(':')[0] ?? '');
      return a ? a.outcome(ref, realName) : 'failed';
    },
  };
}

/** Where a partner's callback for YuhShi lands (connectors register `webhookBase`). */
export const callbackPath = (connector: string) => new URL(`${connectors.webhookBase}/${connector}`).pathname;
