#!/usr/bin/env python3
"""
Builds the YuhShi place and language registers from the shared CruxOmni list (owner, 2026-12-10, LOCKED):
LynkOmni v0.188.2 (commit 544c7d9, Kosovo merged 2026-12-16) is the master copy of the 122 languages and 248 countries and territories.

    python3 scripts/generate-places.py <path to a LynkOmni checkout at 544c7d9>

Writes registers/places.v1.json, languages.v1.json, scripts.v1.json and language-waves.v1.json, with the sha256 of
every LynkOmni source file read, so a later run can prove YuhShi's copy matches the pinned version. YuhShi keeps its
own fonts (Font Blueprint: Figtree and Noto), price bands (Revenue and Pricing Plan) and names; it takes the language,
format, currency, time-zone and locale fields only, never LynkOmni's tax or payment fields.
"""
import glob
import hashlib
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/lynk-src/lynkomni-platform')
PIN = {'repository': 'LynkOmni/lynkomni-platform', 'version': 'v0.188.2', 'commit': '544c7d9'}

# The 122 (shared list, claude/cruxomni-languages-and-places.md): code, English name, native name, script, direction, wave.
# Wave "A" = the 50 live in LynkOmni (51 packs with sr-Latn); 4 to 14 follow LynkOmni's order.
LANGUAGES = """
am|Amharic|አማርኛ|ethiopic|ltr|A
ar|Arabic|العربية|arabic|rtl|A
be|Belarusian|Беларуская|cyrillic|ltr|A
bg|Bulgarian|Български|cyrillic|ltr|A
bn|Bengali (Bangla)|বাংলা|bengali|ltr|A
bs|Bosnian|Bosanski|latin|ltr|A
ckb|Kurdish (Sorani)|کوردی|arabic|rtl|A
de|German|Deutsch|latin|ltr|A
el|Greek|Ελληνικά|greek|ltr|A
en|English|English|latin|ltr|A
es|Spanish|Español|latin|ltr|A
fa|Persian (Farsi)|فارسی|arabic|rtl|A
fil|Filipino|Filipino|latin|ltr|A
fr|French|Français|latin|ltr|A
ha|Hausa|Hausa|latin|ltr|A
he|Hebrew|עברית|hebrew|rtl|A
hi|Hindi|हिन्दी|devanagari|ltr|A
hr|Croatian|Hrvatski|latin|ltr|A
hu|Hungarian|Magyar|latin|ltr|A
id|Indonesian|Bahasa Indonesia|latin|ltr|A
it|Italian|Italiano|latin|ltr|A
ja|Japanese|日本語|japanese|ltr|A
ko|Korean|한국어|hangul|ltr|A
ms|Malay|Bahasa Melayu|latin|ltr|A
nb|Norwegian Bokmål|Norsk bokmål|latin|ltr|A
nl|Dutch|Nederlands|latin|ltr|A
pl|Polish|Polski|latin|ltr|A
ps|Pashto|پښتو|arabic|rtl|A
pt|Portuguese|Português|latin|ltr|A
qu|Quechua (Southern Quechua)|Runasimi|latin|ltr|A
ro|Romanian|Română|latin|ltr|A
ru|Russian|Русский|cyrillic|ltr|A
rw|Kinyarwanda|Ikinyarwanda|latin|ltr|A
sd|Sindhi|سنڌي|arabic|rtl|A
sm|Samoan|Gagana Sāmoa|latin|ltr|A
sr|Serbian|Српски|cyrillic|ltr|A
sv|Swedish|Svenska|latin|ltr|A
sw|Swahili (Kiswahili)|Kiswahili|latin|ltr|A
ta|Tamil|தமிழ்|tamil|ltr|A
th|Thai|ไทย|thai|ltr|A
tr|Turkish|Türkçe|latin|ltr|A
ug|Uyghur|ئۇيغۇرچە|arabic|rtl|A
uk|Ukrainian|Українська|cyrillic|ltr|A
ur|Urdu|اردو|arabic|rtl|A
vi|Vietnamese|Tiếng Việt|latin|ltr|A
yi|Yiddish|ייִדיש|hebrew|rtl|A
yo|Yoruba|Yorùbá|latin|ltr|A
zh-Hans|Chinese (Simplified)|简体中文|han-simplified|ltr|A
zh-Hant|Chinese (Traditional)|繁體中文|han-traditional|ltr|A
zu|Zulu|isiZulu|latin|ltr|A
is|Icelandic|Íslenska|latin|ltr|4
mt|Maltese|Malti|latin|ltr|4
sq|Albanian|Shqip|latin|ltr|4
tg|Tajik|Тоҷикӣ|cyrillic|ltr|4
uz|Uzbek|Oʻzbek|latin|ltr|4
az|Azerbaijani|Azərbaycan|latin|ltr|4
cs|Czech|Čeština|latin|ltr|4
dv|Dhivehi (Divehi)|ދިވެހި|thaana|rtl|5
hy|Armenian|Հայերեն|armenian|ltr|5
st|Sesotho (Southern Sotho)|Sesotho|latin|ltr|5
fo|Faroese|Føroyskt|latin|ltr|5
to|Tongan|Lea fakatonga|latin|ltr|5
fi|Finnish|Suomi|latin|ltr|5
da|Danish|Dansk|latin|ltr|5
mn|Mongolian|Монгол|cyrillic|ltr|6
bi|Bislama|Bislama|latin|ltr|6
mg|Malagasy|Malagasy|latin|ltr|6
sk|Slovak|Slovenčina|latin|ltr|6
km|Khmer|ខ្មែរ|khmer|ltr|6
sl|Slovenian|Slovenščina|latin|ltr|6
ka|Georgian|ქართული|georgian|ltr|6
lt|Lithuanian|Lietuvių|latin|ltr|7
tvl|Tuvaluan|Te Ggana Tuuvalu|latin|ltr|7
kl|Greenlandic (Kalaallisut)|Kalaallisut|latin|ltr|7
ht|Haitian Creole|Kreyòl ayisyen|latin|ltr|7
sn|Shona|chiShona|latin|ltr|7
gn|Guarani|Avañeʼẽ|latin|ltr|7
so|Somali|Soomaali|latin|ltr|7
pau|Palauan|Tekoi ra Belau|latin|ltr|8
mh|Marshallese|Kajin M̧ajeļ|latin|ltr|8
et|Estonian|Eesti|latin|ltr|8
tpi|Tok Pisin|Tok Pisin|latin|ltr|8
na|Nauruan|Dorerin Naoero|latin|ltr|8
tk|Turkmen|Türkmen|latin|ltr|8
lo|Lao|ລາວ|lao|ltr|8
tkl|Tokelauan|Gagana Tokelau|latin|ltr|9
si|Sinhala|සිංහල|sinhala|ltr|9
lb|Luxembourgish|Lëtzebuergesch|latin|ltr|9
mk|Macedonian|Македонски|cyrillic|ltr|9
kk|Kazakh|Қазақ тілі|cyrillic|ltr|9
my|Burmese (Myanmar)|မြန်မာ|myanmar|ltr|9
ny|Chichewa (Nyanja)|Chichewa|latin|ltr|9
rn|Kirundi (Rundi)|Ikirundi|latin|ltr|10
tn|Setswana (Tswana)|Setswana|latin|ltr|10
lv|Latvian|Latviešu|latin|ltr|10
pap|Papiamento|Papiamentu|latin|ltr|10
gil|Gilbertese (Kiribati)|Taetae ni Kiribati|latin|ltr|10
tet|Tetum|Tetun|latin|ltr|10
ss|Swati (siSwati)|siSwati|latin|ltr|10
nan|Min Nan Chinese (Taiwanese Hokkien)|臺灣台語|han-traditional|ltr|11
niu|Niuean|Vagahau Niuē|latin|ltr|11
ca|Catalan|Català|latin|ltr|11
sg|Sango|Sängö|latin|ltr|11
ky|Kyrgyz|Кыргызча|cyrillic|ltr|11
dz|Dzongkha|རྫོང་ཁ|tibetan|ltr|11
ne|Nepali|नेपाली|devanagari|ltr|11
hif|Fiji Hindi|Fiji Baat|latin|ltr|12
fj|Fijian|Vosa Vakaviti|latin|ltr|12
zdj|Comorian, Ngazidja (Shingazidja)|Shingazidja|latin|ltr|12
wni|Comorian, Ndzwani (Shindzuani)|Shindzuani|latin|ltr|12
ty|Tahitian|Reo Tahiti|latin|ltr|12
nn|Norwegian Nynorsk|Norsk nynorsk|latin|ltr|12
ch|Chamorro|Finuʼ Chamoru|latin|ltr|13
ga|Irish (Gaeilge)|Gaeilge|latin|ltr|13
ay|Aymara|Aymar aru|latin|ltr|13
nd|North Ndebele (isiNdebele)|isiNdebele|latin|ltr|13
hak|Hakka Chinese|客家話|han-traditional|ltr|13
tzm|Central Atlas Tamazight|ⵜⴰⵎⴰⵣⵉⵖⵜ|tifinagh|ltr|14
mi|Māori|Te reo Māori|latin|ltr|14
ho|Hiri Motu|Hiri Motu|latin|ltr|14
gv|Manx (Gaelg)|Gaelg|latin|ltr|14
"""

# YuhShi's own fonts (Font Blueprint): Figtree where it covers the script, otherwise Noto Sans for the script.
# Case and letter spacing are never forced on the scripts marked noForcedCase (rule "scripts").
SCRIPTS = {
    'latin': ('Figtree', 'ltr', False), 'cyrillic': ('Noto Sans', 'ltr', False), 'greek': ('Noto Sans', 'ltr', False),
    'arabic': ('Noto Sans Arabic', 'rtl', True), 'hebrew': ('Noto Sans Hebrew', 'rtl', True), 'thaana': ('Noto Sans Thaana', 'rtl', True),
    'devanagari': ('Noto Sans Devanagari', 'ltr', True), 'bengali': ('Noto Sans Bengali', 'ltr', True), 'tamil': ('Noto Sans Tamil', 'ltr', True),
    'sinhala': ('Noto Sans Sinhala', 'ltr', True), 'thai': ('Noto Sans Thai', 'ltr', True), 'lao': ('Noto Sans Lao', 'ltr', True),
    'khmer': ('Noto Sans Khmer', 'ltr', True), 'myanmar': ('Noto Sans Myanmar', 'ltr', True), 'tibetan': ('Noto Serif Tibetan', 'ltr', True),
    'ethiopic': ('Noto Sans Ethiopic', 'ltr', True), 'tifinagh': ('Noto Sans Tifinagh', 'ltr', True), 'armenian': ('Noto Sans Armenian', 'ltr', False),
    'georgian': ('Noto Sans Georgian', 'ltr', True), 'han-simplified': ('Noto Sans SC', 'ltr', True), 'han-traditional': ('Noto Sans TC', 'ltr', True),
    'japanese': ('Noto Sans JP', 'ltr', True), 'hangul': ('Noto Sans KR', 'ltr', True),
}

# Full names as in the shared list (abbreviations written out).
NAMES = {
    'AE': 'United Arab Emirates', 'AG': 'Antigua and Barbuda', 'BA': 'Bosnia and Herzegovina', 'BL': 'Saint Barthélemy',
    'GS': 'South Georgia and the South Sandwich Islands', 'KN': 'Saint Kitts and Nevis', 'LC': 'Saint Lucia', 'MF': 'Saint Martin (French part)',
    'PM': 'Saint Pierre and Miquelon', 'SH': 'Saint Helena, Ascension and Tristan da Cunha', 'SJ': 'Svalbard and Jan Mayen',
    'ST': 'São Tomé and Príncipe', 'TC': 'Turks and Caicos Islands', 'TT': 'Trinidad and Tobago', 'UM': 'United States Minor Outlying Islands',
    'VC': 'Saint Vincent and the Grenadines', 'VI': 'United States Virgin Islands', 'WF': 'Wallis and Futuna',
}

# Price band (Revenue and Pricing Plan: Band A is the highest-income countries; B, C, D follow at 60%, 35%, 20%):
# World Bank income group high → A, upper-middle → B, lower-middle → C, low → D. A place the World Bank does not
# classify follows the country it belongs to; the few left are named here with the reason.
BAND = {'high': 'A', 'upper-middle': 'B', 'lower-middle': 'C', 'low': 'D'}
# LynkOmni's list gives the United States only its capital's zone (found 2026-12-25); these are the tz database's own.
MANY_ZONES = {'US': ['America/New_York', 'America/Detroit', 'America/Kentucky/Louisville', 'America/Kentucky/Monticello', 'America/Indiana/Indianapolis', 'America/Indiana/Vincennes', 'America/Indiana/Winamac', 'America/Indiana/Marengo', 'America/Indiana/Petersburg', 'America/Indiana/Vevay', 'America/Chicago', 'America/Indiana/Tell_City', 'America/Indiana/Knox', 'America/Menominee', 'America/North_Dakota/Center', 'America/North_Dakota/New_Salem', 'America/North_Dakota/Beulah', 'America/Denver', 'America/Boise', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'America/Juneau', 'America/Sitka', 'America/Metlakatla', 'America/Yakutat', 'America/Nome', 'America/Adak', 'Pacific/Honolulu']}
FOLLOWS = {
    'AI': 'GB', 'FK': 'GB', 'GS': 'GB', 'IO': 'GB', 'MS': 'GB', 'PN': 'GB', 'SH': 'GB',
    'BL': 'FR', 'GF': 'FR', 'GP': 'FR', 'MQ': 'FR', 'PM': 'FR', 'RE': 'FR', 'TF': 'FR', 'WF': 'FR', 'YT': 'FR',
    'UM': 'US', 'BQ': 'NL', 'AX': 'FI', 'SJ': 'NO', 'BV': 'NO', 'CX': 'AU', 'CC': 'AU', 'NF': 'AU', 'HM': 'AU',
    'CK': 'NZ', 'NU': 'NZ', 'TK': 'NZ', 'VA': 'IT', 'AQ': 'US', 'EH': 'MA',
}
# A place that opens in no language until its main language is built and passes translation testing (owner, 2026-12-15:
# "let it not open in any language until it is build"). Kosovo waits for Albanian: no opening language and no locale until
# then, so it never opens in Serbian or English by default; the person's own language choice decides. Serbian stays one of
# its languages. Once Albanian is live in LynkOmni's waves, the generator gives Kosovo Albanian.
OPENS_WHEN_READY = {'XK': 'sq'}

# The places counsel reviews before release (B22 G7); Kosovo joined the shared list on 2026-12-15 (owner).
SENSITIVE = ['TW', 'HK', 'MO', 'EH', 'PS', 'XK']


def sha(p):
    return hashlib.sha256(open(p, 'rb').read()).hexdigest()


def main():
    waves_p = os.path.join(SRC, 'design/fonts/language_waves.v1.json')
    scripts_p = os.path.join(SRC, 'design/fonts/scripts.v1.json')
    packs = sorted(glob.glob(os.path.join(SRC, 'contract/country-packs/*.json')))
    sources = {os.path.relpath(p, SRC): sha(p) for p in [waves_p, scripts_p, *packs]}
    waves = json.load(open(waves_p))

    langs = []
    for line in LANGUAGES.strip().splitlines():
        code, name, native, script, direction, wave = line.split('|')
        langs.append({'code': code, 'name': name, 'native': native, 'script': script, 'direction': direction, 'wave': wave})
    codes = {l['code'] for l in langs}
    # The shared list's waves must agree with LynkOmni's file exactly.
    live = set(waves['supported']) - {'sr-Latn'}
    assert live == {l['code'] for l in langs if l['wave'] == 'A'}, live ^ {l['code'] for l in langs if l['wave'] == 'A'}
    for w in waves['waves']:
        for l in w['languages']:
            assert l['code'] in codes, l
            if w['wave'] >= 4:
                assert next(x for x in langs if x['code'] == l['code'])['wave'] == str(w['wave']), (l, w['wave'])

    wb = json.load(open(os.path.join(ROOT, 'scripts/data/world-bank-income-fy2027.json')))['groups']
    geo_195 = set()
    import re
    for line in open(os.path.join(ROOT, 'packages/geo/src/countries.ts')):
        m = re.match(r"\s+([A-Z]{2}): '(member|observer)',", line)
        if m:
            geo_195.add(m.group(1))
    assert len(geo_195) == 195, len(geo_195)
    places = []
    for p in packs:
        d = json.load(open(p))
        if d['code'] == 'XX':
            continue
        c = d['code']
        main = [l for l in d['languages'] if l != 'sr-Latn']
        for l in main:
            assert l in codes or l == 'no', (c, l)
        wait = OPENS_WHEN_READY.get(c)
        ready = wait in live if wait else None
        group = wb.get(c) or wb.get(FOLLOWS.get(c, ''))
        assert group, f'no income group for {c}'
        places.append({
            'code': c,
            'name': NAMES.get(c, d['name']),
            'kind': 'country' if c in geo_195 else 'territory',
            'languages': d['languages'],
            'defaultLanguage': (wait if ready else None) if wait else d.get('ui_language') or main[0],
            'opensWhenReady': wait if wait and not ready else None,
            'regionalLanguages': d.get('regional_languages', []),
            'locale': (f'{wait}-{c}' if ready else None) if wait else d['locale'],
            'currencies': d.get('currencies') or [d['currency']],
            'timeZones': d.get('time_zones') or MANY_ZONES.get(c) or [d['tz']],
            'phoneCode': (d.get('phone') or {}).get('code'),
            'priceBand': BAND[group],
            'bandFrom': f'World Bank {group} income' + (f' (as {FOLLOWS[c]})' if c not in wb else ''),
            'sensitive': c in SENSITIVE,
            'legalConfirmed': False,
        })
    assert len(places) == 248, len(places)
    assert len(codes) + 1 == 122  # + Norwegian "no", served by Bokmål

    head = {'version': 1, 'source': PIN, 'sourceFiles': sources, 'rule': 'The shared CruxOmni list (owner, 2026-12-10, LOCKED). Generated by scripts/generate-places.py; never edited by hand. Any change is made in LynkOmni and YuhShi together and recorded in both build logs.'}
    out = os.path.join(ROOT, 'registers')
    json.dump({**head, 'about': 'The 248 countries and territories, each with its place pack: languages, default language, locale, currencies, time zones, phone code and price band. Geography only: countries.v1.json still opens accounts and money place by place (geo rules: the place only, never GPS or a precise location).', 'places': places}, open(os.path.join(out, 'places.v1.json'), 'w'), ensure_ascii=False, indent=1)
    json.dump({**head, 'about': 'The 122 interface languages of the shared list (121 + Norwegian "no", served by Bokmål). sr is offered in Cyrillic and Latin (sr-Latn, made letter for letter). Every language is system-translated and must pass the full translation testing at 100% before people can choose it.', 'aliases': {'no': 'nb'}, 'forms': {'sr': ['sr-Latn']}, 'languages': langs}, open(os.path.join(out, 'languages.v1.json'), 'w'), ensure_ascii=False, indent=1)
    used = sorted({l['script'] for l in langs})
    json.dump({**head, 'about': 'Every script of the 122 with its direction and YuhShi font (Font Blueprint: Figtree, otherwise Noto). noForcedCase: never uppercase or letter-spaced (rule "scripts").', 'scripts': {s: {'font': SCRIPTS[s][0], 'direction': SCRIPTS[s][1], 'noForcedCase': SCRIPTS[s][2]} for s in used}}, open(os.path.join(out, 'scripts.v1.json'), 'w'), ensure_ascii=False, indent=1)
    wv = {}
    for l in langs:
        wv.setdefault(l['wave'], []).append(l['code'])
    json.dump({**head, 'about': 'Wave A: the 50 live in LynkOmni, built first in YuhShi. Waves 4 to 14 in LynkOmni order. A wave is finished only when every language in it passes the translation testing and the 12 points.', 'waves': [{'wave': k, 'languages': v} for k, v in sorted(wv.items(), key=lambda kv: (kv[0] != 'A', int(kv[0]) if kv[0] != 'A' else 0))]}, open(os.path.join(out, 'language-waves.v1.json'), 'w'), ensure_ascii=False, indent=1)
    print(len(places), 'places,', len(codes) + 1, 'language codes,', len(used), 'scripts')


main()
