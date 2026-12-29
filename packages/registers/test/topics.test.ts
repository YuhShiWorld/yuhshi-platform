/** Rule "topics": YuhTopics, hashtags and rising YuhTopics (owner, 2026-12-09, ＋ Create brief decisions 7 and 8). */
import { describe, expect, it } from 'vitest';
import { create, names } from '../src/index';
import universal from '../../../registers/universal.v1.json';
import { HASHTAG_LIMIT, hashtagOf, hashtagsAllowedIn, hashtagsIn, risingTopics, topicKey, topicName, topics, withinLimit } from '../src/topics';

describe('rule "topics"', () => {
  it('is a universal rule', () => {
    expect(universal.rules.map((r) => r.id)).toContain('topics');
  });

  it('names YuhTopic and YuhStep in the names register', () => {
    const all = names.names.map((n) => n.name);
    expect(all).toEqual(expect.arrayContaining(['YuhTopic', 'YuhStep']));
  });

  it('writes YuhTopics in sentence case with names kept, and treats any capitalisation as one', () => {
    expect(topicName('street  food')).toBe('Street food');
    expect(topicName('TRADITIONAL music')).toBe('Traditional music');
    expect(topicName('jollof IN nigeria and ghana')).toBe('Jollof in Nigeria and Ghana');
    expect(topicKey('Street Food')).toBe(topicKey('STREET   food'));
    for (const t of topics.topic.starters) expect(topicName(t)).toBe(t);
  });

  it('writes hashtags in lower case, letters and numbers only', () => {
    expect(hashtagOf('Street Food')).toBe('streetfood');
    expect(hashtagOf('#Jollof2026')).toBe('jollof2026');
    expect(hashtagOf('Ẹ̀kọ́')).toBe('ẹ̀kọ́'.normalize('NFC'));
    expect(hashtagOf('  !!! ')).toBe('');
  });

  it('allows hashtags only where things are published, never in comments or messages', () => {
    for (const p of ['videos', 'posts', 'market-listings', 'events', 'lessons', 'courses']) expect(hashtagsAllowedIn(p), p).toBe(true);
    for (const p of ['comments', 'messages']) expect(hashtagsAllowedIn(p), p).toBe(false);
  });

  it('takes at most 5 hashtags, a YuhTopic\'s tag included (owner, 2026-12-11)', () => {
    expect(topics.hashtags.limit).toBe(5);
    expect(HASHTAG_LIMIT).toBe(5);
    expect(withinLimit(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(withinLimit(['a'])).toEqual(['a']);
  });

  it('moves hashtags out of the main text ("Move them")', () => {
    expect(hashtagsIn('Jollof at home #StreetFood with my cousins #lagos #streetfood')).toEqual({ tags: ['streetfood', 'lagos'], rest: 'Jollof at home with my cousins' });
    expect(hashtagsIn('No tags here')).toEqual({ tags: [], rest: 'No tags here' });
  });

  it('counts rising YuhTopics from different people, shows no numbers and lets countries take turns', () => {
    expect(topics.rising.showsNumbers).toBe(false);
    expect(topics.rising.ranksPeople).toBe(false);
    const many = (topic: string, country: string, n: number, prefix = topic) => Array.from({ length: n }, (_, i) => ({ topic, person: `${prefix}${i}`, country }));
    // One person posting many times counts once.
    const spam = Array.from({ length: 50 }, () => ({ topic: 'Spam Topic', person: 'one', country: 'NG' }));
    expect(risingTopics(spam)).toEqual([]);
    const choices = [...many('Street Food', 'NG', 9), ...many('Jollof', 'NG', 8), ...many('Samba', 'BR', 6), ...many('Tiny', 'PH', 2)];
    // Nigeria leads two topics, but Brazil takes its turn before Nigeria's second.
    expect(risingTopics(choices)).toEqual(['street food', 'samba', 'jollof']);
  });
});

describe('＋ Create camera (owner, 2026-12-09)', () => {
  const cam = create.camera;
  it('has the modes in the decided order, opening on YuhShi the first time', () => {
    expect(cam.modes.map((m) => m.label)).toEqual(['Glint', 'Yarn', 'YuhShi', 'Live', 'Lesson']);
    expect(cam.firstMode).toBe('yuhshi');
    expect(cam.modes[2]!.id).toBe('yuhshi');
  });
  it('offers lengths each format can take', () => {
    for (const m of cam.modes) if (m.records && 'lengths' in m) {
      const lengths = m.lengths as number[];
      expect(lengths).toContain(m.defaultLength);
      expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
    }
    expect(cam.modes.find((m) => m.id === 'glints')!.lengths!.at(-1)).toBe(180);
    expect(cam.modes.find((m) => m.id === 'yarns')!.lengths!.at(-1)).toBe(60);
  });
  it('never offers beauty or face-changing filters', () => {
    expect(cam.never).toEqual(expect.arrayContaining(['beauty filters', 'face-changing filters']));
    expect(cam.live.audiences).toEqual(['public', 'keepups', 'private']);
  });
});
