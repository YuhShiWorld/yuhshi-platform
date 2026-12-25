/**
 * Rule "sentence-case" for the app's own words (owner, 2026-12-18: "It has been established as a rule text format is
 * Sentence case through out YuhShi ecosystem", replacing Title Case of 2026-12-08): every title, menu, tab, row,
 * button and label starts with a capital and every other word is small, except names (Yuh names, YuhShi, places,
 * languages, other companies' products). Only the names of YuhShi's own songs, filters and sticker families keep capitals.
 */
import { describe, expect, it } from 'vitest';
import { en } from '@yuhshi/i18n';
import { SMALL_WORDS, toSentenceCase } from '@yuhshi/registers';

const small = new Set<string>(SMALL_WORDS);
// "The Americas" is the name of a place (YuhShi Day).
const NAMES = /^(cultureDays\.|day\.region\.americas\.|videoEditor\.track\.|videoEditor\.filter\.|editor\.filter\.|filter\.|sticker\.family\.|country\.name\.|language\.name\.)/;
/** Written in Title Case: every word after the first that is not small starts with a capital. */
const titled = (v: string) => {
  const words = v.replace(/\{[^}]*\}/g, ' ').split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(1).filter((w) => !small.has(w.toLowerCase()));
  return words.length > 0 && words.every((w) => /^\p{Lu}/u.test(w));
};

describe('rule "sentence-case" for the app (owner, 2026-12-18)', () => {
  it('writes every title, menu, tab, row, button and label in sentence case; names keep their capitals', () => {
    // Labels that name another button or screen inside them ("Saved to Watch later", "Set up in Security").
    const NAMING = new Set(['confirm.setUp', 'group.personLabel', 'keepUpSettings.level.live-only', 'keepUpSettings.liveThrough', 'yarnReply.onlyKeepUps', /* the phone's own menus, word for word */ 'perm.steps.phone', 'perm.steps.iphone']);
    const wrong = Object.entries(en as Record<string, string>)
      .filter(([k, v]) => !NAMES.test(k) && !NAMING.has(k) && /\s/.test(v.trim()) && !/[.?!…]\s*$/.test(v) && (titled(v) || v.split(/\s+/).length <= 6) && toSentenceCase(v) !== v)
      .map(([k, v]) => `${k}: "${v}" should be "${toSentenceCase(v)}"`);
    expect(wrong).toEqual([]);
  });
});
