import { describe, expect, it } from 'vitest';
import { africasTalkingText, incodeIdentity, infobipText, namesMatch, smileIdentity, smileSignature, TextNotSent, twilioText } from '../src';

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };

/** A fake partner: answers each call in turn and remembers what Yuhshi sent. */
function partner(answers: Array<{ status?: number; json: unknown }>) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    calls.push({ url, ...init });
    const a = answers.shift() ?? { status: 500, json: {} };
    const status = a.status ?? 200;
    return { ok: status < 300, status, json: async () => a.json };
  };
  return { calls, fetch };
}

describe('text-message partners (Sign-Up and Sign-In Framework, decision B)', () => {
  const msg = { to: '+2348031234567', text: '123456 is your Yuhshi code to sign in to Yuhshi.', purpose: 'sign-in-code' as const };

  it('Infobip: one message to its own address with the App key, number without the plus', async () => {
    const p = partner([{ json: { messages: [{ messageId: 'ib-1', status: { groupName: 'PENDING' } }] } }]);
    const sent = await infobipText({ apiKey: 'k', baseUrl: 'https://abc123.api.infobip.com/' }, p.fetch).send(msg);
    expect(sent.ref).toBe('infobip:ib-1');
    expect(p.calls[0]).toMatchObject({ url: 'https://abc123.api.infobip.com/sms/2/text/advanced', method: 'POST', headers: { authorization: 'App k' } });
    expect(JSON.parse(p.calls[0]!.body!)).toEqual({ messages: [{ destinations: [{ to: '2348031234567' }], text: msg.text }] });
  });

  it("Africa's Talking: form body with the apiKey header; sandbox has its own address", async () => {
    const p = partner([{ json: { SMSMessageData: { Recipients: [{ messageId: 'at-1', statusCode: 101 }] } } }]);
    expect((await africasTalkingText({ username: 'sandbox', apiKey: 'k' }, p.fetch).send(msg)).ref).toBe('africas-talking:at-1');
    expect(p.calls[0]!.url).toBe('https://api.sandbox.africastalking.com/version1/messaging');
    expect(p.calls[0]!.headers.apiKey).toBe('k');
    expect(new URLSearchParams(p.calls[0]!.body).get('to')).toBe('+2348031234567');
    const refused = partner([{ json: { SMSMessageData: { Recipients: [{ messageId: 'None', statusCode: 403 }] } } }]);
    await expect(africasTalkingText({ username: 'yuhshi', apiKey: 'k' }, refused.fetch).send(msg)).rejects.toBeInstanceOf(TextNotSent);
    expect(refused.calls[0]!.url).toBe('https://api.africastalking.com/version1/messaging');
  });

  it('Twilio: through the Messaging Service with basic auth', async () => {
    const p = partner([{ json: { sid: 'SM1', status: 'accepted' } }]);
    expect((await twilioText({ accountSid: 'AC1', authToken: 't', messagingServiceSid: 'MG1' }, p.fetch).send(msg)).ref).toBe('twilio:SM1');
    expect(p.calls[0]!.url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json');
    expect(p.calls[0]!.headers.authorization).toBe(`Basic ${btoa('AC1:t')}`);
    expect(Object.fromEntries(new URLSearchParams(p.calls[0]!.body))).toEqual({ To: msg.to, MessagingServiceSid: 'MG1', Body: msg.text });
  });

  it('fails in plain words, never with a key, and refuses numbers that are not international', async () => {
    const p = partner([{ status: 401, json: {} }]);
    const err = await infobipText({ apiKey: 'secret-key', baseUrl: 'x.api.infobip.com' }, p.fetch).send(msg).catch((e: Error) => e);
    expect(err).toBeInstanceOf(TextNotSent);
    expect(String(err)).not.toContain('secret-key');
    await expect(twilioText({ accountSid: 'AC1', authToken: 't', messagingServiceSid: 'MG1' }, partner([]).fetch).send({ ...msg, to: '08031234567' })).rejects.toThrow(/international/);
    await expect(twilioText({ accountSid: 'AC1', authToken: 't', messagingServiceSid: 'MG1' }, partner([]).fetch).send({ ...msg, text: 'x'.repeat(460) })).rejects.toThrow(/three parts/);
  });
});

describe('ID-check partners (decision F): only yes or no', () => {
  it('matches the same person written differently, and refuses a single shared word', () => {
    expect(namesMatch('Adanaya Chiamaka Eze', 'EZE, ADANAYA CHIAMAKA')).toBe(true);
    expect(namesMatch('José Álvarez Núñez', 'Jose Alvarez Nunez')).toBe(true);
    expect(namesMatch('Adanaya Eze', 'Adanaya Chiamaka Eze')).toBe(true);
    expect(namesMatch('Adanaya Eze', 'Ngozi Eze')).toBe(false);
    expect(namesMatch('Eze', 'Ngozi Eze')).toBe(false);
    expect(namesMatch('Madonna', 'madonna')).toBe(true);
    expect(namesMatch('', 'Ama')).toBe(false);
  });

  it('Incode: starts a session, gives its page, then compares the ID name with the real name', async () => {
    const p = partner([
      { json: { token: 'tok', interviewId: 'iv1' } },
      { json: { url: 'https://saas-onboarding.incodesmile.com/flow/iv1' } },
      { json: { overall: { status: 'OK' } } },
      { json: { name: { fullName: 'ADANAYA CHIAMAKA EZE' } } },
      { json: { overall: { status: 'OK' } } },
      { json: { name: { fullName: 'NGOZI OKAFOR' } } },
      { json: { overall: { status: 'FAIL' } } },
      { json: { overall: { status: 'MANUAL_PENDING' } } },
    ]);
    const incode = incodeIdentity({ apiKey: 'k', baseUrl: 'https://demo-api.incodesmile.com/', flowId: 'flow1' }, p.fetch);
    const s = await incode.start({ requestId: 'rcv_1', realName: 'Adanaya Eze', returnUrl: 'https://app.yuhshi.com/recover#id=rcv_1' });
    expect(s).toEqual({ ref: 'incode:iv1:tok', url: 'https://saas-onboarding.incodesmile.com/flow/iv1' });
    expect(p.calls[0]).toMatchObject({ url: 'https://demo-api.incodesmile.com/omni/start', headers: { 'x-api-key': 'k', 'api-version': '1.0' } });
    // The real name is never sent to the partner.
    expect(p.calls[0]!.body).not.toContain('Adanaya');
    expect(JSON.parse(p.calls[0]!.body!)).toMatchObject({ configurationId: 'flow1', externalCustomerId: 'rcv_1' });
    expect(p.calls[1]!.headers['X-Incode-Hardware-Id']).toBe('tok');
    expect(await incode.outcome(s.ref, 'Adanaya Eze')).toBe('match');
    expect(await incode.outcome(s.ref, 'Adanaya Eze')).toBe('no-match');
    expect(await incode.outcome(s.ref, 'Adanaya Eze')).toBe('no-match');
    expect(await incode.outcome(s.ref, 'Adanaya Eze')).toBe('pending');
  });

  it('Smile ID: signs its request like Smile ID, makes a single-use link and trusts only signed callbacks', async () => {
    const at = new Date('2026-12-03T10:00:00.000Z');
    // Worked out separately (Python hmac) the way Smile ID's docs describe.
    const want = 'I6ylfstjuZ82k/ZdN2TZp0VhYkeAKY7Vrk4xYuriy80=';
    expect(await smileSignature('smile-key', '1234', at.toISOString())).toBe(want);
    const p = partner([{ json: { link: 'https://links.usesmileid.com/1234/abc', ref_id: 'abc' } }]);
    const smile = smileIdentity(
      { partnerId: '1234', apiKey: 'smile-key' },
      {
        sandbox: true,
        callbackUrl: 'https://api.yuhshi.com/webhooks/smile-id',
        privacyUrl: 'https://yuhshi.com/en/privacy',
        idTypes: [
          { country: 'NG', id_type: 'NIN_V2', verification_method: 'biometric_kyc' },
          { country: 'ZA', id_type: 'NATIONAL_ID', verification_method: 'biometric_kyc' },
        ],
        passCodes: ['1020', '0810'],
        now: () => at,
      },
      p.fetch,
    );
    const s = await smile.start({ requestId: 'rcv_9', realName: 'Adanaya Eze', returnUrl: 'https://app.yuhshi.com/recover#id=rcv_9', country: 'NG' });
    expect(s).toEqual({ ref: 'smile-id:rcv_9', url: 'https://links.usesmileid.com/1234/abc' });
    const body = JSON.parse(p.calls[0]!.body!);
    expect(p.calls[0]!.url).toBe('https://testapi.smileidentity.com/v1/smile_links');
    expect(body).toMatchObject({ partner_id: '1234', signature: want, is_single_use: true, user_id: 'rcv_9', id_types: [{ country: 'NG' }] });
    expect(p.calls[0]!.body).not.toContain('Adanaya');
    const signed = { timestamp: at.toISOString(), signature: want, PartnerParams: { user_id: 'rcv_9' }, ResultCode: '1020', FullName: 'EZE ADANAYA' };
    expect(await smile.verifyCallback(signed)).toBe(true);
    expect(await smile.verifyCallback({ ...signed, signature: 'forged' })).toBe(false);
    expect(smile.callbackRef(signed)).toBe('rcv_9');
    expect(smile.callbackOutcome(signed, 'Adanaya Eze')).toBe('match');
    expect(smile.callbackOutcome({ ...signed, FullName: 'NGOZI OKAFOR' }, 'Adanaya Eze')).toBe('no-match');
    expect(smile.callbackOutcome({ ...signed, ResultCode: '1022' }, 'Adanaya Eze')).toBe('no-match');
    expect(smile.callbackOutcome({ ...signed, FullName: undefined }, 'Adanaya Eze')).toBe('failed');
    await expect(smile.start({ requestId: 'rcv_10', realName: 'x', returnUrl: 'https://app.yuhshi.com/recover', country: 'BR' })).rejects.toThrow(/no ID type/);
  });
});
