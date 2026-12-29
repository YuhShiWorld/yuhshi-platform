#!/usr/bin/env python3
"""Builds apps/api/src/blocked-words.v1.json: the words no username may hold and no random code may spell.

Contains offensive words. Nothing is invented here (split plan, M1 5): every word comes from published lists whose
licence G10 allows, and an English word is taken only when at least two of three independent lists hold it. An Arabic
word written in Latin letters is taken only when a list has that spelling and a published list has the word in Arabic.
What people decide here is only what is LEFT OUT or sent to a person: names, titles of faith, ordinary hobby words.

    python3 scripts/build-blocked-words.py     # needs npm and git; downloads the pinned lists
"""
import json, re, subprocess, tempfile, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'apps/api/src/blocked-words.v1.json'
NPM = {'cuss': '2.2.0', 'naughty-words': '1.2.0', '@faker-js/faker': '10.6.0', 'wordlist-english': '1.2.1',
       'an-array-of-english-words': '2.0.0', 'an-array-of-french-words': '2.0.0', 'an-array-of-spanish-words': '2.0.0'}
GIT = {'profanity-list': ('https://github.com/dsojevic/profanity-list', 'c27924319aa9bd6f917e3782b4f4b6604a50b652'),
       'v2': ('https://github.com/LDNOOBWV2/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words_V2', 'e2f7430cde6fcc755eca7243d5cf46fc0766ff29')}
SOURCES = [
    {'id': 'profanity-list', 'by': 'David Sojevic', 'url': GIT['profanity-list'][0], 'licence': 'MIT', 'version': GIT['profanity-list'][1]},
    {'id': 'cuss', 'by': 'Titus Wormer', 'url': 'https://github.com/words/cuss', 'licence': 'MIT', 'version': NPM['cuss']},
    {'id': 'naughty-words', 'by': 'Shutterstock, Inc. (List of Dirty, Naughty, Obscene, and Otherwise Bad Words)', 'url': 'https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words', 'licence': 'CC-BY-4.0', 'version': NPM['naughty-words'], 'changes': 'Reduced to words another list also holds; spaces and signs removed.'},
    {'id': 'ldnoobw-v2', 'by': 'LDNOOBWV2', 'url': GIT['v2'][0], 'licence': 'CC0-1.0', 'version': GIT['v2'][1]},
]

# Left out although the lists hold them: they are people's names, titles of faith or everyday words for someone.
NEVER = {
    'haji': 'a title for someone who made the pilgrimage, and a name', 'hajji': 'as haji', 'hadji': 'as haji',
    'shota': 'a Japanese and Georgian first name',
    'shrimping': 'work and a hobby', 'skeet': 'a sport', 'snowballing': 'play in the snow', 'pegging': 'an everyday word',
    'throating': 'only offensive beside other words', 'twinkie': 'a cake', 'santorum': 'a surname', 'knobbing': 'an everyday word',
    'domination': 'games and sport', 'cornhole': 'a garden game', 'bareback': 'riding a horse without a saddle',
}
# A person looks first: offensive to some, a real name or a plain word for others.
REVIEW = {
    'dick': 'a first name and a surname', 'kike': 'a Spanish short form of Enrique', 'quim': 'a Catalan short form of Joaquim',
    'paki': 'a first name and a surname', 'jap': 'a Dutch and Punjabi name', 'poon': 'a surname', 'kunt': 'a surname',
    'negro': 'a surname, and black in Spanish and Portuguese', 'hymie': 'a first name', 'pansy': 'a first name and a flower',
    'semen': 'a Russian and Ukrainian first name', 'horny': 'a Czech and Slovak surname', 'cumming': 'a surname', 'coon': 'a surname', 'coons': 'a surname',
    'hooker': 'a surname', 'cock': 'a surname', 'boner': 'a surname', 'sissy': 'a first name', 'fagot': 'a surname, and a bassoon in many languages',
    'khara': 'an Indian surname', 'nayek': 'a Bengali surname',
}
# Always refused wherever they stand, although two words side by side could spell them (music + until).
ANYWHERE = ['cunt', 'fuck', 'nigger', 'nigga', 'faggot', 'bitch']
# Refused as a word, but never inside a longer one, where names and good words hold them (Khawaldeh, mr.handsome, honky tonk).
AS_A_WORD = {'khawal', 'mrhands', 'honky', 'hotcarl', 'felch'}

# Latin spelling (cuss, or ldnoobw-v2) : the same word in Arabic (naughty-words, or ldnoobw-v2).
ARABIC = {
    '3ahera': 'عاهرة', '3ars': 'عرص', '5awal': 'خول', 'khawal': 'خول', '5anith': 'خنيث', '5oneeth': 'خنيث', '5oneth': 'خنيث', 'khanith': 'خنيث',
    '9a7ba': 'قحبة', 'ka7ba': 'كحبة', 'kahba': 'كحبة', 'gahba': 'قحبة', 'bezaz': 'بزاز', 'da3ara': 'دعارة', 'da3era': 'دعارة', 'dayooth': 'ديوث',
    'dayoth': 'ديوث', 'dayouth': 'ديوث', 'koso5tak': 'كس اختك', 'coso5tak': 'كس اختك', 'kosomak': 'كس امك', 'cosomak': 'كس امك', 'la7s': 'لحس',
    'labwa': 'لبوة', 'louat': 'لواط', 'louty': 'لوطي', 'manyak': 'منيك', 'manyok': 'منيوك', 'manyook': 'منيوك', 'metnak': 'متناك',
    'metnaka': 'متناكة', 'mo5anath': 'مخنث', 'neek': 'نيك', 'nayek': 'نيك', 'sharameet': 'شرموطة', 'sharmoot': 'شرموط', 'sharmot': 'شرموط',
    'sharmoota': 'شرموطة', 'sharmota': 'شرموطة', 'sharmuta': 'شرموطة', 'sharmouta': 'شرموطة', 'teez': 'طيز', 'teezo': 'طيز', 'teezak': 'طيز',
    'teezi': 'طيز', 'tezak': 'طيز', 'tizak': 'طيز', 'zeby': 'زبي', 'zebi': 'زبي', 'zebbi': 'زبي', 'zobr': 'زبر', 'zobry': 'زبر', '5ara': 'خرا', 'khara': 'خرا',
}


def sh(*a, cwd=None): return subprocess.run(a, cwd=cwd, check=True, capture_output=True, text=True).stdout
def lat(s): return re.sub('[^a-z0-9]', '', unicodedata.normalize('NFKD', s.lower()).encode('ascii', 'ignore').decode())


def fetch(d: Path):
    for name, v in NPM.items():
        to = d / name.split('/')[-1]
        to.mkdir()
        tgz = sh('npm', 'pack', f'{name}@{v}', '--silent', cwd=d).strip().split('\n')[-1]
        sh('tar', 'xzf', str(d / tgz), '-C', str(to), '--strip-components=1')
    for name, (url, commit) in GIT.items():
        sh('git', 'clone', '-q', url, str(d / name))
        sh('git', 'checkout', '-q', commit, cwd=d / name)


def node(d: Path, code: str): return json.loads(sh('node', '--input-type=module', '-e', code, cwd=d))


def main():
    with tempfile.TemporaryDirectory() as t:
        d = Path(t)
        fetch(d)
        read = lambda p: json.loads((d / p).read_text())
        cuss = node(d, "import {cuss as e} from './cuss/index.js';import {cuss as a} from './cuss/ar-latn.js';console.log(JSON.stringify({e,a}))")
        people = node(d, """import {allLocales} from './faker/dist/index.js';const out=[];const add=(v)=>typeof v==='string'?out.push(v):Array.isArray(v)?v.forEach(add):v&&typeof v==='object'?Object.values(v).forEach(add):0;
for(const l of Object.values(allLocales)){for(const k of ['first_name','last_name','middle_name'])add(l.person?.[k]);add(l.location?.city_name)}console.log(JSON.stringify(out))""")
        plist = read('profanity-list/en.json')
        naughty_en, naughty_ar = read('naughty-words/en.json'), read('naughty-words/ar.json')
        v2 = (d / 'v2/data/ar.txt').read_text().split('\n')
        words = {lat(w) for n in (10, 20, 35, 40, 50, 55) for v in ('english', 'american', 'british') for w in read(f'wordlist-english/{v}-words-{n}.json')}
        common = {lat(w) for n in (10, 20) for w in read(f'wordlist-english/english-words-{n}.json')}
        other = {lat(w) for lang in ('english', 'french', 'spanish') for w in read(f'an-array-of-{lang}-words/index.json')}
    names = {lat(n) for n in people}
    held: dict[str, set] = {}
    for e in plist:
        for v in e['match'].split('|'): held.setdefault(lat(v), set()).add('p')
    for w, sure in cuss['e'].items():
        if sure == 2: held.setdefault(lat(w), set()).add('c')
    for w in naughty_en: held.setdefault(lat(w), set()).add('n')
    english = {w for w, by in held.items() if len(by) >= 2 and len(w) > 2} - set(NEVER)
    unused = (set(NEVER) | set(REVIEW) | AS_A_WORD) - set(held) - set(ARABIC)
    if unused: raise SystemExit(f'not in any list, so not needed: {unused}')

    latin = {lat(w) for w in cuss['a']} | {lat(x) for line in v2 for x in line.split()}
    arabic = set(naughty_ar) | set(v2)
    for a, b in list(ARABIC.items()):
        if a not in latin or b not in arabic: raise SystemExit(f'{a} / {b} is not in a published list: take it out')

    whole = english | set(ARABIC)
    review = {w: why for w, why in REVIEW.items() if w in whole}
    whole -= set(review)
    everyday = (words | names | other) - set(held)

    def spelled_by_two(w):
        """Could two everyday words side by side spell it? "who" + "remembers"."""
        return any(any(c.endswith(w[:i]) for c in common) and any(c.startswith(w[i:]) for c in common) for i in range(1, len(w)))

    inside, safe = [], set()
    for w in sorted(whole):
        around = {x for x in everyday if w in x and x != w and not x.startswith(w)}
        if w in ANYWHERE: safe |= around
        elif w in AS_A_WORD or len(w) < 5 or around or any(w in n for n in names) or spelled_by_two(w): continue
        inside.append(w)
    # The first list also says which real words hold one of its own.
    for e in plist:
        if lat(e['id']) in inside:
            for x in e.get('exceptions', []):
                y = lat(x.replace('*', e['id']))
                if not y.startswith(lat(e['id'])): safe.add(y)
    safe |= {'snigger', 'niggardly'} & (words | set(held) | {'snigger'})
    # A longer form of the word itself is not a safe word (motherfuckers).
    safe = {x for x in safe if not re.search('fuck|bitch|cunts$', x)}
    inside = [w for w in inside if not any(o != w and o in w for o in inside)]
    whole = sorted(w for w in whole if not any(o in w for o in inside))

    # Random codes: read as letters, a refused draw costs nothing, so every word of 3 or more letters counts.
    alphabet = set(json.loads((ROOT / 'registers/addresses.v1.json').read_text())['items']['code']['alphabet'])
    codes = sorted({w for w in english | set(ARABIC) if len(w) >= 3 and set(w) <= alphabet and len(w) <= 9})
    codes = [w for w in codes if not any(o != w and o in w for o in codes)]

    OUT.write_text(json.dumps({
        'version': 1,
        'note': 'Offensive words, for refusing only. Built by scripts/build-blocked-words.py from published lists; never edited by hand. Read only by the server (apps/api/src/blocked-words.ts).',
        'sources': SOURCES,
        'languages': ['en', 'ar'],
        'inside': inside, 'whole': whole, 'review': review, 'safe': sorted(s for s in safe if s),
        'leftOut': NEVER, 'codes': codes,
    }, ensure_ascii=False, indent=1) + '\n')
    print(len(inside), 'anywhere;', len(whole), 'as a word;', len(review), 'for a person;', len(safe), 'safe;', len(codes), 'for codes')


if __name__ == '__main__':
    main()
