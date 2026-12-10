# Translation records

One file per language, `<code>.json`, written by the translation tool (`tools/translate`) for every word it translates: the text, its back-translation to English with a meaning score, the two independent passes and how well they agree, and for crucial texts (legal, payment, privacy, safety, consent, age check) the number of passes that agreed. Checks 6, 7 and 11 of the full translation testing read them. A word without a record fails, so no language can pass without going through the tool.
