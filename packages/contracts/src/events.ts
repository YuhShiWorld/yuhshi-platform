import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * The event log is YuhShi's source of truth (Technical Architecture, Framework V1).
 * Every change is an event; each event carries the hash of the one before it, so nothing
 * changes quietly. Corrections are new events, never edits. Event types are a versioned
 * contract: changing a payload means a new version, old versions stay readable.
 *
 * `origin` says who may write it: 'device' events may come from a phone (and are re-checked
 * by the server); 'server' events are written by the server alone — moderation results,
 * stamp awards, payments and anything to do with money or safety decisions.
 */
export interface EventSpec {
  version: number;
  origin: 'device' | 'server';
  /** Area that owns the event (matches the backend module). */
  module: 'identity' | 'social' | 'safety' | 'economy' | 'money' | 'platform';
  description: string;
}

export const eventCatalog = {
  'user.registered': { version: 1, origin: 'server', module: 'identity', description: 'A new account was created.' },
  'security.changed': { version: 1, origin: 'server', module: 'identity', description: 'A way into the account changed (which kind only: never the number, address, password or code).' },
  'recovery.started': { version: 1, origin: 'server', module: 'identity', description: 'Someone asked to get back into the account (the way only).' },
  'recovery.completed': { version: 1, origin: 'server', module: 'identity', description: 'The account was recovered; 24 restricted hours began.' },
  'age.signal_recorded': { version: 1, origin: 'server', module: 'identity', description: "An age band from the phone's store signal was recorded; opens solo features only (never a birth date)." },
  'age.check_passed': { version: 1, origin: 'server', module: 'identity', description: 'The account passed one highly effective age check (L4); only adult yes, method and date are kept. Required before any match, exchange or message.' },
  'username.claimed': { version: 1, origin: 'server', module: 'identity', description: 'The server gave a free username or handle to its owner.' },
  'connection.changed': { version: 1, origin: 'server', module: 'platform', description: 'Staff added keys to, tested, or switched countries on a partner connection. Never contains a key.' },
  'passkey.added': { version: 1, origin: 'server', module: 'identity', description: 'A passkey was added to an account (only its name is recorded).' },
  'passkey.removed': { version: 1, origin: 'server', module: 'identity', description: 'A passkey was removed from an account.' },
  'outside.linked': { version: 1, origin: 'server', module: 'identity', description: 'Google, Microsoft or Apple sign-in was connected to an account (L17). Records only which provider.' },
  'outside.unlinked': { version: 1, origin: 'server', module: 'identity', description: 'Google, Microsoft or Apple sign-in was removed from an account (L17). Records only which provider.' },
  'names.set': { version: 1, origin: 'server', module: 'identity', description: 'A person set or changed their display name or real name. The payload says which, never the real name itself.' },
  'username.changed': { version: 1, origin: 'server', module: 'identity', description: 'A username changed (at most once every 30 days); the old one stays reserved to the same owner and redirects.' },
  'profile.updated': { version: 1, origin: 'device', module: 'identity', description: 'The person changed their own profile.' },
  'exchange.requested': { version: 1, origin: 'device', module: 'social', description: 'A person asked to start a YuhShi (exchange).' },
  'exchange.accepted': { version: 1, origin: 'device', module: 'social', description: 'The other person said yes.' },
  'exchange.turn': { version: 1, origin: 'device', module: 'social', description: 'A person took a turn in a YuhShi (share or try). The words stay in the exchange, kept 90 days (G9); the log records only which step.' },
  'turn.reacted': { version: 1, origin: 'device', module: 'social', description: 'A person answered a turn in their YuhShi with a wing gesture, or took it back (registers/turn-wings.v1.json). The log never says which one; only the two people see it.' },
  'exchange.feedback': { version: 1, origin: 'device', module: 'social', description: 'A person gave private feedback after a YuhShi. Written to their own stream only, never with the choices: the other person never sees it.' },
  'exchange.matched': { version: 1, origin: 'server', module: 'social', description: 'Two people who both asked for a YuhShi were paired (registers/exchanges.v1.json).' },
  'exchange.expired': { version: 1, origin: 'server', module: 'social', description: 'A request was not paired in time, or an exchange had no turn in time; it ended without blame.' },
  'exchange.left': { version: 1, origin: 'device', module: 'social', description: 'A person left an exchange.' },
  'exchange.completed': { version: 1, origin: 'server', module: 'social', description: 'The server confirmed a qualifying exchange.' },
  'consent.given': { version: 1, origin: 'device', module: 'social', description: 'A Mutual Yes step was agreed by one person.' },
  'consent.withdrawn': { version: 1, origin: 'device', module: 'social', description: 'A person withdrew a consent.' },
  'media.saved': { version: 1, origin: 'server', module: 'social', description: 'A person in an exchange chose to keep a photo, sound file or video beyond 90 days (G9). Kept only when everyone in it saves it.' },
  'exchange.media_expired': { version: 1, origin: 'server', module: 'social', description: 'Exchange media was deleted from servers after 90 days because it was not saved by both people (G9).' },
  'video.submitted': { version: 1, origin: 'device', module: 'social', description: 'A person posted a Glint, Yarn or Lesson (L28); it is checked before anyone sees it. Records the format and who may see it, never the title, words, captions or the video.' },
  'video.posted': { version: 1, origin: 'server', module: 'social', description: "A video passed YuhShi's own checks (and a person's review where needed) and became visible to the people its owner chose." },
  'video.visibility_changed': { version: 1, origin: 'device', module: 'social', description: 'The owner changed who may see a video (everyone, connected people or only me).' },
  'video.deleted': { version: 1, origin: 'device', module: 'social', description: "The owner deleted a video; it leaves viewers' sets and downloads at their next sync." },
  'video.removed': { version: 1, origin: 'server', module: 'safety', description: 'A video was refused by the checks or removed by a decision, with the rule; the owner may appeal.' },
  'video.reacted': { version: 1, origin: 'device', module: 'social', description: 'A person gave or took back a private reaction to a video. Logged in their own account only: the creator sees totals from 5, never who or a public count.' },
  'comment.reacted': { version: 1, origin: 'device', module: 'social', description: 'A person gave or took back a private reaction to a comment. Logged in their own account only: the comment\'s writer sees totals from 5, never who or a public count.' },
  'video.commented': { version: 1, origin: 'device', module: 'social', description: 'A person commented on a video. The words stay with the video under its rules; the log records only that a comment was made.' },
  'keep_up.started': { version: 1, origin: 'device', module: 'social', description: "A person chose to keep up with someone's videos. Logged in their own account only: private both ways, no public list or number." },
  'video.shared_out': { version: 1, origin: 'device', module: 'social', description: 'A member made a file of their own video for another platform (Share Out, L22). Records the platform, shape and number of parts only, never where it was posted or who saw it.' },
  'feedback.sent': { version: 1, origin: 'device', module: 'platform', description: 'A person sent YuhFeedback (B26) about a service. Seen only by YuhShi staff; the words stay with the feedback, never in the log.' },
  'feedback.rated': { version: 1, origin: 'device', module: 'platform', description: 'A person rated a service in YuhFeedback (1 to 5, staff only, one rating per service, changeable). The stars stay with the rating, never in the log.' },
  'feedback.deleted': { version: 1, origin: 'device', module: 'platform', description: 'A person deleted their own YuhFeedback or rating.' },
  'translation.rated': { version: 1, origin: 'device', module: 'platform', description: 'A person rated a translation (RATING, owner 2026-12-17): seen only by staff, one per person per text. The stars and reason stay with the rating, never in the log.' },
  'translation.prefs_set': { version: 1, origin: 'device', module: 'platform', description: 'A person chose how a language is translated for them (ask, always, never) or which languages they understand.' },
  'translation.mine_set': { version: 1, origin: 'device', module: 'platform', description: 'A writer chose whether their words are translated for others and which words stay as written (RATING creator choices). The words stay with the account, never in the log.' },
  'phrasebook.saved': { version: 1, origin: 'device', module: 'platform', description: 'A person saved a word or phrase to their own My Phrases (RATING: tap a word, learn this phrase). Seen by no one else; the words stay with the phrase, never in the log.' },
  'phrasebook.removed': { version: 1, origin: 'device', module: 'platform', description: 'A person removed a phrase from their own My Phrases.' },
  'keep_up.settings_set': { version: 1, origin: 'device', module: 'social', description: 'A person changed how much they hear from something they keep up with (Keep up settings, LOCKED under RATING). Private both ways; creators never see it.' },
  'list.created': { version: 1, origin: 'device', module: 'social', description: 'A person made a list of saved videos, public or private (owner, 2026-12-17). Logged in their own account only; the name stays with the list, never in the log.' },
  'list.changed': { version: 1, origin: 'device', module: 'social', description: 'A person renamed a list of saved videos or made it public or private. The name stays with the list, never in the log.' },
  'list.deleted': { version: 1, origin: 'device', module: 'social', description: 'A person deleted a list they made, and the videos saved in it (never the videos themselves).' },
  'list.saved': { version: 1, origin: 'device', module: 'social', description: 'A person saved a video to one of their lists. Logged in their own account only; the creator is never told.' },
  'list.unsaved': { version: 1, origin: 'device', module: 'social', description: 'A person took a video out of one of their lists.' },
  'keep_up.stopped': { version: 1, origin: 'device', module: 'social', description: "A person stopped keeping up with someone's videos, silently." },
  'stamp.awarded': { version: 1, origin: 'server', module: 'social', description: 'A passport stamp was awarded after validation.' },
  'passport.memory_kept': { version: 1, origin: 'device', module: 'social', description: 'A person kept, changed or removed their own words about a place in their YuhPassport. Logged in their own account only, never the words or the place.' },
  'passport.cover_set': { version: 1, origin: 'device', module: 'social', description: 'A person chose the cover of their YuhPassport.' },
  'phrase.saved': { version: 1, origin: 'device', module: 'social', description: 'A phrase was saved to the phrasebook.' },
  'profile.cover_set': { version: 1, origin: 'device', module: 'identity', description: 'A person chose their cover (photo, YuhShi cover or none) and their YuhShi cover parts. Never the photo itself (L26).' },
  'profile.picture_set': { version: 1, origin: 'device', module: 'identity', description: 'A person chose what others see as their picture (photo, YuhShi avatar or initials) and their avatar parts. Never the photo itself (L26).' },
  'report.filed': { version: 1, origin: 'device', module: 'safety', description: 'A person reported a person or something they shared; it is hidden from the reporter at once and goes to the urgent or standard queue by reason.' },
  'block.added': { version: 1, origin: 'device', module: 'safety', description: 'A person blocked someone. Silent: the blocked person is never told.' },
  'block.removed': { version: 1, origin: 'device', module: 'safety', description: 'A person unblocked someone.' },
  'moderation.decided': { version: 1, origin: 'server', module: 'safety', description: 'A moderation decision was made.' },
  'appeal.filed': { version: 1, origin: 'device', module: 'safety', description: 'A person appealed a decision.' },
  'appeal.decided': { version: 1, origin: 'server', module: 'safety', description: 'An appeal was decided by a different reviewer.' },
  'listing.published': { version: 1, origin: 'server', module: 'economy', description: 'A listing passed review and went live.' },
  'order.placed': { version: 1, origin: 'server', module: 'economy', description: 'An order was placed.' },
  'order.accepted': { version: 1, origin: 'server', module: 'economy', description: 'The seller accepted an order.' },
  'order.delivered': { version: 1, origin: 'server', module: 'economy', description: 'An order or one of its stages was delivered inside YuhShi.' },
  'order.late': { version: 1, origin: 'server', module: 'economy', description: 'An order passed its promised time; both sides were told what happens next.' },
  'order.received': { version: 1, origin: 'server', module: 'economy', description: 'The buyer confirmed receipt, or the review window ended with no problem raised.' },
  'order.disputed': { version: 1, origin: 'server', module: 'economy', description: 'The buyer reported a problem with an order.' },
  'order.cancelled': { version: 1, origin: 'server', module: 'economy', description: 'An order was cancelled.' },
  'payment.released': { version: 1, origin: 'server', module: 'money', description: 'The payment partner released held money to the seller after receipt.' },
  'refund.sent': { version: 1, origin: 'server', module: 'money', description: "A refund was paid from held money or the seller's earnings, never YuhShi's own." },
  'payment.confirmed': { version: 1, origin: 'server', module: 'money', description: 'The payments provider confirmed a payment.' },
  'ledger.posted': { version: 1, origin: 'server', module: 'money', description: 'A balanced double-entry posting was recorded.' },
  'payout.sent': { version: 1, origin: 'server', module: 'money', description: 'A payout left through the payments provider.' },
  'gift.purchased': { version: 1, origin: 'server', module: 'money', description: 'Gifts were bought after the payment partner confirmed payment (L25). Amounts worked out by the server from the gifts register and price bands; a purchase id is applied once.' },
  'gift.given': { version: 1, origin: 'server', module: 'economy', description: 'A gift was given on a post, live, event, lesson, experience or culture contribution to a member who turned receiving on (never in exchanges, chats, messages or games). Given once only.' },
  'gift.returned': { version: 1, origin: 'server', module: 'economy', description: 'A gift went back to the giver unused (declined, blocked or reported); the giver can give it again.' },
  'gift.held': { version: 1, origin: 'server', module: 'money', description: "A received gift entered or extended its safety hold before it can be converted." },
  'gift.ready': { version: 1, origin: 'server', module: 'money', description: "A received gift finished its safety hold; the recipient's 85% can be converted." },
  'gift.converted': { version: 1, origin: 'server', module: 'money', description: "Ready gifts were converted into earnings held by the payout partner, after the identity check and the country's switch. Converted once only." },
  'gift.reversed': { version: 1, origin: 'server', module: 'money', description: 'A purchase or an unconverted gift was undone (refund, payment dispute or fraud decision by a person).' },
  'payout.requested': { version: 1, origin: 'server', module: 'money', description: "A recipient asked the payout partner to pay out earnings; the fee and whether it is the month's free payout were shown first." },
  'payout.paid': { version: 1, origin: 'server', module: 'money', description: 'The payout partner confirmed the money arrived.' },
  'payout.failed': { version: 1, origin: 'server', module: 'money', description: 'The payout partner could not pay; earnings stay held and the recipient is told what to fix.' },
  'pledge.received': { version: 1, origin: 'server', module: 'platform', description: 'A Bring YuhShi to my country pledge was received.' },
} as const satisfies Record<string, EventSpec>;

export type EventType = keyof typeof eventCatalog;

/** Age check methods that count as highly effective (Master Blueprint L4). */
export const ageCheckMethods = ['face-estimate-on-device', 'mobile-network', 'licensed-id'] as const;
export type AgeCheckMethod = (typeof ageCheckMethods)[number];

/** The whole payload of age.check_passed: nothing else about the check is ever stored. */
export interface AgeCheckPassed {
  adult: true;
  method: AgeCheckMethod;
  checkedAt: string;
}

export interface Actor {
  kind: 'user' | 'server' | 'provider';
  id: string;
}

/** The shape every event has on the wire and in the log. */
export interface EventEnvelope<P = unknown> {
  id: string;
  type: EventType;
  version: number;
  /** Position in this log stream, starting at 1. */
  seq: number;
  /** When it happened, as the actor saw it (ISO 8601 UTC). */
  occurredAt: string;
  actor: Actor;
  /** Main thing the event is about (an ID). */
  subject: string;
  /** Operation ID from the device outbox; the same op is applied once only. */
  opId?: string;
  payload: P;
  /** Hash of the previous event in the stream; 64 zeros for the first. */
  prevHash: string;
  hash: string;
}

export const GENESIS_HASH = '0'.repeat(64);

/** JSON with sorted keys and no spaces, so the same event always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('non-finite number');
    if (typeof value === 'bigint') throw new TypeError('bigint is not allowed in events; use integer minor units');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function hashEvent(event: Omit<EventEnvelope, 'hash'>): string {
  return bytesToHex(sha256(utf8ToBytes(canonicalJson(event))));
}

/** Seals an event onto the end of a stream. */
export function appendEvent<P>(
  previous: EventEnvelope | undefined,
  event: Omit<EventEnvelope<P>, 'seq' | 'prevHash' | 'hash' | 'version'> & { version?: number },
): EventEnvelope<P> {
  const spec = eventCatalog[event.type];
  const draft = {
    ...event,
    version: event.version ?? spec.version,
    seq: previous ? previous.seq + 1 : 1,
    prevHash: previous ? previous.hash : GENESIS_HASH,
  };
  return { ...draft, hash: hashEvent(draft) } as EventEnvelope<P>;
}

export type ChainProblem = { seq: number; problem: 'hash-mismatch' | 'broken-link' | 'bad-sequence' };

/** Checks a stream: every hash matches its content and links to the one before. */
export function verifyChain(events: readonly EventEnvelope[]): ChainProblem[] {
  const problems: ChainProblem[] = [];
  let prev: EventEnvelope | undefined;
  for (const e of events) {
    const { hash, ...rest } = e;
    if (hashEvent(rest) !== hash) problems.push({ seq: e.seq, problem: 'hash-mismatch' });
    if (e.prevHash !== (prev ? prev.hash : GENESIS_HASH)) problems.push({ seq: e.seq, problem: 'broken-link' });
    if (e.seq !== (prev ? prev.seq + 1 : 1)) problems.push({ seq: e.seq, problem: 'bad-sequence' });
    prev = e;
  }
  return problems;
}

/** Devices may only send device-origin events; the server rejects anything else. */
export function deviceMayEmit(type: string): boolean {
  return type in eventCatalog && eventCatalog[type as EventType].origin === 'device';
}

/**
 * Device events that reach another person. None is accepted until the account has passed one
 * highly effective age check (Master Blueprint L4, S2): self-declaration never opens contact.
 */
export const contactEvents = ['exchange.requested', 'exchange.accepted', 'exchange.turn', 'turn.reacted', 'consent.given', 'video.submitted', 'video.commented', 'video.reacted', 'comment.reacted'] as const satisfies readonly EventType[];

export function requiresAgeCheck(type: string): boolean {
  return (contactEvents as readonly string[]).includes(type);
}
