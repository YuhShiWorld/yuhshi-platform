/**
 * Continue with YuhShi (registers/continue.v1.json): the ask a company's app sent the browser here with. Read once as
 * the app starts, then the address is cleaned; someone who must sign in first comes back to it through "continue where
 * you left off", which keeps the address.
 */
import { Platform } from 'react-native';

export const ALLOW_PATH = '/continue';
export const DEVICE_PATH = '/continue/device';
let ask: string | null = null;
let device: string | null = null;

export function readContinueAsk(where: { pathname: string; search: string }): { ask: string | null; device: string | null } {
  const p = where.pathname.replace(/\/$/, '');
  const q = new URLSearchParams(where.search);
  if (p === ALLOW_PATH) return { ask: /^cva_[A-Za-z0-9_-]{10,40}$/.test(q.get('ask') ?? '') ? q.get('ask') : null, device: null };
  if (p === DEVICE_PATH) return { ask: null, device: (q.get('code') ?? '').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 8) || null };
  return { ask: null, device: null };
}
if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location) {
  ({ ask, device } = readContinueAsk(window.location));
  try {
    if (ask) localStorage.setItem('yuh_last_place', JSON.stringify({ path: `${ALLOW_PATH}?ask=${ask}`, at: Date.now() }));
  } catch {
    // Storage is off: the person presses the app's button again after signing in.
  }
}
export const continueAsk = () => ask ?? (Platform.OS === 'web' && typeof window !== 'undefined' ? readContinueAsk(window.location).ask : null);
export const deviceCode = () => device;
export const forgetContinueAsk = () => void (ask = null);

export type AskView = {
  ask: string;
  app: { id: string; name: string; site: string; siteHost: string; privacy: string | null; live: boolean };
  testing: boolean;
  wants: string[];
  had: { scopes: string[]; email: 'relay' | 'real' } | null;
  realEmail: string | null;
  adult: boolean;
  device: boolean;
};
export type Company = { id: string; name: string; siteHost: string; sees: string[]; email: 'relay' | 'real' | null; relay: string | null; relayOn: boolean; since: string; lastUsed: string; off: boolean };
export type DevApp = {
  id: string; name: string; site: string; privacy: string | null; returns: string[]; domains: string[]; logoutUrl: string | null; public: boolean; hasSecret: boolean; scopes: string[]; testers: string[];
  state: 'testing' | 'waiting' | 'checked' | 'live' | 'declined' | 'off'; declineReason: string | null; offReason: string | null; pending: Record<string, unknown> | null; domainTokens: Record<string, string>; issuer: string; discovery: string;
};
