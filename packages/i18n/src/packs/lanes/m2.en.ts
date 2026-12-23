/** English words of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. The same rules as ../en.ts. */
export const m2En = {
  // YuhDrop: the drop card, the door for every other place
  "drops.card.open": "Opens the YuhDrop",
  "drops.card.loading": "Loading the YuhDrop",
  "drops.card.withdrawn": "This YuhDrop was withdrawn",
  "drops.card.unavailable": "This YuhDrop isn't available",
  "drops.card.problem": "Couldn't load · try again",
  "drops.card.offline": "You're offline · try again",
  // YuhCheck improvements (owner, 2026-12-23).
  'yuhcheck.checkIn': 'Check-in',
  'yuhcheck.stage.time-up': 'Planned time reached',
  'yuhcheck.choice.end-live': 'End YuhPub',
  'yuhcheck.choice.end-everyone': 'End for everyone',
  'yuhcheck.choice.block': 'Block',
  'yuhcheck.choice.report': 'Report',
  'yuhcheck.waiting': 'Waiting for connection',
  'yuhcheck.wrapRead': 'Wrapping up: 1 minute left.',
  'yuhcheck.wrapEnded': 'Wrap-up time is over. Nothing ends by itself.',
  'now.fromTitle': 'Meet someone from',
  'now.fromHint': 'Anywhere, or one country you choose.',
  'now.from': 'Country',
  'now.from.any': 'Anywhere',
  'now.meetFrom': 'Meet someone from {country}',
  'now.meetFromNow': 'Meet someone from {country} now',
  'now.meetNowRow': 'Meet someone now',
  'now.meetNowDetail': 'YuhHop · A video call with someone in another country',
} as const;
