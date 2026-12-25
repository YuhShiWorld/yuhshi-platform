#!/usr/bin/env python3
"""Makes registers/culture-days.v1.json: the culture days of YuhAtlas and their dates, 2026 to 2032.

Every date is checked against the open `holidays` library (MIT, https://github.com/vacanza/holidays), which reads each
country's own laws and government lists. Nothing of the library is in YuhShi: only the dates that were looked up.
Run it again each year:  pip install holidays && python3 scripts/culture-days.py          (--check only compares)
A fixed day whose date the library doesn't have on that day stops the script; the few that rest on another source say it.
"""
import datetime as D, json, os, re, sys
from collections import Counter
import holidays

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'registers', 'culture-days.v1.json')
YEARS = range(2026, 2033)
PLACES = {p['code']: p for p in json.load(open(os.path.join(ROOT, 'registers', 'places.v1.json'), encoding='utf-8'))['places']}
cache = {}


def lib(c):
    if c not in cache:
        found = {}
        for cat in holidays.country_holidays(c).supported_categories:
            for y in YEARS:
                try:
                    h = holidays.country_holidays(c, years=y, language='en_US', categories=(cat,))
                except Exception:
                    h = holidays.country_holidays(c, years=y, categories=(cat,))
                for d, n in h.items():
                    found.setdefault(d, []).extend(n.split('; '))
        cache[c] = found
    return cache[c]


# National days, one for each place, by what the day is. Words: cultureDays.<kind>.
INDEPENDENCE = 'AG 11-01, AL 11-28, AM 09-21, AO 11-11, AR 07-09, AZ 05-28, BB 11-30, BD 03-26, BF 08-05, BI 07-01, BO 08-06, BR 09-07, BS 07-10, BY 07-03, BZ 09-21, CD 06-30, CF 08-13, CI 08-07, CL 09-18, CO 07-20, CR 09-15, CV 07-05, CY 10-01, DJ 06-27, DM 11-03, DO 02-27, DZ 07-05, EC 08-10, EE 02-24, ER 05-24, FI 12-06, FM 11-03, GA 08-16, GD 02-07, GE 05-26, GH 03-06, GM 02-18, GN 10-02, GQ 10-12, GR 03-25, GT 09-15, GW 09-24, GY 05-26, HN 09-15, HT 01-01, ID 08-17, IN 08-15, JM 08-06, JO 05-25, KG 08-31, KH 11-09, KI 07-12, KM 07-06, KN 09-19, KZ 12-16, LB 11-22, LC 02-22, LK 02-04, LR 07-26, LS 10-04, LY 12-24, MA 11-18, MD 08-27, ME 05-21, MG 06-26, MK 09-08, MM 01-04, MR 11-28, MT 09-21, MU 03-12, MV 07-26, MW 07-06, MX 09-16, MZ 06-25, NA 03-21, NE 08-03, NG 10-01, NI 09-15, NR 01-31, PA 11-28, PE 07-28, PG 09-16, PH 06-12, PK 08-14, PL 11-11, PW 10-01, PY 05-15, RW 07-01, SB 07-07, SC 06-29, SD 01-01, SL 04-27, SN 04-04, SO 07-01, SR 11-25, SS 07-09, ST 07-12, SV 09-15, SY 04-17, SZ 09-06, TD 08-11, TG 04-27, TJ 09-09, TL 05-20, TM 09-27, TN 03-20, TT 08-31, TZ 12-09, UA 08-24, UG 10-09, US 07-04, UY 08-25, UZ 09-01, VC 10-27, VE 07-05, VU 07-30, WS 06-01, ZM 10-24, ZW 04-18, AF 08-19'
NATIONAL = 'AD 09-08, AE 12-02, AT 10-26, AW 03-18, AX 06-09, BE 07-21, BG 03-03, BH 12-16, BJ 08-01, BN 02-23, BT 12-17, BW 09-30, CA 07-01, CG 08-15, CH 08-01, CK 08-04, CM 05-20, CN 10-01, CU 01-01, CW 07-02, CZ 10-28, DE 10-03, DK 06-05, EG 07-23, ES 10-12, FJ 10-10, FO 07-29, FR 07-14, GI 09-10, GL 06-21, HR 05-30, HU 08-20, IE 03-17, IM 07-05, IS 06-17, JP 02-11, KE 12-12, KP 09-09, KR 08-15, KW 02-25, LA 12-02, LI 08-15, LT 02-16, LU 06-23, LV 11-18, MC 11-19, MH 05-01, ML 09-22, MY 08-31, NL 04-27, NO 05-17, NU 10-19, NZ 02-06, OM 11-20, PT 06-10, QA 12-18, RO 12-01, RS 02-15, RU 06-12, SA 09-23, SE 06-06, SG 08-09, SI 06-25, SK 09-01, SM 09-03, SX 11-11, TH 12-05, TK 09-03, TV 10-01, VN 09-02, YE 05-22, ZA 04-27'
REPUBLIC = 'IT 06-02, MN 11-26, TR 10-29'
# Kept out on purpose: a person looks at these first.
LEFT = {'TO': 'Its days are kept on the nearest Monday now, and lists differ on which is the national day.', 'IL': 'People there and beside it live the day very differently; it needs people from both to word it.', 'AU': 'Its national day is mourned by many First Nations people; it needs their words.', 'IR': 'Its national days are about the state, not shared culture; Nowruz is there.', 'NP': 'Its Constitution Day moves with the Nepali calendar; it follows with that calendar.', 'IQ': 'Its national day was set lately and differs between lists.', 'ET': 'It has no single national day today; its new year is there.', 'GB': 'It has no national day; each of its nations has its own.'}
# A national day with a name and a story of its own has its own words.
OWN = {'IE': ('st-patrick', ('ga', 'Lá Fhéile Pádraig sona duit')), 'KE': ('jamhuri', None), 'NZ': ('waitangi', None), 'ZA': ('freedom-za', None)}
# National days the library doesn't list, each with where it comes from.
ELSEWHERE = {}


def table(c, pattern, first=True):
    """Each year's date of a day that moves, as the library has it."""
    out = {}
    for d in sorted(lib(c)):
        if any(re.search(pattern, n) and 'observed' not in n for n in lib(c)[d]):
            out.setdefault(str(d.year), d.isoformat())
    return out


def fixed(md, *checks):
    return ('fixed', md, checks)


def moves(c, pattern, moon=False):
    return ('table', c, pattern, moon)


def eid(pattern):
    """The commonest date of the places that have it as a day off; the moon can move it by a day in any of them."""
    years, where = {}, []
    for c in PLACES:
        t = {}
        for d in sorted(lib(c)):
            if any(re.match(pattern, n) and 'observed' not in n and 'Holiday' not in n.replace('Eid al-Fitr Holiday', 'Eid al-Fitr').replace('Eid al-Adha Holiday', 'Eid al-Adha') for n in lib(c)[d]):
                t.setdefault((d.year, d.month if d.year == 2030 else 0), d)
        if t:
            where.append(c)
            for (y, _), d in t.items():
                years.setdefault((y, _), Counter())[d] += 1
    return years, where


CARIBBEAN = [c for c in 'BB JM GY GD LC VC TT TC'.split()]
# id, places, rule, what may be said that day (language, words), whether it is a day of remembering
DAYS = [
    ('amazigh-new-year', ['MA', 'DZ'], moves('MA', 'Amazigh'), None, {'DZ': '01-12'}),
    ('christmas-january', ['EG', 'ET', 'ER', 'RS', 'GE', 'MK'], fixed('01-07', 'EG', 'ET', 'ER', 'RS', 'GE', 'MK'), None),
    ('republic-in', ['IN'], fixed('01-26', 'IN'), None),
    ('spring-festival', ['CN', 'SG', 'MY', 'ID', 'PH'], moves('CN', r'^Chinese New Year \(Spring Festival\)$'), ('zh', '新年快乐')),
    ('tet', ['VN'], moves('VN', '^Lunar New Year$'), ('vi', 'Chúc mừng năm mới')),
    ('seollal', ['KR'], moves('KR', '^Korean New Year$'), ('ko', '새해 복 많이 받으세요')),
    ('losar', ['BT'], moves('BT', '^Losar$'), ('dz', 'བཀྲ་ཤིས་བདེ་ལེགས།')),
    ('youth-cm', ['CM'], fixed('02-11', 'CM'), None),
    ('carnival', ['BR'], moves('BR', '^Carnival'), ('pt', 'Bom Carnaval')),
    ('holi', ['IN'], moves('IN', '^Holi$'), ('hi', 'होली मुबारक')),
    ('nowruz', ['AF', 'AZ', 'IR', 'KG', 'KZ', 'TJ', 'TM', 'UZ'], fixed('03-21', 'KG', 'KZ', 'UZ', 'IQ'), ('fa', 'نوروز مبارک')),
    ('songkran', ['TH'], fixed('04-13', 'TH'), ('th', 'สุขสันต์วันสงกรานต์')),
    ('summer-is', ['IS'], moves('IS', '^First Day of Summer$'), ('is', 'Gleðilegt sumar')),
    ('hung-kings', ['VN'], moves('VN', "^Hung Kings"), None),
    ('sham-ennessim', ['EG'], moves('EG', '^Spring Festival'), None),
    ('children-jp', ['JP'], fixed('05-05', 'JP'), None),
    ('may-revolution', ['AR'], fixed('05-25', 'AR'), None),
    ('madaraka', ['KE'], fixed('06-01', 'KE'), None),
    ('democracy-ng', ['NG'], fixed('06-12', 'NG'), None),
    ('juneteenth', ['US'], fixed('06-19', 'US'), None),
    ('midsummer', ['SE', 'FI'], moves('SE', '^Midsummer Eve'), ('sv', 'Glad midsommar')),
    ('matariki', ['NZ'], moves('NZ', '^Matariki$'), ('mi', 'Mānawatia a Matariki')),
    ('emancipation', CARIBBEAN, fixed('08-01', *CARIBBEAN), None),
    ('women-za', ['ZA'], fixed('08-09', 'ZA'), None),
    ('enkutatash', ['ET', 'ER'], moves('ET', '^Ethiopian New Year'), ('am', 'መልካም አዲስ ዓመት')),
    ('chuseok', ['KR'], moves('KR', '^Chuseok$'), ('ko', '즐거운 추석 보내세요')),
    ('mid-autumn', ['CN', 'SG', 'VN'], moves('CN', '^Mid-Autumn'), ('zh', '中秋快乐')),
    ('blessed-rainy', ['BT'], moves('BT', '^Blessed Rainy Day$'), None),
    ('heritage-za', ['ZA'], fixed('09-24', 'ZA'), None),
    ('hangeul', ['KR'], fixed('10-09', 'KR'), None),
    ('mashujaa', ['KE'], fixed('10-20', 'KE'), None),
    ('diwali', ['IN', 'FJ', 'GY', 'LK', 'MU', 'MY', 'SG', 'TT'], moves('IN', '^Diwali$'), ('hi', 'शुभ दीपावली')),
    ('day-of-the-dead', ['MX'], fixed('11-02'), None),
    ('culture-jp', ['JP'], fixed('11-03', 'JP'), None),
    ('black-awareness', ['BR'], fixed('11-20', 'BR'), None),
    ('thanksgiving', ['US'], moves('US', '^Thanksgiving Day$'), ('en', 'Happy Thanksgiving')),
    ('farmers', ['GH'], moves('GH', "^Farmers' Day$"), None),
]
# Days that move by a day from place to place, or with the moon or the sun.
MAY_MOVE = {'eid-fitr', 'eid-adha', 'diwali', 'holi', 'nowruz', 'losar'}
SOURCES = {'day-of-the-dead': 'UNESCO, Intangible Cultural Heritage, 2008: 1 and 2 November', 'nowruz': 'UN resolution 64/253: 21 March; the exact moment moves it by a day in some years'}


def build():
    bad, days = [], []
    for kind, text in (('independence', INDEPENDENCE), ('national', NATIONAL), ('republic', REPUBLIC)):
        for part in text.split(', '):
            c, md = part.split(' ')
            if PLACES[c]['sensitive'] or c in LEFT:
                bad.append(f'{c} is kept out')
            m, d = map(int, md.split('-'))
            names = [n for y in (2027, 2028) for n in lib(c).get(D.date(y, m, d), [])]
            if not names and c not in ELSEWHERE:
                near = [f'{k} {v}' for k, v in sorted(lib(c).items()) if k.year == 2027 and k.month == m]
                bad.append(f'{c} {md}: nothing that day; that month: {near}')
            if '--names' in sys.argv:
                print(kind, c, md, sorted(set(names)) or ELSEWHERE.get(c))
            days.append({'id': f'{kind}-{c.lower()}', 'words': OWN[c][0] if c in OWN else kind, 'places': [c], 'on': md, **({'say': {'lang': OWN[c][1][0], 'words': OWN[c][1][1]}} if c in OWN and OWN[c][1] else {}), **({'source': ELSEWHERE[c]} if c in ELSEWHERE and not names else {})})
    for name, pattern in (('eid-fitr', r'^Eid al-Fitr'), ('eid-adha', r'^Eid al-Adha')):
        years, where = eid(pattern)
        dates = sorted(c.most_common(1)[0][0].isoformat() for c in years.values())
        days.append({'id': name, 'words': name, 'places': where, 'dates': dates, 'mayMove': True, 'say': {'lang': 'ar', 'words': 'عيد مبارك'}})
    for id_, where, rule, say, *own in DAYS:
        x = {'id': id_, 'words': id_, 'places': where}
        if rule[0] == 'fixed':
            x['on'] = rule[1]
            m, d = map(int, rule[1].split('-'))
            for c in rule[2]:
                if not lib(c).get(D.date(2027, m, d)):
                    bad.append(f'{id_}: {c} has nothing on {rule[1]}')
        else:
            t = table(rule[1], rule[2])
            if len(t) < len(YEARS):
                bad.append(f'{id_}: only {t}')
            mds = {v[5:] for v in t.values()}
            x.update({'on': mds.pop()} if len(mds) == 1 else {'dates': sorted(t.values())})
        if own:
            x['places'] = [c for c in where if c not in own[0]]
            for c, md in own[0].items():
                m, d = map(int, md.split('-'))
                if not lib(c).get(D.date(2027, m, d)):
                    bad.append(f'{id_}: {c} has nothing on {md}')
                days.append({'id': f'{id_}-{c.lower()}', 'words': id_, 'places': [c], 'on': md})
        if id_ in MAY_MOVE:
            x['mayMove'] = True
        if say:
            x['say'] = {'lang': say[0], 'words': say[1]}
        if id_ in SOURCES:
            x['source'] = SOURCES[id_]
        days.append(x)
    if bad:
        sys.exit('\n'.join(bad))
    return days


def main():
    days = build()
    head = {
        'version': 1,
        'source': 'Keep up settings, section 1 (owner, 2026-12-17, LOCKED: "culture-days" for a place); owner, 2026-12-25: "Go". Built by session M4.',
        'rule': 'A culture day is a day a place keeps as its own: its national day, a festival, a new year. Each has one or two plain sentences on what it means, written with respect, and sometimes the words people say that day. Dates are made and checked only by scripts/culture-days.py, never typed. A day set by the moon says it may move by a day. Beside a country\'s official national day, never a day of war, a party or a ruler, a day two peoples live as each other\'s loss, or a sacred day used as decoration. The national days of places whose status people disagree on, and the days in leftOut, wait for people from there. No counts, and nothing about who keeps which day: YuhShi never asks or guesses anyone\'s religion or origin.',
        'datesFrom': f'The open "holidays" library, version {holidays.__version__} (MIT), which reads each country\'s own laws and lists; a day with another source says so.',
        'years': [YEARS[0], YEARS[-1]],
        'tellDaysBefore': 3,
        'tellNote': 'Someone who keeps up with a place hears of a day this many days before (mine).',
        'aheadDays': 365,
        'leftOut': LEFT,
        'nationalDayWaits': sorted(c for c, p in PLACES.items() if p['sensitive']),
    }
    lines = ',\n'.join('  ' + json.dumps(d, ensure_ascii=False) for d in days)
    text = json.dumps(head, ensure_ascii=False, indent=1)[:-2] + ',\n "days": [\n' + lines + '\n ]\n}\n'
    if '--check' in sys.argv:
        now = json.load(open(OUT, encoding='utf-8'))
        sys.exit(0 if now['days'] == days else 'The register and the library differ: run scripts/culture-days.py and look at what changed.')
    open(OUT, 'w', encoding='utf-8').write(text)
    print(len(days), 'days,', len({c for d in days for c in d['places']}), 'places')


main()
