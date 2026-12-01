'use client';

import { useState } from 'react';
import { call, type Gate } from '../lib/api';
import { assertionToJSON, passkeysSupported, requestOptionsFromJSON } from '../lib/webauthn';

const WORDS: Record<Gate, { title: string; body: string }> = {
  'signed-out': { title: 'Sign in to the private side', body: 'Staff sign in with their passkey. Keys and partner settings are only shown here.' },
  'needs-passkey': { title: 'Your passkey is needed', body: 'You signed in with an email link. The private side opens only with your passkey.' },
  'not-staff': { title: 'There is nothing here', body: 'This page is for Yuhshi staff.' },
  offline: { title: 'You are offline', body: 'Connect to the internet, then try again. Nothing was changed.' },
  error: { title: 'This did not load', body: 'Nothing was changed.' },
};

export function SignIn({ gate, message, onSignedIn, onRetry }: { gate: Gate; message: string; onSignedIn: () => void; onRetry: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const words = WORDS[gate];
  const canSignIn = gate === 'signed-out' || gate === 'needs-passkey';

  const signIn = async () => {
    setError('');
    if (!passkeysSupported()) return setError('This browser cannot use passkeys. Open this page in a current browser on your phone or computer.');
    setBusy(true);
    try {
      const start = await call<{ challengeId: string; options: Parameters<typeof requestOptionsFromJSON>[0] }>('POST', '/v1/auth/passkey/options', {});
      if (!start.ok) return setError(start.message);
      let cred: Credential | null = null;
      try {
        cred = await navigator.credentials.get({ publicKey: requestOptionsFromJSON(start.options) });
      } catch {
        return setError('The passkey request was closed or timed out. Try again.');
      }
      if (!cred) return setError('No passkey was chosen. Try again.');
      const done = await call('POST', '/v1/auth/passkey/finish', {
        challengeId: start.challengeId,
        response: assertionToJSON(cred as PublicKeyCredential),
        deviceName: 'Staff console',
        cookie: true,
      });
      if (!done.ok) return setError(done.message);
      onSignedIn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="gate">
      <img src="/staff/yuhshi-favicon-light.svg" alt="" width={48} height={48} />
      <h1>{words.title}</h1>
      <p className="muted">{gate === 'error' && message ? message : words.body}</p>
      {canSignIn ? (
        <button type="button" className="button primary" onClick={() => void signIn()} disabled={busy} aria-busy={busy}>
          {busy ? 'Working' : 'Sign in with your passkey'}
        </button>
      ) : gate === 'not-staff' ? (
        <a className="button primary" href="/">
          Go to Yuhshi
        </a>
      ) : (
        <button type="button" className="button primary" onClick={onRetry}>
          Try again
        </button>
      )}
      {error ? (
        <p className="message attention" role="alert">
          {error}
        </p>
      ) : null}
    </main>
  );
}
