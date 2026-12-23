"""
Keeps the build sessions out of each other's files (owner, 2026-12-23; scripts/lanes.json).

A pull request from a branch named m1/… to m5/… may add any new file, and change only its own session's files, its
files in the lanes folders, and the shared lists. Anything else belongs to another session or to M: the note says
whose it is. Other branches (M's, Renovate's) are not checked.

    python3 scripts/check-lane.py                # the branch checked out, against origin/main
    python3 scripts/check-lane.py m3/market a b  # would m3 be allowed to change a and b?
"""
import fnmatch
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
MAP = json.load(open(os.path.join(HERE, 'lanes.json'), encoding='utf-8'))
LANES = [k for k in MAP if re.fullmatch(r'm[1-5]', k)]


def git(*args):
    return subprocess.run(['git', *args], check=True, capture_output=True, text=True, cwd=os.path.join(HERE, '..')).stdout


def matches(path, patterns):
    return any(fnmatch.fnmatchcase(path, p) for p in patterns)


def own(lane, path):
    return bool(re.search(rf'/lanes/{lane}\.', path)) or matches(path, MAP[lane]['files'])


def not_allowed(lane, changed):
    out = []
    for path in changed:
        others = [x for x in LANES if x != lane and re.search(rf'/lanes/{x}\.', path)]
        if not others and (own(lane, path) or matches(path, MAP['shared']['files'])):
            continue
        whose = others or [x for x in LANES if own(x, path)]
        out.append(f"{path} belongs to {' and '.join(w.upper() for w in whose) or 'M'}")
    return out


def main():
    given = sys.argv[1:]
    branch = given[0] if given else os.environ.get('GITHUB_HEAD_REF') or git('rev-parse', '--abbrev-ref', 'HEAD').strip()
    m = re.match(r'(m[1-5])/', branch)
    if not m:
        print(f'{branch}: not a build session branch (m1/ to m5/), nothing to check')
        return 0
    if len(given) > 1:
        changed = given[1:]
    else:
        base = git('merge-base', 'origin/main', 'HEAD').strip()
        # New files (A) are always allowed: they can not clash.
        changed = [line.split('\t')[1] for line in git('diff', '--name-status', '--no-renames', base, 'HEAD').splitlines() if line[0] != 'A']
    wrong = not_allowed(m[1], changed)
    if wrong:
        print(f'{m[1].upper()} changed files that are not its own. Undo these, and ask M for what you need in your notes:')
        print('\n'.join('  ' + x for x in wrong))
        return 1
    print(f'{m[1].upper()}: every changed file is its own ({len(changed)})')
    return 0


if __name__ == '__main__':
    sys.exit(main())
