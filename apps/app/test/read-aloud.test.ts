/** Listen to this screen (registers/screen-help.v1.json listen): what is read, in which order, and what never is. */
import { beforeEach, describe, expect, it } from 'vitest';
import { wordsOf } from '../src/read-aloud';

describe('Listen to this screen', () => {
  beforeEach(() => {
    // jsdom lays nothing out: everything has one line unless it is hidden.
    Element.prototype.getClientRects = function (this: Element) {
      return (this.closest('[data-none]') ? [] : [{}]) as unknown as DOMRectList;
    };
  });
  const read = (html: string, lang = 'en') => {
    document.body.innerHTML = `<div id="m">${html}</div>`;
    return wordsOf(document.getElementById('m')!, lang).map((p) => [p.lang, p.words]);
  };
  it('reads in order, and says the pieces of one line together', () => {
    expect(read('<h1>Your passport</h1><p>Only <a>you</a> see it.</p>')).toEqual([['en', 'Your passport'], ['en', 'Only you see it.']]);
  });
  it('says words in the language they are written in', () => {
    expect(read('<p>Good morning</p><p lang="yo">Ẹ káàárọ̀</p>')).toEqual([['en', 'Good morning'], ['yo', 'Ẹ káàárọ̀']]);
  });
  it('never reads boxes, hidden details, signs or its own bar', () => {
    expect(read('<p aria-hidden="true">4417</p><textarea>my words</textarea><p data-none>far</p><p>•••• · —</p><div data-unread><p>1.5</p></div><p>Seen</p>')).toEqual([['en', 'Seen']]);
  });
});
