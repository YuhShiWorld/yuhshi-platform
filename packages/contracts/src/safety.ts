/**
 * YuhSafe contract (Master Blueprint Part XVIII): what a phone sends to report, block and appeal.
 * Reasons, queues, outcomes and windows live in registers/safety.v1.json; the server checks every
 * field and decides queues, outcomes and timings. The reported person is named by user id or username.
 */
export interface ReportFiledPayload {
  subjectKind: string;
  /** The thing reported (a message, post, photo ...); for a person, their user id. */
  subjectId?: string;
  userId?: string;
  username?: string;
  reason: string;
  note?: string;
  /** Block them in the same step. */
  alsoBlock?: boolean;
  /**
   * Reported from a piece of content (a video post, a YuhShi exchange): the person must be taking part in it
   * (registers/safety.v1.json fromContent). Anyone else is reported from Report someone in Safety.
   */
  from?: ReportFrom;
}
/** The content a report was made from. */
export interface ReportFrom {
  /** meet: a person shown in YuhMeet (MVP2); its id is that person's user id. */
  kind: 'post' | 'exchange' | 'meet';
  id: string;
}
export interface BlockPayload {
  userId?: string;
  username?: string;
}
export interface AppealFiledPayload {
  decisionId: string;
  note?: string;
}
/** An appeal as the person who made it sees it. */
export interface AppealView {
  status: 'open' | 'decided';
  outcome?: string | undefined;
  words?: string | undefined;
}

/** What a reporter sees about their report. Never who reviewed it. */
export interface MyReport {
  id: string;
  reason: string;
  subjectKind: string;
  status: 'open' | 'decided';
  outcome?: string | undefined;
  words?: string | undefined;
  createdAt: string;
  decidedAt?: string | undefined;
  decisionId?: string | undefined;
  appealUntil?: string | undefined;
  appeal?: AppealView | undefined;
}
/** What a person sees about a decision that affects them. Never who reported. */
export interface DecisionAboutMe {
  id: string;
  outcome: string;
  words: string;
  rule: string;
  decidedAt: string;
  until?: string | undefined;
  appealUntil: string;
  appeal?: AppealView | undefined;
  /** Which count it is part of and its number there; none when it doesn't count (registers/violations.v1.json). */
  track?: string | undefined;
  number?: number | undefined;
  /** Counts now: not reversed, not cleared by the lesson, within 12 months. */
  counting?: boolean | undefined;
  /** The kind of thing it was: a comment, a post, an ad. */
  what?: string | undefined;
  /** The person's own words or title, to know which thing it is. */
  its?: string | undefined;
  /** It was taken away. */
  taken?: boolean | undefined;
  /** What is switched off, and a serious rule's own things for their own time. */
  limits?: string[] | undefined;
  more?: { limits: string[]; until: string } | undefined;
  /** The business it belongs to, for ads. */
  org?: string | undefined;
  /** A second person is looking at closing the account. */
  closing?: boolean | undefined;
  reversed?: boolean | undefined;
  seen?: boolean | undefined;
  learned?: boolean | undefined;
  /** The short lesson can clear it. */
  lesson?: boolean | undefined;
  /** What another violation on the same count would bring. */
  next?: { outcome: string; days: number | null; limits: string[] | null; closing: boolean } | undefined;
}

/** How someone's account stands: only they see it. */
export interface AccountStatus {
  standing: 'good' | 'warned' | 'limited' | 'risk' | 'paused' | 'closed';
  decisions: DecisionAboutMe[];
  /** What is switched off now and until when (null: until an appeal). */
  off: Array<{ feature: string; until: string | null; org?: string | undefined; decisionId: string }>;
  counts: Record<string, number>;
  /** The whole account is stopped. */
  limit: { outcome: string; until: string | null } | null;
}

/** How a YuhSpace stands (registers/violations.v1.json spaces): seen only by those who run it, never who reported. */
export interface SpaceStatus {
  space: { id: string; name: string };
  standing: 'good' | 'warned' | 'limited' | 'risk' | 'paused' | 'closed';
  count: number;
  off: Array<{ limit: string; until: string | null }>;
  /** Administrators and above. */
  canAppeal: boolean;
  decisions: Array<{
    id: string; rule: string; what: string; why: 'itself' | 'runner' | 'left' | 'many'; its?: string | undefined; decidedAt: string; outcome: string; limits: string[]; until?: string | undefined;
    counting: boolean; reversed: boolean; closing: boolean; appealUntil: string; appeal?: { status: 'open' | 'decided'; outcome?: string | undefined } | undefined;
    next?: { days: number | null; limits: string[]; closing: boolean } | undefined;
  }>;
}
