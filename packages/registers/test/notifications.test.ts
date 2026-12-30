/** Rule "notifications" and the exchange-turn rules (owner, 2026-12-09). */
import { describe, expect, it } from 'vitest';
import { canEditTurn, canRemoveTurn, edits } from '../src/edits';
import { grouped, notifications, wants } from '../src/notifications';

describe('notifications', () => {
  it('are never about popularity', () => {
    const ids = notifications.kinds.map((k) => k.id);
    // spotlight asks the creator's yes for YuhSpotlight (MVP2): consent, never a count. The event kinds are about an
    // event you chose to go to (reminders, start, changes), never who else is going or how many. The YuhSpace kinds are
    // about you: an invitation, your request answered, a request to answer as a moderator, a reply to your discussion.
    // gift-received is one gift to you from one person (owner, 2026-12-16), never a total or a value anyone else sees.
    // feedback-moved is your own YuhFeedback moving on (B26), never anyone else's.
    // missed-call is one YuhGo call to you that you didn't answer (2026-12-17), from someone you keep up with both ways.
    // pub-live is one person you keep up with going live (or inviting you to a private YuhPub); pub-guest is that host
    // asking you on screen. Neither ever says how many are watching.
    // The explore kinds are about an experience you booked, never who else did or how many.
    // The class kinds are about a YuhShi Course you are in, never who else is or how many came.
    // translation-improved is a text you rated low, fixed and retested (RATING), never a count.
    // support-joined is one person from YuhShi joining your own conversation while you're away from it (2026-12-24).
    // chat is one person writing to you in YuhChat, once for each person, never how many messages; yarn-reaction is one
    // person's private reaction to your YuhYarn (owner approved, 2026-12-23), several of theirs as one notice.
    // family-invite is one person asking you into their YuhPass Fam (2026-12-23), never who else is in it.
    // The four renewal kinds (M5) are about something you pay for yourself, never an offer; the two payout kinds about your own money.
    // market-answered, market-update and order-moved (M3) are your own item, something you have, and your own order; app-answered, app-access and app-off are your own app and apps you have; work-answered and work-moved are your own service and work you are part of.
    // licence-moved is one request for a licence between two people (owner, 2026-12-29).
    // call-back is one call you said you'd make yourself, at the time you chose (2026-12-25), only while you still keep up with each other.
    // new-sign-in and account-recovered are about your own account (NOTICE, 2026-12-25), never who or where.
    // violation, appeal-answered, limit-over and words-cleared are about your own account and words (owner, 2026-12-29), never who reported.
    // The space-violation, space-appeal and space-limit-over kinds are about a YuhSpace you run (owner, 2026-12-30), never which member.
    expect(ids).toEqual(['reply', 'mention', 'turn', 'stamp', 'comments-waiting', 'spotlight', 'event-reminder', 'event-live', 'event-changed', 'event-recording', 'explore-reminder', 'explore-live', 'class-reminder', 'class-live', 'class-changed', 'tutoring-booked', 'tutoring-reminder', 'tutoring-live', 'tutoring-changed', 'invite-joined', 'keep-ask', 'keep-yes', 'card-asked', 'card-agreed', 'duet-asked', 'duet-answered', 'group-ready', 'day-reminder', 'day-started', 'explore-changed', 'space-invite', 'space-approved', 'space-request', 'space-reply', 'kin-answered', 'kin-reply', 'gift-received', 'missed-call', 'service-trouble', 'call-back', 'new-sign-in', 'account-recovered', 'violation', 'appeal-answered', 'limit-over', 'space-violation', 'space-appeal', 'space-limit-over', 'space-closed', 'space-open-again', 'words-cleared', 'hop-open', 'drop-ask', 'pub-live', 'pub-guest', 'translation-improved', 'support-joined', 'support', 'chat', 'yarn-reaction', 'market-answered', 'market-update', 'market-harmful', 'order-moved', 'app-answered', 'app-access', 'app-off', 'work-answered', 'work-moved', 'licence-moved', 'feedback-moved', 'family-invite', 'circle-ask', 'circle-gift', 'circle-given', 'circle-ended', 'gift-thanks', 'capsule-open', 'welcomed', 'welcome-ask', 'welcome-thanks', 'welcome-answered', 'quilt-finished', 'country-open', 'gift-pass', 'gift-pass-back', 'org-invite', 'org-owner', 'ad-answered', 'ad-money', 'ad-asked', 'ad-reply', 'ad-lead', 'ad-second', 'ad-ready', 'ad-held', 'campaign-answered', 'campaign-moved', 'report-shared', 'project-moved', 'survey-answered', 'dev-near', 'dev-out', 'dev-key', 'dev-answered', 'partner-answered', 'partner-share', 'shop-answered', 'show-asked', 'show-answered', 'portfolio-answered', 'survey-moved', 'renews-soon', 'ends-soon', 'renewed', 'renew-failed', 'payout-sent', 'payout-stopped', 'bank-asked', 'sale-asked', 'keep-up-new', 'keep-up-round-up', 'keep-up-week', 'keep-up-thing']);
    // keep-up-new and keep-up-round-up (M1) follow each person's own Keep up settings: a person's new things, never how many.
    expect(notifications.never).toContain('counts of likes or views');
    expect(notifications.never).toContain('who keeps up with you');
  });
  it('follow the person’s own settings, then the defaults', () => {
    expect(wants(null, 'reply')).toBe(true);
    expect(wants({ reply: false }, 'reply')).toBe(false);
    // What someone must know about their account can't be switched off.
    expect(wants({ violation: false }, 'violation')).toBe(true);
  });
  it('group several about one thing into one row', () => {
    const rows = grouped([
      { kind: 'reply', subject: 'c1', actor: 'a', at: '2026-12-09T10:00:00Z', readAt: '2026-12-09T10:01:00Z' },
      { kind: 'reply', subject: 'c1', actor: 'b', at: '2026-12-09T11:00:00Z', readAt: null },
      { kind: 'stamp', subject: 'BR', actor: null, at: '2026-12-09T09:00:00Z', readAt: null },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ actor: 'b', others: 1, unread: true });
  });
});

describe('exchange turns', () => {
  const sentAt = '2026-12-09T10:00:00Z';
  it('can be edited until the other person opens them, within 15 minutes and 5 edits', () => {
    expect(canEditTurn({ sentAt, openedAt: null, edits: 0, at: '2026-12-09T10:10:00Z' })).toEqual({ ok: true, left: 4 });
    expect(canEditTurn({ sentAt, openedAt: '2026-12-09T10:02:00Z', edits: 0, at: '2026-12-09T10:03:00Z' })).toEqual({ ok: false, reason: 'opened' });
    expect(canEditTurn({ sentAt, openedAt: null, edits: 0, at: '2026-12-09T10:16:00Z' })).toEqual({ ok: false, reason: 'window' });
    expect(canEditTurn({ sentAt, openedAt: null, edits: 5, at: '2026-12-09T10:01:00Z' })).toEqual({ ok: false, reason: 'limit' });
    expect(edits.turns.mediaEditable).toBe(false);
  });
  it('can be removed for everyone within 24 hours, never once reported or finished', () => {
    expect(canRemoveTurn({ sentAt, at: '2026-12-10T09:00:00Z', reported: false, finished: false })).toEqual({ ok: true });
    expect(canRemoveTurn({ sentAt, at: '2026-12-10T11:00:00Z', reported: false, finished: false })).toEqual({ ok: false, reason: 'late' });
    expect(canRemoveTurn({ sentAt, at: '2026-12-09T11:00:00Z', reported: true, finished: false })).toEqual({ ok: false, reason: 'reported' });
    expect(canRemoveTurn({ sentAt, at: '2026-12-09T11:00:00Z', reported: false, finished: true })).toEqual({ ok: false, reason: 'finished' });
  });
});
