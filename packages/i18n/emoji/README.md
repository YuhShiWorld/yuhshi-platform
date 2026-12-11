# Emoji search words

One file per language, `<code>.json`: every emoji's search words in that language, keyed by `emojiKey` from `@yuhshi/registers/emoji` (`emoji.1f600`). The English source is the search words in `registers/emoji.v1.json`.

Owner, 2026-12-11: emoji search "should work for 122 languages that will be added subsequently". So each language's emoji search words are part of its words: the translation tool (`tools/translate`) writes them with the rest of the language, never by hand, and the full translation testing checks them with all 11 checks. A language without them fails check 3 and can't be chosen. Its line in `src/emoji-words.ts` lets the app load the file the first time the picker opens.

In the app, search matches the person's own words and the English ones, so it works in every language from its first day.
