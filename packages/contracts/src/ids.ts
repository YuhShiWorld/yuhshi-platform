/**
 * YuhShi IDs: `<prefix>_<ULID>`, e.g. `usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W`.
 * The ULID part sorts by creation time and is created on the device, so records made
 * offline already have their final ID (no renaming at sync). The prefix says what it is.
 * Countries use ISO 3166-1 alpha-2 codes (`@yuhshi/geo`), currencies ISO 4217.
 */
export const idPrefixes = {
  user: 'usr',
  device: 'dev',
  session: 'ses',
  exchange: 'xch',
  stamp: 'stp',
  message: 'msg',
  /** A YuhChat between two people who keep up with each other (build session M1). */
  chat: 'cht',
  letterSubscriber: 'lsb',
  letterIssue: 'lti',
  accountDownload: 'adl',
  supportCase: 'sup',
  supportMessage: 'spm',
  supportNote: 'spn',
  supportEvent: 'spe',
  phrase: 'phr',
  report: 'rpt',
  block: 'blk',
  decision: 'dcs',
  appeal: 'apl',
  consent: 'cns',
  listing: 'lst',
  /** A YuhMarket licence, and a request for one of its own. */
  licence: 'lic',
  licenceAsk: 'lca',
  order: 'ord',
  payment: 'pay',
  /** A way to pay someone asked to keep (build session M5). */
  payWay: 'pwy',
  payout: 'pyo',
  /** A payment a buyer's bank asked back (build session M5). */
  payClaim: 'bcl',
  /** A check of who someone is, before they are paid (build session M5). */
  payIdentity: 'pid',
  ledgerEntry: 'led',
  /** A business (registers/business.v1.json; build session M5). */
  org: 'org',
  /** A culture lens and something said about one (build session M4). */
  lens: 'lns',
  lensNote: 'lnn',
  ad: 'adv',
  adShow: 'ash',
  /** A question to a business from its ad (YuhAds, Ask the business). */
  adAsk: 'aak',
  adCampaign: 'acm',
  adSet: 'ads',
  adCard: 'acd',
  adChoice: 'awc',
  adStop: 'ast', adNote: 'ano', adReport: 'arp',
  adLead: 'ald',
  adLine: 'aln',
  /** YuhCampaign: a business's brief, one creator's place in it, and one line of its story. */
  campaign: 'cmp',
  campaignPlace: 'cpl',
  campaignNote: 'cpn',
  /** YuhInsights: a survey, one person's answers to it, and a kept report. */
  survey: 'svy',
  /** YuhPartners: one person in one programme. */
  partner: 'ptr',
  devAccount: 'dev',
  devKey: 'dvk',
  /** An open role or a newsroom story on yuhshi.com (registers/company-pages.v1.json). */
  companyPage: 'cpg',
  surveyTake: 'svt',
  /** Finding talent: a business's project, and one person's answer to it. */
  talentProject: 'tpr',
  talentAnswer: 'tan',
  /** One piece in someone's portfolio. */
  portfolioPiece: 'pfp',
  /** An exhibition of works from portfolios (registers/exhibitions.v1.json). */
  exhibition: 'exb',
  /** What a tutor helps with, one-to-one. */
  tutorOffer: 'tut',
  /** One lesson with a tutor. */
  tutorLesson: 'tls',
  insightReport: 'irp',
  event: 'evt',
  operation: 'op',
  file: 'fil',
  pledge: 'plg',
  ageCheck: 'agc',
  approval: 'apr',
  challenge: 'chl',
  signInFlow: 'sif',
  media: 'med',
  photo: 'pho',
  case: 'cas',
  video: 'vid',
  comment: 'cmt',
  /** A list of saved videos (Watch later, Favourites or one a person made). */
  savedList: 'svl',
  /** A YuhHop call between two strangers. */
  call: 'cal',
  /** A G-YuhGo group call room. */
  room: 'rom',
  /** A YuhEvent (an online event with its room). */
  yuhEvent: 'yev',
  /** A YuhSpace community, and what is in it. */
  space: 'spc',
  spacePost: 'spp',
  discussion: 'dsc',
  spaceReply: 'spr',
  libraryItem: 'lib',
  spaceContact: 'spm',
  channel: 'chn',
  chatMessage: 'msg',
  spaceRoom: 'srm',
  spaceViolation: 'svi',
  /** A YuhKin group members proposed, and its posts. */
  kin: 'kin',
  kinPost: 'kpo',
  kinReply: 'krp',
  kinNews: 'kan',
  /** A YuhStore app, and a review of one (M3). */
  shownApp: 'shn',
  app: 'app',
  appReview: 'arv',
  // YuhWork (session M3): a service, one piece of work between two people, its stages, words and deliveries.
  workService: 'wsv',
  workJob: 'wjb',
  workStage: 'wst',
  workNote: 'wnt',
  workDelivery: 'wdl',
  /** A line in the YuhPoints ledger. */
  points: 'pts',
  /** A YuhGift reaching one person (a room gift is two). */
  giftGiven: 'gvn',
  /** One Send YuhGift (one or two people reached). */
  giftSend: 'gsd',
  /** A held gift waiting for a person's review. */
  giftReview: 'grv',
  /** A certificate of a finished YuhShi Course or a language milestone. */
  certificate: 'crt',
  /** A 6-digit sign-in or confirm code (only its hash is kept). */
  code: 'cod',
  /** A request to get back into an account. */
  recovery: 'rcv',
  /** A sign-in waiting for the two-step check (2FA). */
  twoStep: 'tsk',
  /** A device trusted after the two-step check, for 30 days. */
  trustedDevice: 'tdv',
  /** A YuhBlog post (B25). */
  blogPost: 'bpo',
  /** A secret preview link to a YuhBlog draft (ends by itself, never in search). */
  blogPreview: 'bpv',
  /** One YuhFeedback item (an idea, something missing, a wrong word…), seen only by staff (B26). */
  feedback: 'fbk',
  /** A song in YuhShi's rights registry (the copyright check). */
  song: 'sng',
  /** A YuhPub (Public Live) stream. */
  pub: 'pub',
  /** One line of live chat in a YuhPub. */
  pubChat: 'pch',
  // Build session M4 (YuhLearn and YuhExplore). A YuhLesson keeps its video's ID.
  /** A YuhShi Course. */
  course: 'crs',
  /** A learner's question on a YuhLesson. */
  lessonQuestion: 'lqn',
  /** An experience someone hosts in YuhExplore. */
  experience: 'exp',
  /** One time an experience happens. */
  exploreSession: 'exs',
  /** One live class of a YuhShi Course. */
  liveClass: 'lcl',
  /** An invitation to YuhShi: a blank passport with a note. */
  invite: 'inv',
  /** A Group YuhShi: one round of 3 to 6 people from different countries. */
  group: 'grp',
  /** Something the host of a live asks the room, and one person's answer to it. */
  roomAsk: 'ask',
  roomAnswer: 'ans',
  // M2 (YuhDrop): a whole call kept as a drop.
  drop: 'drp',
} as const;

export type IdKind = keyof typeof idPrefixes;
export type IdPrefix = (typeof idPrefixes)[IdKind];
export type YuhId<K extends IdKind = IdKind> = `${(typeof idPrefixes)[K]}_${string}`;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

function randomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

let lastTime = -1;
let lastRandom = 0n;

/**
 * A ULID: 48-bit millisecond time + 80 random bits, Crockford base32. Monotonic: ids made in the same millisecond
 * by this process count up from the first one, so records written together keep their order (rule 32: the points
 * ledger listed three lines of one visit in a random order).
 */
export function ulid(now: number = Date.now(), random?: Uint8Array): string {
  if (!Number.isInteger(now) || now < 0 || now > 2 ** 48 - 1) throw new RangeError('time out of range');
  let bits = 0n;
  if (random === undefined && now === lastTime && lastRandom < 2n ** 80n - 1n) bits = lastRandom + 1n;
  else for (const b of (random ?? randomBytes(10)).subarray(0, 10)) bits = (bits << 8n) | BigInt(b);
  if (random === undefined) {
    lastTime = now;
    lastRandom = bits;
  }
  return encode(now, bits);
}

function encode(now: number, random: bigint): string {
  let time = '';
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD.charAt(t % 32) + time;
    t = Math.floor(t / 32);
  }
  let bits = random;
  let rand = '';
  for (let i = 0; i < 16; i++) {
    rand = CROCKFORD.charAt(Number(bits % 32n)) + rand;
    bits /= 32n;
  }
  return time + rand;
}

export function newId<K extends IdKind>(kind: K, now?: number): YuhId<K> {
  return `${idPrefixes[kind]}_${ulid(now)}` as YuhId<K>;
}

export function isId<K extends IdKind>(value: unknown, kind: K): value is YuhId<K> {
  if (typeof value !== 'string') return false;
  const [prefix, body, extra] = value.split('_');
  return prefix === idPrefixes[kind] && extra === undefined && body !== undefined && ULID_RE.test(body);
}

/** Creation time encoded in an ID, in milliseconds. */
export function idTime(id: string): number {
  const body = id.split('_')[1] ?? '';
  let t = 0;
  for (const ch of body.slice(0, 10)) t = t * 32 + CROCKFORD.indexOf(ch);
  return t;
}
