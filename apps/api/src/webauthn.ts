import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';

/** A stored passkey: only its public half ever reaches YuhShi. */
export interface StoredPasskey {
  id: string;
  publicKey: string; // base64url
  counter: number;
  transports: string[];
}

/**
 * Passkeys (WebAuthn), Master Blueprint L4 and L17. Wrapped so tests can stand in for a phone;
 * production uses @simplewebauthn/server. User verification (face, fingerprint or PIN) is required.
 */
export interface WebAuthn {
  registrationOptions(input: { userId: string; userName: string; displayName: string; exclude: StoredPasskey[] }): Promise<{ challenge: string; options: unknown }>;
  verifyRegistration(input: { response: unknown; expectedChallenge: string }): Promise<StoredPasskey | null>;
  authenticationOptions(): Promise<{ challenge: string; options: unknown }>;
  verifyAuthentication(input: { response: unknown; expectedChallenge: string; passkey: StoredPasskey }): Promise<{ newCounter: number } | null>;
}

const b64u = {
  encode: (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  decode: (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};

export function realWebAuthn(config: { rpId: string; rpName: string; origins: string[] }): WebAuthn {
  return {
    async registrationOptions({ userId, userName, displayName, exclude }) {
      const options = await generateRegistrationOptions({
        rpName: config.rpName,
        rpID: config.rpId,
        userID: new TextEncoder().encode(userId),
        userName,
        userDisplayName: displayName,
        attestationType: 'none',
        excludeCredentials: exclude.map((p) => ({ id: p.id, transports: p.transports as never })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      return { challenge: options.challenge, options };
    },
    async verifyRegistration({ response, expectedChallenge }) {
      try {
        const result = await verifyRegistrationResponse({
          response: response as never,
          expectedChallenge,
          expectedOrigin: config.origins,
          expectedRPID: config.rpId,
          requireUserVerification: true,
        });
        if (!result.verified || !result.registrationInfo) return null;
        const c = result.registrationInfo.credential;
        return { id: c.id, publicKey: b64u.encode(c.publicKey), counter: c.counter, transports: (c.transports ?? []) as string[] };
      } catch {
        return null;
      }
    },
    async authenticationOptions() {
      const options = await generateAuthenticationOptions({ rpID: config.rpId, userVerification: 'required', allowCredentials: [] });
      return { challenge: options.challenge, options };
    },
    async verifyAuthentication({ response, expectedChallenge, passkey }) {
      try {
        const result = await verifyAuthenticationResponse({
          response: response as never,
          expectedChallenge,
          expectedOrigin: config.origins,
          expectedRPID: config.rpId,
          credential: { id: passkey.id, publicKey: b64u.decode(passkey.publicKey), counter: passkey.counter, transports: passkey.transports as never },
          requireUserVerification: true,
        });
        return result.verified ? { newCounter: result.authenticationInfo.newCounter } : null;
      } catch {
        return null;
      }
    },
  };
}
