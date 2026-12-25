import type { Metadata } from 'next';
import { href } from '@yuhshi/registers';
import { continueRules as R } from '@yuhshi/registers/continue';
import { PublicPage } from '../../../../components/PublicPage';
import { metadataFor } from '../../../../lib/seo';
import css from '../../../../components/continue-guide.module.css';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return metadataFor('developers-continue', lang);
}

const ISSUER = 'https://app.yuhshi.com';
/** An address that breaks only after a slash or a full stop, never inside a word. */
const brk = (s: string) => s.replace(/([/.])(?=[^/])/g, '$1\u200B');
const WEB = `// Any OpenID Connect library works. With openid-client (Node.js):
import * as client from 'openid-client';

const config = await client.discovery(new URL('${ISSUER}'), 'YOUR_CLIENT_ID', 'YOUR_SECRET');

// 1. Send the person to YuhShi.
const verifier = client.randomPKCECodeVerifier();
const url = client.buildAuthorizationUrl(config, {
  redirect_uri: 'https://example.com/auth/back',
  scope: 'openid profile email adult',
  code_challenge: await client.calculatePKCECodeChallenge(verifier),
  code_challenge_method: 'S256',
  state: client.randomState(),
  nonce: client.randomNonce(),
});

// 2. On https://example.com/auth/back, trade the code for tokens.
const tokens = await client.authorizationCodeGrant(config, currentUrl, { pkceCodeVerifier: verifier, expectedState: state, expectedNonce: nonce });
const person = tokens.claims(); // sub, name, preferred_username, picture, email, adult`;
const PHONE = `// iPhone: ASWebAuthenticationSession; Android: Custom Tabs (AppAuth for both).
// Register your app's own scheme as a return address, for example com.example.app:/auth,
// make the app without a secret, and always use PKCE.`;
const TV = `POST ${ISSUER}/v1/continue/device
client_id=YOUR_CLIENT_ID&scope=openid%20profile

// Show user_code and verification_uri on the screen, then ask the token address
// every "interval" seconds with grant_type=urn:ietf:params:oauth:grant-type:device_code.`;
const LOGOUT = `POST https://example.com/auth/logout
logout_token=eyJhbGciOiJFUzI1NiIs...   // a signed token with "sub" and the back-channel logout event`;

/** yuhshi.com/developers/continue (YuhDev): how a company adds Continue with YuhShi, read from the register so it never drifts. */
export default async function Developers({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  return (
    <PublicPage pageId="developers-continue" lang={lang} title="Continue with YuhShi for developers" className={`facts ${css.guide}`}>
      <p>Let people sign up or sign in to your app or site with their YuhShi account. It is free, it uses standard OpenID Connect, and people share only what they choose.</p>
      <p className={css.links}>
        <a className="button primary" href="https://app.yuhshi.com/developers/continue">Make your app</a>
        <a href={href('developers-button', lang)}>Get the button</a>
      </p>

      <h2>How it works</h2>
      <ol>
        <li>Make your app at {brk('app.yuhshi.com/developers/continue')} with your name, site and return addresses. You get a client ID, and a secret if your app has a server.</li>
        <li>While you build, it works for you and up to {R.limits.maxTestAccounts} test accounts you name.</li>
        <li>Prove your domain with a TXT record, add your privacy page, and send it for YuhShi&apos;s check. A person at YuhShi checks it and a second person approves it.</li>
        <li>Once it is live, anyone can continue with YuhShi. Each person sees what you ask for and can switch off anything but the sign-in itself.</li>
      </ol>

      <h2>Addresses</h2>
      <dl>
        <dt>Issuer</dt>
        <dd><code>{brk(`${ISSUER}`)}</code></dd>
        <dt>Discovery</dt>
        <dd><code>{brk(`${ISSUER}/.well-known/openid-configuration`)}</code></dd>
        <dt>Sign-in</dt>
        <dd><code>{brk(`${ISSUER}/v1/continue/authorize`)}</code></dd>
        <dt>Tokens</dt>
        <dd><code>{brk(`${ISSUER}/v1/continue/token`)}</code></dd>
        <dt>Person</dt>
        <dd><code>{brk(`${ISSUER}/v1/continue/userinfo`)}</code></dd>
        <dt>Keys</dt>
        <dd><code>{brk(`${ISSUER}/v1/continue/jwks`)}</code> (ES256, a new key every {R.limits.keyRotateDays} days)</dd>
        <dt>Revoke</dt>
        <dd><code>{brk(`${ISSUER}/v1/continue/revoke`)}</code></dd>
        <dt>TVs</dt>
        <dd><code>{brk(`${ISSUER}/v1/continue/device`)}</code></dd>
      </dl>

      <h2>What you can ask for</h2>
      <dl>
        {R.scopes.map((s) => (
          <div key={s.id} style={{ display: 'contents' }}>
            <dt><code>{s.id}</code></dt>
            <dd>{s.gives[0]!.toUpperCase() + s.gives.slice(1)}.</dd>
          </div>
        ))}
      </dl>
      <p>
        You get <code>sub</code>, different for every company, so it can&apos;t be used to match people across apps. With <code>email</code> most people give a forwarding address on {brk(R.addresses.relay)}: mail you send from your checked domains reaches them, and replies come back from that address. With <code>adult</code> you get <code>adult: true</code> or <code>false</code>, never a birth date or an ID.
      </p>
      <p>Messages, calls, contacts, location, payment details and how YuhShi ranks or matches people can never be asked for.</p>

      <h2>A website</h2>
      <pre className={css.code} data-part="scroll-row" tabIndex={0}><code>{WEB}</code></pre>
      <p>Codes last {R.limits.codeSeconds} seconds and work once; access tokens last {R.limits.accessMinutes} minutes; refresh tokens change each time they are used, and a connection unused for {R.limits.refreshUnusedDays} days ends by itself.</p>

      <h2>Phones and single-page apps</h2>
      <pre className={css.code} data-part="scroll-row" tabIndex={0}><code>{PHONE}</code></pre>

      <h2>TVs and devices without a browser</h2>
      <pre className={css.code} data-part="scroll-row" tabIndex={0}><code>{TV}</code></pre>

      <h2>When someone disconnects</h2>
      <p>Give YuhShi a logout address and it tells you, also when someone deletes their YuhShi account. Their tokens have already ended. Delete or keep your own account for them as your privacy page says.</p>
      <pre className={css.code} data-part="scroll-row" tabIndex={0}><code>{LOGOUT}</code></pre>

      <h2>Rules</h2>
      <ul>
        <li>Use only the official button, never redrawn, renamed or made to look like YuhShi.</li>
        <li>Ask only for what your app needs, and never sell or share what people give you.</li>
        <li>Send email to forwarding addresses only from your checked domains.</li>
        <li>YuhShi can switch an app off for everyone at once, and people can report an app from the Continue screen.</li>
      </ul>
      <p className={css.rules}>Continue with YuhShi is free for companies and people.</p>
    </PublicPage>
  );
}
