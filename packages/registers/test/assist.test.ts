import { describe, expect, it } from 'vitest';
import { assist, assistFind, assistPosts, callTip, chatStarters } from '../src/assist';
import navigation from '../../../registers/navigation.v1.json';
import { m1En } from '../../i18n/src/packs/lanes/m1.en';
import { m1Ar } from '../../i18n/src/packs/lanes/m1.ar';
import { en as mainEn } from '../../i18n/src/packs/en';
import { ar as mainAr } from '../../i18n/src/packs/ar';

const enWords: Record<string, string> = { ...mainEn, ...m1En };
const arWords: Record<string, string> = { ...mainAr, ...m1Ar };
const en = (k: string) => enWords[k] ?? '';
const ar = (k: string) => arWords[k] ?? '';
const best = (q: string, w = en) => assistFind(q, w)[0]?.id ?? null;

describe('YuhAssist (registers/assist.v1.json)', () => {
  it('has words for every answer, a real screen behind every button, and answers its own questions', () => {
    const screens = new Set(navigation.screens.map((s) => s.id));
    for (const w of [en, ar]) {
      for (const f of assist.facts) {
        for (const k of ['q', 'a', 'words']) expect(w(`assist.${k}.${f.id}`), `${k} ${f.id}`).toBeTruthy();
        if (f.screen) {
          expect(screens.has(f.screen), f.screen).toBe(true);
          expect(w(`assist.screen.${f.id}`), f.id).toBeTruthy();
        }
        expect(best(w(`assist.q.${f.id}`), w), f.id).toBe(f.id);
      }
    }
  });
  it('finds the answer in the words of a question', () => {
    expect(best('Where do I change my language?')).toBe('language');
    expect(best('make it dark please')).toBe('display');
    expect(best('How do I edit a message I sent?')).toBe('editMessage');
    expect(best('how can I write to a friend')).toBe('chat');
    expect(best('I forgot my password')).toBe('security');
    expect(best('someone is using my work, copyright')).toBe('rights');
    expect(best('كيف أغير اللغة؟', ar)).toBe('language');
  });
  it('puts safety first, whatever else is asked', () => {
    expect(best('someone threatened me in a chat message, how do I block them')).toBe('safety');
    expect(best('I am scared')).toBe('safety');
    for (const q of ['I don’t want to live anymore', 'I want to die', 'I want to end my life', 'self-harm', 'he hit me', 'someone is blackmailing me']) expect(best(q), q).toBe('safety');
    expect(best('شخص يهددني في الدردشة', ar)).toBe('safety');
  });
  it('says nothing when it has no answer: never from the middle of a word, never a guess', () => {
    for (const q of ['What will the weather be on Friday?', 'who won the election', '???', '', 'spacecraft']) expect(best(q), q).toBeNull();
  });
  it('finds YuhBlog posts by the question’s own words only', () => {
    const posts = [{ title: 'Reply to YuhYarns in private', summary: 'Replies go to the creator alone.' }, { title: 'The floating player', summary: 'Keep watching.' }];
    expect(assistPosts('how do i use the floating player', 'how do i, the, use', posts)).toEqual([posts[1]]);
    expect(assistPosts('how do i', 'how do i', posts)).toEqual([]);
    expect(assistPosts('weather friday', '', posts)).toEqual([]);
  });
  it('gives a call tip only when the talk is clearly about something, once each, and stays silent on sensitive topics', () => {
    const talk = ['my grandmother taught me this recipe', 'we cook rice every Friday'];
    expect(callTip(talk, new Set(), en)).toMatchObject({ topic: 'food', key: 'assist.tip.food.1' });
    expect(callTip(talk, new Set(['assist.tip.food.1']), en)?.key).toBe('assist.tip.food.2');
    expect(callTip(['rice'], new Set(), en)).toBeNull();
    expect(callTip([...talk, 'she died last year'], new Set(), en)).toBeNull();
    expect(callTip([], new Set(), en)).toBeNull();
    for (const w of [en, ar]) for (const t of assist.tips.calls.topics) for (let i = 1; i <= assist.tips.calls.lines; i++) expect(w(`assist.tip.${t}.${i}`)).toBeTruthy();
  });
  it('suggests three different first messages, the same for one person', () => {
    const a = chatStarters('usr_kwame');
    expect(new Set(a).size).toBe(3);
    expect(chatStarters('usr_kwame')).toEqual(a);
    for (const id of a) expect(en(`assist.start.${id}`)).toBeTruthy();
  });
});
