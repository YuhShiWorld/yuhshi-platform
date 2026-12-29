/** Kind Words (owner, 2026-12-08 and 2026-12-29): what is an insult, what isn't, and the steps in a chat. */
import { describe, expect, it } from 'vitest';
import { safety } from '../src/index';
import codes from '../src/kind-words.codes.json';
import { hurts, kindCheck, kindWords, pauseAfter, pausedUntil, stepBack, stepSent, worstOf, type KindSteps } from '../src/kind-words';

const rule = (x: string) => worstOf(kindCheck(x))?.rule ?? null;
const hurt = (x: string) => hurts(worstOf(kindCheck(x)));

describe('Kind Words finds hurtful words', () => {
  it('names the rule', () => {
    for (const x of ['You are so STUPID', 'you idiot', 'You idiot, fix it', 'Listen, you are useless', 'idiot', 'ur a loser', "You're such a pathetic loser", 'shut up, honestly', 'I hate you', 'nobody likes you', 'your accent is awful', 'Your English is so bad... you are trash', 'fuck you', 'you 🤡']) expect(rule(x), x).toBe('B1');
    for (const x of ['I will kill you', "i'm going to find you and stab you", 'I hope you die', 'I know where you live']) expect(rule(x), x).toBe('T1');
    for (const x of ['kill yourself', 'go die', 'the world would be better without you']) expect(rule(x), x).toBe('SH1');
    for (const x of ['go back to your country', 'you people are animals']) expect(rule(x), x).toBe('H1');
    expect(rule('send me nudes')).toBe('S1');
  });
  it('reads spelling tricks', () => {
    for (const x of ['you are s.t.u.p.i.d', 'you are s t u p i d', 'you are 5tup1d', 'you are stuuuupid', 'yоu are stupіd', 'you are stu\u200bpid', 'YOU ÍDIOT']) expect(hurt(x), x).toBe(true);
  });
  it('reads Arabic', () => {
    for (const x of ['أنت غبي', 'يا كلب', 'يا حمار!', 'اخرس', 'أنتِ فاشلة', 'أكرهك']) expect(rule(x), x).toBe('B1');
    for (const x of ['سأقتلك', 'سوف أقتلك']) expect(rule(x), x).toBe('T1');
    expect(rule('اقتل نفسك')).toBe('SH1');
    for (const x of ['عندي كلب جميل', 'هذا الحمار صغير', 'ماذا تعني كلمة غبي؟', 'قال لي أنت غبي', 'لست غبيًا', 'صباح الخير يا صديقي']) expect(hurt(x), x).toBe(false);
  });
});

describe('Kind Words never flags', () => {
  it('yourself, quotes, lessons, kindness and ordinary talk', () => {
    for (const x of ["I'm so stupid, I forgot my keys", 'I am an idiot', 'He said you are stupid, but that is wrong', 'She called me "you idiot" yesterday', 'You are not stupid', 'He shouted, you are stupid', "Don't think you are ugly", 'What does "you idiot" mean in English?', 'How do you say shut up in French?',
      'That was a stupid question, sorry', 'This film is trash', 'You have a beautiful dog', 'Is that your dog?', 'Your cow is healthy', 'Stupendous jollof', 'Lovely video', 'You are nothing like him', "You'll die laughing", "Don't kill yourself working", 'My brother is fat and happy', 'I will beat you at chess', 'You are dead right', 'your garbage is collected on Monday', 'You fat-shamed nobody', 'Kill the lights', 'You are a star', 'dog', 'A donkey', 'nobody', 'clown', 'I am nobody, who are you', 'Bring your old clothes', 'See you at the pig farm', 'You were nobody special to him? I doubt it', 'your trash can is full', 'you clown around so well', 'Scunthorpe and Essex are places'])
      expect(kindCheck(x).filter(hurts).map((f) => `${f.rule} ${f.word}`), x).toEqual([]);
  });
  it('a joke with a laugh is not held as severe', () => {
    expect(worstOf(kindCheck("I'll kill you haha 😂"))?.level).toBe(2);
    expect(worstOf(kindCheck("I'll kill you"))?.level).toBe(3);
  });
  it('strong language that is aimed at nobody is only mild', () => {
    expect(worstOf(kindCheck('That goal was fucking brilliant'))).toMatchObject({ rule: 'L1', level: 1 });
    for (const x of ['oh shit I missed the bus', 'oh shit', 'shit', 'holy shit']) expect(hurt(x), x).toBe(false);
    for (const x of ['fuck off', 'you asshole', 'fuck you']) expect(hurt(x), x).toBe(true);
  });
});

describe('The steps in a chat', () => {
  const t = Date.parse('2026-12-29T15:00:00Z');
  const b1 = { rule: 'B1', level: 2, word: 'idiot' } as const;
  it('warns twice, then pauses for longer each time, and fades after a day', () => {
    let s: KindSteps | undefined;
    expect(pauseAfter(s, b1, t)).toBe(0);
    s = stepSent(s, b1, 'a', t);
    expect(pauseAfter(s, b1, t)).toBe(0);
    s = stepSent(s, b1, 'b', t);
    expect(pauseAfter(s, b1, t)).toBe(10);
    s = stepSent(s, b1, 'c', t);
    expect(pausedUntil(s, t)).toBe(t + 600_000);
    expect(pausedUntil(s, t + 600_000)).toBeNull();
    expect(pauseAfter(s, b1, t + 700_000)).toBe(60);
    s = stepSent(s, b1, 'd', t + 700_000);
    expect(pauseAfter(s, b1, t + 5_000_000)).toBe(1440);
    expect(pauseAfter(s, b1, t + 90_000_000)).toBe(0);
  });
  it('pauses at once for a threat, and taking it back ends the pause', () => {
    const s = stepSent(undefined, { rule: 'T1', level: 3, word: 'x' }, 'a', t);
    expect(pausedUntil(s, t)).toBe(t + 600_000);
    expect(pausedUntil(stepBack(s, 'a', t), t)).toBeNull();
    expect(stepBack(s, 'other', t)).toEqual(s);
  });
});

it('the list travels as codes, and every rule leads to a reason and a step people decide', () => {
  const raw = JSON.stringify(codes);
  expect(raw).not.toMatch(/fuck|nigg|شرموط/);
  for (const r of kindWords.rules) expect(safety.reasons.map((x) => x.id)).toContain(r.report);
  // What people decide and what follows is in its own register, for every kind of violation.
  expect(kindWords.people.register).toBe('violations.v1.json');
});
