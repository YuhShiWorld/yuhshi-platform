#!/usr/bin/env python3
"""
Builds registers/emoji.v1.json, the full emoji picker (owner, 2026-12-11: "Every single emoji ... should be available",
in WhatsApp's groups, "Applicable across all Applicable areas of Yuhshi"; "Phone's own emoji": the phone's emoji font
draws them, so YuhShi ships the list and its search words, never pictures).

    python3 scripts/generate-emoji.py

Reads the emojibase-data package (MIT, a development dependency; owner chose it on 2026-12-11: "Install it") from
node_modules and writes, for each group in WhatsApp's order, every emoji up to MAX_VERSION with its English name and
search words and, where it has them, its five one-tone skin versions. Emoji newer than MAX_VERSION are left out because
many phones in use draw them as empty boxes; raise it as phones catch up. Records the package version and the sha256 of
the file read, so a later run can show the copy matches.
"""
import hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PKG = os.path.join(ROOT, 'node_modules', 'emojibase-data')
SRC = os.path.join(PKG, 'en', 'data.json')
OUT = os.path.join(ROOT, 'registers', 'emoji.v1.json')

# Emoji 15.1 (2023): drawn by iOS 17.4+, Android 15+, and by Noto Color Emoji on most Android phones updated since 2024.
# Every emoji the data has (owner, 2026-12-17: "Build all emojies families ... in full"). Emoji newer than DRAWN_BY_ALL
# are listed in `newer` with their version, and each phone shows them only once its own emoji font can draw them, so
# nobody sees empty boxes.
MAX_VERSION = 99
DRAWN_BY_ALL = 15.1

# WhatsApp's groups, in its order. emojibase group numbers: 0 smileys & emotion, 1 people & body, 2 components (skin
# tones and hair alone, never shown), 3 animals & nature, 4 food & drink, 5 travel & places, 6 activities, 7 objects,
# 8 symbols, 9 flags.
GROUPS = [
    ('smileys', [0, 1], '😀'),
    ('animals', [3], '🐻'),
    ('food', [4], '🍔'),
    ('activity', [6], '⚽'),
    ('travel', [5], '🚗'),
    ('objects', [7], '💡'),
    ('symbols', [8], '💕'),
    ('flags', [9], '🏳️'),
]


def words(e):
    seen, out = set(), []
    for w in [*e['label'].lower().replace(':', ' ').replace(',', ' ').split(), *(t.lower() for t in e.get('tags', []))]:
        if w not in seen:
            seen.add(w)
            out.append(w)
    return ' '.join(out)


def tones(e):
    """The five versions with one skin tone each (light to dark), or None. Two-person emoji use the same tone twice."""
    if not e.get('skins'):
        return None
    by = {}
    for s in e['skins']:
        t = s.get('tone')
        if s.get('version', 0) > MAX_VERSION:
            continue
        if isinstance(t, int):
            by.setdefault(t, s['emoji'])
        elif isinstance(t, list) and len(set(t)) == 1:
            by.setdefault(t[0], s['emoji'])
    return [by[t] for t in range(1, 6)] if all(t in by for t in range(1, 6)) else None


def main():
    raw = open(SRC, 'rb').read()
    data = json.loads(raw)
    version = json.load(open(os.path.join(PKG, 'package.json')))['version']
    groups = []
    for gid, nums, tab in GROUPS:
        rows = sorted((e for e in data if e.get('group') in nums and e.get('version', 99) <= MAX_VERSION), key=lambda e: (nums.index(e['group']), e['order']))
        groups.append({'id': gid, 'tab': tab, 'emoji': [[e['emoji'], words(e), *([t] if (t := tones(e)) else [])] for e in rows]})
    newer = {e['emoji']: e['version'] for e in data if e.get('group') in [n for _, ns, _ in GROUPS for n in ns] and e.get('version', 0) > DRAWN_BY_ALL}
    for e in data:
        for s in e.get('skins') or []:
            if s.get('version', 0) > DRAWN_BY_ALL and e.get('group') in [n for _, ns, _ in GROUPS for n in ns]:
                newer[s['emoji']] = s['version']
    out = {
        'version': 1,
        'source': {
            'package': 'emojibase-data',
            'packageVersion': version,
            'licence': 'MIT',
            'file': 'en/data.json',
            'sha256': hashlib.sha256(raw).hexdigest(),
            'chosen': 'owner, 2026-12-11: "Install it"',
        },
        'maxVersion': max(e.get('version', 0) for e in data),
        'drawnByAll': DRAWN_BY_ALL,
        'newer': newer,
        'rule': (
            "Every emoji up to maxVersion (owner, 2026-12-17: all families in full); those in newer show only on phones whose emoji font draws them. In the eight usual groups (Recent first, then smileys and people, animals and nature, "
            'food and drink, activity, travel and places, objects, symbols, flags), drawn by the phone\'s own emoji font. '
            'Search matches the start of any search word. One skin tone for the person, remembered on the device, with the '
            'last 30 used kept as Recent. Each entry: [emoji, search words, optional five one-tone versions light to dark]. '
            'Built by scripts/generate-emoji.py; never edit by hand.'
        ),
        'recentMax': 30,
        'groups': groups,
    }
    with open(OUT, 'w') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    n = sum(len(g['emoji']) for g in groups)
    print(f'{n} emoji in {len(groups)} groups, {os.path.getsize(OUT)} bytes')


if __name__ == '__main__':
    main()
