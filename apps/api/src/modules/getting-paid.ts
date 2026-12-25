import type { FastifyInstance, FastifyReply } from 'fastify';
import { money, newId } from '@yuhshi/contracts';
import { IdentityCheckError, namesMatch, PartnerRefused } from '@yuhshi/providers';
import { billing as B } from '@yuhshi/registers/billing';
import { appOrigin, requireSession, requireUser } from '../auth';
import { callbackPath, NoPartner, smilePartner } from '../partners';
import { carryOn, forgetPayee, freeFrom, held, identityOf, nameHash, partnerCalled, partnerIn, payeeOf, quote, readyMoney, setIdentity, startPayout, type Payee, type Payout } from '../payouts';
import { inLocal, localMoney } from '../rates';
import { seal, unseal } from '../seal';
import { fail, type AppContext } from '../server';
import { cleanPhone, contactsMissing, requireBothContacts, requireConfirmed, requireNotRestricted } from '../sign-in';
import { sellerCheckPassed } from './market';

/**
 * YuhWallet, Getting paid (registers/billing.v1.json payouts): who they are (checked by a licensed partner), where their
 * money goes, and sending it. Only they see it. YuhShi hands the account or phone number on to the partner and keeps
 * only its last digits; every change asks them to confirm it's them and waits a day before money goes there.
 */
const P = B.payouts;
const HOUR = 3_600_000;
const iso = (d: string | Date) => new Date(d).toISOString();
type Me = { country: string | null; real_name: string | null; age_checked_at: string | null; email: string | null; email_confirmed_at: string | Date | null; phone_confirmed_at: string | Date | null };

export function gettingPaidModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const me = async (id: string) => (await ctx.db.query<Me>('SELECT country, real_name, age_checked_at, email, email_confirmed_at, phone_confirmed_at FROM users WHERE id = $1', [id]))[0]!;
    /** When money may go: a day after new details, or after a new email address or phone number. */
    const from = (payee: Payee, u: Me) => new Date(Math.max(new Date(payee.usable_from).getTime(), ...[u.email_confirmed_at, u.phone_confirmed_at].map((d) => (d ? new Date(d).getTime() + P.newDetailsWaitHours * HOUR : 0))));

    /** Details on the partner's own page: whether they are finished there. */
    async function fresh(payee: Payee | null): Promise<Payee | null> {
      if (!payee || payee.ready) return payee;
      const token = await unseal(ctx.vault, payee.sealed);
      const s = token ? await (await partnerCalled(ctx, payee.partner))?.accountStands(token).catch(() => null) : null;
      if (!s?.ready) return payee;
      const now = ctx.now();
      await ctx.db.query('UPDATE pay_payees SET ready = true, problem = false, usable_from = $2 WHERE user_id = $1 AND NOT ready', [payee.user_id, new Date(now.getTime() + P.newDetailsWaitHours * HOUR).toISOString()]);
      await sellerCheckPassed(ctx.db, payee.user_id, 'payout', now);
      if (s.identity) await sellerCheckPassed(ctx.db, payee.user_id, 'identity', now);
      return payeeOf(ctx.db, payee.user_id);
    }

    async function look(userId: string) {
      const u = await me(userId);
      const payee = await fresh(await payeeOf(ctx.db, userId));
      const partner = payee ? await partnerCalled(ctx, payee.partner) : u.country ? await partnerIn(ctx, u.country) : null;
      const ready = await readyMoney(ctx.db, userId);
      const total = ready.sales + ready.points + ready.gifts;
      const m = await localMoney(ctx.db, ctx.now(), payee?.country ?? u.country);
      const page = partner?.setUp === 'page';
      // On the partner's own page they also say who they are; elsewhere the identity partner asks.
      const identity = page ? (payee?.ready ? 'passed' : 'none') : await identityOf(ctx, userId, u.real_name);
      const check = ctx.providers.identityCheck;
      const renamed = !!payee && (!u.real_name || nameHash(u.real_name) !== payee.name_hash);
      const usable = payee ? from(payee, u) : null;
      const rows = await ctx.db.query<Payout>('SELECT * FROM pay_payouts WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20', [userId]);
      const going = rows.some((r) => r.status === 'looking' || r.status === 'sending');
      const can = !!payee?.ready && !payee.problem && !renamed && identity === 'passed' && !going && total >= P.minimumUsd * 100;
      let q: Awaited<ReturnType<typeof quote>> | 'unknown' = null;
      if (can && partner) q = await quote(ctx, partner, payee, total).catch(() => 'unknown' as const);
      return {
        ok: true,
        test: ctx.environment === 'test',
        open: !!partner,
        setUp: partner?.setUp ?? null,
        needs: [...(u.age_checked_at ? [] : ['age']), ...(u.real_name ? [] : ['name']), ...(await contactsMissing(ctx.db, userId))],
        realName: u.real_name,
        identity,
        identityHere: page || (!!check && (!check.available || (await check.available(u.country)))),
        payee: payee ? { place: payee.place, kind: payee.kind, last4: payee.last4, ready: payee.ready, problem: payee.problem || renamed, from: usable && usable > ctx.now() ? usable.toISOString() : null } : null,
        ready: { usdMinor: total, salesMinor: ready.sales, pointsMinor: ready.points, giftsMinor: ready.gifts, localMinor: inLocal(total, m), currency: m.currency },
        // Sales a buyer's bank is looking at: theirs again, or not, when it has decided.
        bankLooksMinor: Number((await ctx.db.query<{ n: number | string }>("SELECT coalesce(sum(amount_minor), 0) AS n FROM pay_seller_credits WHERE user_id = $1 AND status = 'asked-back'", [userId]))[0]!.n),
        minimumMinor: P.minimumUsd * 100,
        held: await held(ctx, userId),
        going,
        // `rate`: there is no fresh exchange rate for their money, so nothing can be sent yet. `ask`: the partner isn't answering.
        ...(can ? (q === 'unknown' ? { waits: 'ask' } : q ? { quote: { free: q.free, freeFromMinor: freeFrom(payee!.country), look: !rows.some((r) => r.status === 'sent' && new Date(r.created_at) > new Date(payee!.set_at)) || total > P.lookAboveUsd * 100, feeMinor: q.feeMinor, sendMinor: q.send.minor, sendCurrency: q.send.currency } } : { waits: 'rate' }) : {}),
        payouts: rows.map((r) => ({ id: r.id, status: r.status, why: r.why === 'details' ? 'details' : null, sendMinor: Number(r.send_minor), sendCurrency: r.send_currency, usdMinor: r.usd_minor, feeMinor: r.free ? 0 : r.fee_minor, place: r.place, last4: r.last4, at: iso(r.done_at ?? r.created_at) })),
      };
    }

    app.get('/v1/me/getting-paid', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      return userId ? reply.send(await look(userId)) : reply;
    });

    /** Before anything about their money is changed. */
    async function may(req: Parameters<typeof requireSession>[2], reply: FastifyReply): Promise<{ userId: string; u: Me & { country: string; real_name: string } } | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      const u = await me(s.userId);
      const no = (code: Parameters<typeof fail>[1], words: string) => {
        void fail(reply, code, words);
        return null;
      };
      if (!u.age_checked_at) return no('ageCheckNeeded', 'Finish the age check first.');
      if (!u.country) return no('conflict', 'Choose your country in Settings first.');
      if (!u.real_name) return no('conflict', 'Add your real name first. Money only goes to an account in your own name.');
      if (!(await requireBothContacts(ctx.db, s.userId, reply)) || !(await requireNotRestricted(ctx.db, ctx.now(), s.userId, reply)) || !(await requireConfirmed(ctx.db, ctx.now(), s.sessionId, reply))) return null;
      return { userId: s.userId, u: u as Me & { country: string; real_name: string } };
    }
    const busy = async (userId: string) => (await ctx.db.query("SELECT 1 FROM pay_payouts WHERE user_id = $1 AND status IN ('looking', 'sending')", [userId])).length > 0;
    const GOING = 'Money is on its way to you now. You can change this once it has arrived.';
    const NOT_OPEN = 'Getting paid isn’t open in your country yet. What you earn stays yours and is kept for you.';
    const SILENT = 'Our payment partner isn’t answering right now. Nothing was changed. Try again in a moment.';

    app.post('/v1/me/getting-paid/identity', async (req, reply) => {
      const p = await may(req, reply);
      if (!p) return reply;
      if ((await identityOf(ctx, p.userId, p.u.real_name)) === 'passed') return fail(reply, 'conflict', 'This is done already.');
      const tries = await ctx.db.query('SELECT 1 FROM pay_identity WHERE user_id = $1 AND at > $2', [p.userId, new Date(ctx.now().getTime() - 24 * HOUR).toISOString()]);
      // Each check costs YuhShi a fee, and someone trying other people's papers is slowed down.
      if (tries.length >= 3) return fail(reply, 'rateLimited', 'You’ve tried this three times today. Try again tomorrow, or ask for help.');
      const check = ctx.providers.identityCheck;
      if (!check) return fail(reply, 'unavailable', NOT_OPEN);
      const id = newId('payIdentity', ctx.now().getTime());
      let started: { ref: string; url: string };
      try {
        started = await check.start({ requestId: id, realName: p.u.real_name, returnUrl: `${appOrigin(ctx.siteOrigin)}/profile/getting-paid`, country: p.u.country, purpose: 'getting-paid' });
      } catch (err) {
        if (err instanceof NoPartner) return fail(reply, 'unavailable', NOT_OPEN);
        if (err instanceof IdentityCheckError) return fail(reply, 'unavailable', SILENT);
        throw err;
      }
      await ctx.db.query("INSERT INTO pay_identity (id, user_id, status, sealed_ref, name_hash, at) VALUES ($1, $2, 'checking', $3, $4, $5)", [id, p.userId, await seal(ctx.vault, started.ref), nameHash(p.u.real_name), ctx.now().toISOString()]);
      return reply.send({ ok: true, next: started.url });
    });

    // Smile ID sends its answer here, signed. The name on the paper is compared and dropped; only yes or no is kept.
    app.post<{ Body: Record<string, unknown> }>(`${callbackPath('smile-id')}/getting-paid`, async (req, reply) => {
      const smile = await smilePartner({ db: ctx.db, vault: ctx.vault, environment: ctx.environment, fetch: ctx.fetch, siteOrigin: ctx.siteOrigin });
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!smile) return reply.status(404).send({ ok: false });
      if (!(await smile.verifyCallback(body))) return reply.status(401).send({ ok: false });
      const r = (await ctx.db.query<{ id: string; user_id: string; name_hash: string; real_name: string | null }>("SELECT i.id, i.user_id, i.name_hash, u.real_name FROM pay_identity i JOIN users u ON u.id = i.user_id WHERE i.id = $1 AND i.status = 'checking'", [smile.callbackRef(body) ?? '']))[0];
      if (r) {
        // Their real name was changed while the check was open: it was for another name.
        const o = r.real_name && nameHash(r.real_name) === r.name_hash ? smile.callbackOutcome(body, r.real_name) : 'no-match';
        if (o !== 'pending') await setIdentity(ctx, r.id, r.user_id, o === 'match' ? 'passed' : o);
      }
      return reply.send({ ok: true });
    });

    app.get<{ Querystring: { place?: string } }>('/v1/me/getting-paid/places', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const { country } = await me(userId);
      const partner = country ? await partnerIn(ctx, country) : null;
      if (!partner || !country) return fail(reply, 'unavailable', NOT_OPEN);
      try {
        return reply.send(req.query.place ? { ok: true, branches: await partner.branches(String(req.query.place), country) } : { ok: true, places: await partner.places(country) });
      } catch {
        return fail(reply, 'unavailable', SILENT);
      }
    });

    /** The partner's own page (Stripe): opened again as often as needed until everything there is done. */
    app.post('/v1/me/getting-paid/page', async (req, reply) => {
      const p = await may(req, reply);
      if (!p) return reply;
      if (await busy(p.userId)) return fail(reply, 'conflict', GOING);
      const was = await payeeOf(ctx.db, p.userId);
      const partner = await partnerIn(ctx, p.u.country);
      if (!partner || partner.setUp !== 'page') return fail(reply, 'unavailable', NOT_OPEN);
      const now = ctx.now();
      try {
        const same = was && was.partner === partner.name && was.country === p.u.country && was.name_hash === nameHash(p.u.real_name);
        const token = (same ? await unseal(ctx.vault, was.sealed) : null) ?? (await partner.openAccount({ userId: p.userId, country: p.u.country, email: p.u.email! }));
        // Their details can be changed on that page, so it counts as new until the partner says it is finished again.
        await ctx.db.query(
          `INSERT INTO pay_payees (user_id, partner, country, sealed, name_hash, set_at, usable_from) VALUES ($1, $2, $3, $4, $5, $6, $6)
           ON CONFLICT (user_id) DO UPDATE SET partner = $2, country = $3, sealed = $4, name_hash = $5, place = NULL, kind = NULL, last4 = NULL, name_checked = false, ready = false, problem = false, set_at = $6, usable_from = $6`,
          [p.userId, partner.name, p.u.country, await seal(ctx.vault, token), nameHash(p.u.real_name), now.toISOString()],
        );
        return reply.send({ ok: true, next: await partner.accountPage(token, `${appOrigin(ctx.siteOrigin)}/profile/getting-paid`) });
      } catch (err) {
        app.log.warn({ cause: String(err) }, 'payout page not opened');
        return fail(reply, 'unavailable', SILENT);
      }
    });

    app.put<{ Body: { place?: unknown; branch?: unknown; account?: unknown } }>('/v1/me/getting-paid/details', async (req, reply) => {
      const p = await may(req, reply);
      if (!p) return reply;
      if (await busy(p.userId)) return fail(reply, 'conflict', GOING);
      const { country, real_name: name } = p.u;
      const partner = await partnerIn(ctx, country);
      if (!partner || partner.setUp !== 'form') return fail(reply, 'unavailable', NOT_OPEN);
      if ((await identityOf(ctx, p.userId, name)) !== 'passed') return fail(reply, 'conflict', 'Confirm who you are first.', { field: 'identity' });
      const tries = await ctx.db.query<{ n: number }>('SELECT tries AS n FROM pay_payee_tries WHERE user_id = $1 AND day = $2', [p.userId, ctx.now().toISOString().slice(0, 10)]);
      if ((tries[0]?.n ?? 0) >= 10) return fail(reply, 'rateLimited', 'You’ve tried this many times today. Try again tomorrow, or ask for help.');
      try {
        const place = (await partner.places(country)).find((x) => x.id === req.body?.place);
        if (!place) return fail(reply, 'invalid', 'Choose your bank or mobile money.', { field: 'place' });
        const branch = place.branches ? (await partner.branches(place.id, country)).find((b) => b.id === req.body?.branch) : undefined;
        if (place.branches && !branch) return fail(reply, 'invalid', 'Choose your branch.', { field: 'branch' });
        const typed = typeof req.body?.account === 'string' ? req.body.account.replace(/[\s-]/g, '') : '';
        // Mobile money: the number with its country's code and no plus, as the partner wants it.
        const account = place.kind === 'mobile' ? (cleanPhone(typed, country)?.slice(1) ?? '') : /^[A-Za-z0-9]{5,34}$/.test(typed) ? typed.toUpperCase() : '';
        if (!account) return fail(reply, 'invalid', place.kind === 'mobile' ? 'This phone number doesn’t look right.' : 'This account number doesn’t look right.', { field: 'account' });
        await ctx.db.query('INSERT INTO pay_payee_tries (user_id, day, tries) VALUES ($1, $2, 1) ON CONFLICT (user_id) DO UPDATE SET tries = CASE WHEN pay_payee_tries.day = $2 THEN pay_payee_tries.tries + 1 ELSE 1 END, day = $2', [p.userId, ctx.now().toISOString().slice(0, 10)]);
        let checked = false;
        if (P.ownerKnownIn.includes(country)) {
          let owner: string | null = null;
          try {
            owner = await partner.owner({ place: place.id, account });
          } catch (err) {
            if (!(err instanceof PartnerRefused) || err.message.includes('keys')) throw err;
            return fail(reply, 'invalid', 'We couldn’t find this account. Check the number and the bank.', { field: 'account' });
          }
          // The name itself is never shown: it may be someone else's.
          if (owner && !namesMatch(owner, name)) return fail(reply, 'conflict', 'This account isn’t in your real name. Use one of your own, or correct your real name in YuhShi.', { field: 'account' });
          checked = !!owner;
        }
        const token = await partner.remember({ country, place: place.id, ...(branch ? { branch: branch.id } : {}), account, name });
        const old = await payeeOf(ctx.db, p.userId);
        const now = ctx.now();
        await ctx.db.query(
          `INSERT INTO pay_payees (user_id, partner, country, sealed, place, kind, last4, name_checked, name_hash, ready, set_at, usable_from) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10, $11)
           ON CONFLICT (user_id) DO UPDATE SET partner = $2, country = $3, sealed = $4, place = $5, kind = $6, last4 = $7, name_checked = $8, name_hash = $9, ready = true, problem = false, set_at = $10, usable_from = $11`,
          [p.userId, partner.name, country, await seal(ctx.vault, token), place.name, place.kind, account.slice(-4), checked, nameHash(name), now.toISOString(), new Date(now.getTime() + P.newDetailsWaitHours * HOUR).toISOString()],
        );
        const oldToken = old ? await unseal(ctx.vault, old.sealed) : null;
        if (old && oldToken && oldToken !== token) await (await partnerCalled(ctx, old.partner))?.forget(oldToken).catch(() => undefined);
        await sellerCheckPassed(ctx.db, p.userId, 'payout', now);
        return reply.send(await look(p.userId));
      } catch (err) {
        if (reply.sent) return reply;
        if (err instanceof PartnerRefused && !err.message.includes('keys')) return fail(reply, 'invalid', 'Our payment partner didn’t accept these details. Check them and try again.', { field: 'account' });
        app.log.warn({ cause: err instanceof Error ? err.message : 'unknown' }, 'payout details not kept');
        return fail(reply, 'unavailable', SILENT);
      }
    });

    app.delete('/v1/me/getting-paid/details', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      if ((await forgetPayee(ctx, userId)) === 'going') return fail(reply, 'conflict', GOING);
      return reply.send(await look(userId));
    });

    app.post<{ Body: { key?: unknown; sendMinor?: unknown; lang?: unknown } }>('/v1/me/getting-paid/payouts', async (req, reply) => {
      const p = await may(req, reply);
      if (!p) return reply;
      const { key, sendMinor, lang } = req.body ?? {};
      if (typeof key !== 'string' || !/^[\w-]{8,64}$/.test(key)) return fail(reply, 'invalid', 'Something is missing. Try again.');
      const before = (await ctx.db.query('SELECT 1 FROM pay_payouts WHERE user_id = $1 AND client_key = $2', [p.userId, key])).length > 0;
      if (before) return reply.send(await look(p.userId));
      if ((await held(ctx, p.userId)) === 'paused') return fail(reply, 'forbidden', 'Your account is paused, so money waits too. See Decisions about you in Safety.');
      const payee = await fresh(await payeeOf(ctx.db, p.userId));
      const partner = payee ? await partnerCalled(ctx, payee.partner) : null;
      if (!payee?.ready || !partner) return fail(reply, 'conflict', 'Say where your money goes first.');
      if (payee.problem || payee.name_hash !== nameHash(p.u.real_name)) return fail(reply, 'conflict', 'Check where your money goes first. Something there isn’t right.');
      if (partner.setUp === 'form' && (await identityOf(ctx, p.userId, p.u.real_name)) !== 'passed') return fail(reply, 'conflict', 'Confirm who you are first.');
      const usable = from(payee, p.u);
      if (usable > ctx.now()) return fail(reply, 'restricted', `For your safety, money can go there from ${usable.toISOString()}.`);
      const ready = await readyMoney(ctx.db, p.userId);
      if (ready.sales + ready.points + ready.gifts < P.minimumUsd * 100) return fail(reply, 'conflict', `You can send it from US$${P.minimumUsd}.`);
      let q;
      try {
        q = await quote(ctx, partner, payee, ready.sales + ready.points + ready.gifts);
      } catch {
        return fail(reply, 'unavailable', SILENT);
      }
      if (!q) return fail(reply, 'unavailable', 'There is no fresh exchange rate for your money right now, so nothing was sent. Try again later.');
      // What they were shown is what is sent. More is fine; less is shown to them first.
      if (typeof sendMinor !== 'number' || q.send.minor < sendMinor) return fail(reply, 'conflict', 'The amount has changed. Look at the new one first.', { field: 'changed' });
      const made = await startPayout(ctx, payee, q, { key, lang: typeof lang === 'string' && /^[a-z]{2,3}$/.test(lang) ? lang : null });
      if (made === 'changed') return fail(reply, 'conflict', 'The amount has changed. Look at the new one first.', { field: 'changed' });
      await carryOn(ctx, made.id).catch((err: unknown) => app.log.warn({ cause: err instanceof Error ? err.message : 'unknown' }, 'payout not finished'));
      return reply.send(await look(p.userId));
    });
  };
}
