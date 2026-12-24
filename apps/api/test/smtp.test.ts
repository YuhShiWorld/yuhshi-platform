/** Real email through any email company (build session M1), against a pretend server that speaks SMTP. */
import { describe, expect, it } from 'vitest';
import { MemoryVault, vaultName, type EmailProvider } from '@yuhshi/providers';
import { ConnectedEmail, headerWords, SmtpEmailProvider, smtpFromSettings, type SmtpWire } from '../src/smtp';

function server(refuse: Record<string, string> = {}) {
  const said: string[] = [];
  let tell: (t: string) => void = () => {};
  let inData = false;
  let mail = '';
  const answer = (t: string) => queueMicrotask(() => tell(t));
  const wire: SmtpWire = {
    onData: (l) => {
      tell = l;
      answer('220 mail.example ready\r\n');
    },
    onEnd: () => {},
    close: () => said.push('closed'),
    write: (t) => {
      if (inData) {
        mail = t;
        inData = false;
        return answer(refuse.END ?? '250 queued\r\n');
      }
      said.push(t.trim());
      const word = t.split(/[ \r]/)[0]!;
      if (word === 'DATA') inData = true;
      // The greeting comes in two pieces, as over a real connection.
      if (word === 'EHLO') return answer('250-mail.example\r\n'), queueMicrotask(() => queueMicrotask(() => tell('250 AUTH PLAIN LOGIN\r\n')));
      answer(refuse[word] ?? ({ AUTH: '235 ok\r\n', DATA: '354 go on\r\n' }[word] ?? '250 ok\r\n'));
    },
  };
  return { wire, said, mail: () => mail };
}
const settings = { host: 'mail.example', user: 'yuhshi', password: 'secret-word' };
const bodyOf = (mail: string) => Buffer.from(mail.split('\r\n\r\n')[1]!.replace(/\r\n\.?$/g, '').replace(/\s/g, ''), 'base64').toString('utf8');

describe('SMTP', () => {
  it('sends one email, signed in, with words in any script whole', async () => {
    const s = server();
    await new SmtpEmailProvider(settings, () => s.wire, () => new Date('2026-12-24T00:00:00Z')).send({ from: 'no-reply', to: 'ama@example.com', subject: 'ردّ عليك YuhSupport (YS-4K7QW2) مع رسالة طويلة جدًا', text: 'مرحبًا Ama\n.\nBye' });
    expect(s.said.map((x) => x.split(' ')[0])).toEqual(['EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'QUIT', 'closed']);
    expect(s.said[3]).toBe('RCPT TO:<ama@example.com>');
    expect(bodyOf(s.mail())).toBe('مرحبًا Ama\n.\nBye');
    expect(s.mail()).toContain('Date: Thu, 24 Dec 2026 00:00:00 +0000');
    const subject = /Subject: ([\s\S]*?)\r\nDate/.exec(s.mail())![1]!;
    expect(subject.split('\r\n ').every((x) => x.length <= 75)).toBe(true);
    expect(subject.split('\r\n ').map((x) => Buffer.from(x.slice(10, -2), 'base64').toString('utf8')).join('')).toBe('ردّ عليك YuhSupport (YS-4K7QW2) مع رسالة طويلة جدًا');
  });
  it('never lets typed words add a header or another address', async () => {
    const s = server();
    const p = new SmtpEmailProvider(settings, () => s.wire);
    await p.send({ from: 'no-reply', to: 'ama@example.com', subject: 'Hello\r\nBcc: all@example.com', text: 'x' });
    expect(s.mail()).toContain('Subject: Hello Bcc: all@example.com\r\n');
    await expect(p.send({ from: 'no-reply', to: 'a@example.com>\r\nRCPT TO:<b@example.com', subject: 'x', text: 'x' })).rejects.toThrow('not an email address');
  });
  it('sends both forms, and says plainly what was refused, never the password', async () => {
    const s = server();
    await new SmtpEmailProvider(settings, () => s.wire).send({ from: 'updates', to: 'ama@example.com', subject: 'News', text: 'Plain', html: '<p>Laid out</p>', unsubscribeUrl: 'https://yuhshi.com/stop' });
    expect(s.mail()).toContain('multipart/alternative');
    expect(s.mail()).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
    const no = server({ AUTH: '535 5.7.8 wrong secret-word\r\n' });
    const e = await new SmtpEmailProvider(settings, () => no.wire).send({ from: 'no-reply', to: 'ama@example.com', subject: 'x', text: 'x' }).catch((x: Error) => x);
    expect((e as Error).message).toBe('The email server refused the user name or password (535).');
    expect(no.said.at(-1)).toBe('closed');
  });
  it('is off until an email company is connected', () => {
    expect(smtpFromSettings({})).toBeNull();
    expect(() => smtpFromSettings({ SMTP_HOST: 'mail.example' })).toThrow('user name and a password');
    expect(headerWords('Plain words')).toBe('Plain words');
  });
});

it('the email company connected in the Console is used within a minute, and the fallback until then', async () => {
  const vault = new MemoryVault();
  const sent: string[] = [];
  const by = (name: string): EmailProvider => ({ name, send: async () => void sent.push(name) });
  let clock = 0;
  const mail = new ConnectedEmail(vault, 'test', by('none'), (s) => by(`${s.host}:${s.port}:${s.user}`), () => clock);
  const letter = {} as Parameters<EmailProvider['send']>[0];
  await mail.send(letter);
  for (const [k, v] of [['host', 'smtp.example.com'], ['port', '465'], ['user', 'yuhshi'], ['password', 'secret']] as const) await vault.put(vaultName('email-company', 'test', k), v);
  await mail.send(letter);
  clock = 61_000;
  await mail.send(letter);
  expect(sent).toEqual(['none', 'none', 'smtp.example.com:465:yuhshi']);
});
