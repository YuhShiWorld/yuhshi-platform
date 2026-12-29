#!/usr/bin/env python3
"""Builds packages/registers/src/kind-words.codes.json: slurs, sexual insults and swearing for Kind Words.

The phone checks private messages itself (Kind Words, owner 2026-12-08), so the list travels with the app. It travels as
codes (FNV-1a, 32 bits), never as readable words. Nothing is invented: an English word needs two of three published
lists, an Arabic one both lists. What people decide here is only what is LEFT OUT: names, everyday words and words
people use about themselves. Everyday insults ("idiot") are in registers/kind-words.v1.json, where they can be read.

    python3 scripts/build-kind-words.py     # needs npm and git; downloads the pinned lists
"""
import importlib.util, json, re, subprocess, tempfile, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('blocked', ROOT / 'scripts/build-blocked-words.py')
B = importlib.util.module_from_spec(spec); spec.loader.exec_module(B)
OUT = ROOT / 'packages/registers/src/kind-words.codes.json'
# Not a slur by themselves, a name, or what people call themselves.
LEFT_OUT = set(B.NEVER) | set(B.REVIEW) | {
    'christ', 'jesus', 'jesuschrist', 'hell', 'damn', 'goddamn', 'bloody', 'crap', 'bugger', 'swastika', 'neonazi', 'enby', 'cishet', 'bicon', 'twink',
    'gaysian', 'transbian', 'dyke', 'futanari', 'hermie', 'kraut', 'honkey', 'frogeater', 'pussycat', 'sex', 'sexy', 'sexual', 'sexuality', 'nude', 'nudity',
    'breasts', 'nipple', 'nipples', 'penis', 'vagina', 'vulva', 'anus', 'escort', 'kinky', 'erotic', 'genitals', 'lovemaking', 'intercourse', 'incest', 'rape', 'rapist', 'raping', 'xxx'}


def code(word: str) -> int:
    h = 0x811C9DC5
    for c in word: h = ((h ^ ord(c)) * 0x01000193) & 0xFFFFFFFF
    return h


def words(s: str) -> str: return ' '.join(re.findall(r'[a-z0-9]+', unicodedata.normalize('NFKD', s.lower()).encode('ascii', 'ignore').decode()))
def fold_ar(s: str) -> str: return re.sub(r'[\u064b-\u0655\u0640]', '', unicodedata.normalize('NFKC', s)).translate(str.maketrans('أإآىة', 'ااايه')).strip()


def main():
    with tempfile.TemporaryDirectory() as t:
        d = Path(t)
        for name in ('cuss', 'naughty-words'):
            (d / name).mkdir()
            tgz = B.sh('npm', 'pack', f'{name}@{B.NPM[name]}', '--silent', cwd=d).strip().split('\n')[-1]
            B.sh('tar', 'xzf', str(d / tgz), '-C', str(d / name), '--strip-components=1')
        for name, (url, commit) in B.GIT.items():
            B.sh('git', 'clone', '-q', url, str(d / name)); B.sh('git', 'checkout', '-q', commit, cwd=d / name)
        cuss = B.node(d, "import {cuss as e} from './cuss/index.js';console.log(JSON.stringify(e))")
        plist = json.loads((d / 'profanity-list/en.json').read_text())
        naughty = {words(x).replace(' ', '') for x in json.loads((d / 'naughty-words/en.json').read_text())}
        sure = {words(w).replace(' ', '') for w, n in cuss.items() if n == 2}
        arabic = {fold_ar(x) for x in json.loads((d / 'naughty-words/ar.json').read_text())} & {fold_ar(x) for x in (d / 'v2/data/ar.txt').read_text().split('\n')}
    out = {'hate': set(), 'sexual': set(), 'swear': set()}
    for e in plist:
        kind = 'hate' if {'racial', 'religious', 'lgbtq'} & set(e['tags']) or e['id'] in ('retard', 'spastic', 'fucktard') else 'swear' if 'general' in e['tags'] else 'sexual'
        # In this list "fu*ck" means the letter before the star any number of times; the check itself reads stretched words.
        forms = {words(v.replace('*', '')) for v in e['match'].split('|')}
        # One published form in a second list is enough for the word; its other forms are the first list's own.
        if not any(f.replace(' ', '') in naughty | sure for f in forms): continue
        out[kind] |= {f for f in forms if len(f) > 2 and f.replace(' ', '') not in LEFT_OUT and len(f.split()) <= 3}
    # Both Arabic lists also hold plain words for the body; only what is said as an insult is taken.
    insults = {fold_ar(x) for x in set(B.ARABIC.values())}
    out['sexual'] |= {a for a in arabic if a in insults}
    OUT.write_text(json.dumps({'version': 1, 'note': 'Codes of offensive words for Kind Words, never the words. Built by scripts/build-kind-words.py from published lists; never edited by hand.',
        'sources': [s for s in B.SOURCES], 'languages': ['en', 'ar'], **{k: sorted(code(w) for w in v) for k, v in out.items()}}, ensure_ascii=False) + '\n')
    print({k: len(v) for k, v in out.items()})


if __name__ == '__main__':
    main()
