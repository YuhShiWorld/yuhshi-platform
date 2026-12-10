# Glossaries

One file per language, `<code>.json`, read by check 5 (glossary) and check 10 (voice) of the full translation testing (`src/translation-testing.ts`):

```json
{ "terms": { "Keep up": "…" }, "avoid": ["…"], "sameAsEnglish": ["some.key"] }
```

Written and kept by the translation tool (`tools/translate`), never by hand. Product names (YuhShi, YuhHop, YuhGlint and the rest) are never in a glossary: they are never translated.
