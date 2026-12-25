import { connect as tlsConnect } from 'node:tls';
import { randomUUID } from 'node:crypto';
import { render, vaultName, type EmailProvider, type OutgoingEmail, type SentEmail, type SecretVault } from '@yuhshi/providers';

/**
 * Real email through any email company, by SMTP over TLS (build session M1, owner 2026-12-24: "Finish this"). Every
 * company gives a server name, a user name and a password: those come from the server's settings, never from code.
 * Written here with Node alone, so no new library is needed.
 */
export interface SmtpSettings { host: string; port?: number; user: string; password: string }
/** What the client needs of a connection; tests give their own. */
export interface SmtpWire { write(text: string): void; onData(l: (text: string) => void): void; onEnd(l: (why: Error) => void): void; close(): void }

const TIMEOUT = 20_000;
const tls = (s: SmtpSettings): SmtpWire => {
  const socket = tlsConnect({ host: s.host, port: s.port ?? 465, servername: s.host, minVersion: 'TLSv1.2' });
  socket.setEncoding('utf8');
  socket.setTimeout(TIMEOUT, () => socket.destroy(new Error('The email server did not answer.')));
  return {
    write: (t) => void socket.write(t),
    onData: (l) => void socket.on('data', l),
    onEnd: (l) => {
      socket.on('error', l);
      socket.on('close', () => l(new Error('The email server closed the connection.')));
    },
    close: () => socket.destroy(),
  };
};

/** Nothing a person typed may start a new line in the headers or an address. */
const one = (s: string) => s.replace(/[\r\n\0]+/g, ' ').trim();
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const lines = (s: string) => (b64(s).match(/.{1,76}/g) ?? ['']).join('\r\n');
/** A header with other than plain letters, in pieces of at most 75 characters that never cut a letter in two (RFC 2047). */
export function headerWords(text: string): string {
  const t = one(text);
  if (/^[\x20-\x7e]*$/.test(t) && t.length < 200) return t;
  const parts: string[] = [];
  let part = '';
  for (const ch of t) {
    if (Buffer.byteLength(part + ch, 'utf8') > 42) {
      parts.push(part);
      part = '';
    }
    part += ch;
  }
  if (part) parts.push(part);
  return parts.map((p) => `=?UTF-8?B?${b64(p)}?=`).join('\r\n ');
}
const ADDRESS = /^[^\s<>@,;:"\\]+@[^\s<>@,;:"\\]+$/;

/** The message as it goes over the wire. */
export function mimeOf(m: SentEmail, now: Date, id: string = randomUUID()): string {
  const domain = m.from.split('@')[1]!;
  const head = [`From: YuhShi <${m.from}>`, `To: <${m.to}>`, `Subject: ${headerWords(m.subject)}`, `Date: ${now.toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${id}@${domain}>`, 'MIME-Version: 1.0'];
  if (m.replyTo) head.push(`Reply-To: <${one(m.replyTo)}>`);
  // Automatic emails say so, so out-of-office answers don't come back to them.
  head.push('Auto-Submitted: auto-generated');
  for (const [k, v] of Object.entries(m.headers ?? {})) head.push(`${k}: ${one(v)}`);
  const text = ['Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', lines(m.text)];
  if (!m.html) return [...head, ...text, ''].join('\r\n');
  const edge = `yuhshi-${id}`;
  return [...head, `Content-Type: multipart/alternative; boundary="${edge}"`, '', `--${edge}`, ...text, `--${edge}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', lines(m.html), `--${edge}--`, ''].join('\r\n');
}

export class SmtpEmailProvider implements EmailProvider {
  readonly name = 'smtp';
  constructor(private readonly settings: SmtpSettings, private readonly open: (s: SmtpSettings) => SmtpWire = tls, private readonly now: () => Date = () => new Date()) {
    if (!settings.host || !settings.user || !settings.password) throw new Error('Email needs a server, a user name and a password');
  }

  async send(email: OutgoingEmail): Promise<void> {
    const m = render(email);
    if (!ADDRESS.test(m.to) || !ADDRESS.test(m.from)) throw new Error('That is not an email address');
    const wire = this.open(this.settings);
    let got = '';
    let wake: (() => void) | null = null;
    let broken: Error | null = null;
    wire.onData((t) => {
      got += t;
      wake?.();
    });
    wire.onEnd((e) => {
      broken ??= e;
      wake?.();
    });
    /** One whole answer: its last line has a space after the number. */
    const answer = async (want: number, said: string): Promise<string> => {
      const until = Date.now() + TIMEOUT;
      for (;;) {
        const m2 = /(?:^|\r?\n)(\d{3}) [^\n]*\r?\n$/.exec(got);
        if (m2) {
          const whole = got;
          got = '';
          // The server's own words can hold an address, so only its number is told.
          if (Math.floor(Number(m2[1]) / 100) !== want) throw new Error(`The email server refused ${said} (${m2[1]}).`);
          return whole;
        }
        if (broken) throw broken;
        if (Date.now() > until) throw new Error('The email server did not answer.');
        await new Promise<void>((r) => {
          const t = setTimeout(r, 1000);
          wake = () => {
            clearTimeout(t);
            r();
          };
        });
        wake = null;
      }
    };
    const say = async (line: string, want: number, said: string) => {
      wire.write(`${line}\r\n`);
      return answer(want, said);
    };
    try {
      await answer(2, 'the connection');
      await say('EHLO yuhshi.com', 2, 'the greeting');
      await say(`AUTH PLAIN ${b64(`\0${this.settings.user}\0${this.settings.password}`)}`, 2, 'the user name or password');
      await say(`MAIL FROM:<${m.from}>`, 2, 'the sender');
      await say(`RCPT TO:<${m.to}>`, 2, 'the address');
      await say('DATA', 3, 'the message');
      // A line that is only a dot would end the message early (RFC 5321, 4.5.2).
      await say(`${mimeOf(m, this.now()).replace(/^\./gm, '..')}\r\n.`, 2, 'the message');
      wire.write('QUIT\r\n');
    } finally {
      wire.close();
    }
  }
}

/** From the server's settings; null while no email company is connected. */
export function smtpFromSettings(env: Record<string, string | undefined>): SmtpEmailProvider | null {
  if (!env.SMTP_HOST) return null;
  return new SmtpEmailProvider({ host: env.SMTP_HOST, ...(env.SMTP_PORT ? { port: Number(env.SMTP_PORT) } : {}), user: env.SMTP_USER ?? '', password: env.SMTP_PASSWORD ?? '' });
}

/**
 * The email company staff connected in the Console (registers/connectors.v1.json `email-company`), read again within a
 * minute of a change; the settings above, or `none`, while nobody has.
 */
export class ConnectedEmail implements EmailProvider {
  readonly name = 'connected';
  private kept: { at: number; provider: EmailProvider } | null = null;
  constructor(private readonly vault: Pick<SecretVault, 'get'>, private readonly environment: 'test' | 'live', private readonly none: EmailProvider, private readonly make: (s: SmtpSettings) => EmailProvider = (s) => new SmtpEmailProvider(s), private readonly now: () => number = Date.now) {}
  private async provider(): Promise<EmailProvider> {
    if (this.kept && this.now() - this.kept.at < 60_000) return this.kept.provider;
    const [host, port, user, password] = await Promise.all(['host', 'port', 'user', 'password'].map((f) => this.vault.get(vaultName('email-company', this.environment, f)).catch(() => undefined)));
    const provider = host && user && password ? this.make({ host, user, password, ...(Number(port) ? { port: Number(port) } : {}) }) : this.none;
    this.kept = { at: this.now(), provider };
    return provider;
  }
  async send(email: OutgoingEmail): Promise<void> {
    return (await this.provider()).send(email);
  }
}
