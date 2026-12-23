#!/usr/bin/env python3
"""G10 licence check (Master Blueprint L10; owner decision 2026-12-02).

Reads registers/licences.v1.json, lists every run-time dependency with pnpm, and fails when a package's licence
is blocked, unknown, or weak copyleft inside the phone app's tree (unless the register names it as a build tool
that never ships in the app). Runs its own self-test first.

    python3 scripts/check-licences.py            # the whole repository and the phone app
"""
import json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POLICY = json.loads((ROOT / 'registers/licences.v1.json').read_text())
ALLOWED = set(POLICY['allowed']['licences']) | set(POLICY['allowedForDataAndFonts']['licences'])
WEAK = set(POLICY['weakCopyleft']['licences'])
BUILD_TOOLS = set(POLICY['weakCopyleft']['buildToolsInTheAppTree'])
BLOCKED = tuple(POLICY['blocked']['prefixes'])


def single(lic: str, name: str, in_app: bool) -> str | None:
    """None when allowed, else the reason."""
    lic = lic.strip().strip('()').strip()
    if lic.startswith(BLOCKED):
        return f'{lic} is blocked'
    if lic in ALLOWED:
        return None
    if lic in WEAK:
        if in_app and name not in BUILD_TOOLS:
            return f'{lic} is weak copyleft and inside the phone app'
        return None
    return f'{lic} is not in the licences register'


def verdict(expr: str, name: str, in_app: bool) -> str | None:
    """SPDX expressions: OR passes when any choice passes; AND only when every part passes."""
    expr = expr.strip()
    while expr.startswith('(') and expr.endswith(')') and expr.count('(') == 1:
        expr = expr[1:-1].strip()
    if re.search(r'\s+OR\s+', expr):
        reasons = [verdict(p, name, in_app) for p in re.split(r'\s+OR\s+', expr)]
        return None if any(r is None for r in reasons) else '; '.join(r for r in reasons if r)
    if re.search(r'\s+AND\s+', expr):
        reasons = [verdict(p, name, in_app) for p in re.split(r'\s+AND\s+', expr)]
        bad = [r for r in reasons if r]
        return '; '.join(bad) if bad else None
    return single(expr, name, in_app)


def self_test():
    assert verdict('MIT', 'x', True) is None
    assert verdict('(BSD-3-Clause OR GPL-2.0)', 'node-forge', True) is None
    assert verdict('GPL-3.0-only', 'x', False) == 'GPL-3.0-only is blocked'
    assert verdict('AGPL-3.0-or-later', 'x', False)
    assert verdict('MIT AND OFL-1.1', 'font', True) is None
    assert verdict('MIT AND GPL-2.0', 'x', False)
    assert verdict('LGPL-3.0-or-later', '@img/sharp-libvips-linux-x64', False) is None
    assert verdict('LGPL-3.0-or-later', 'some-lib', True) == 'LGPL-3.0-or-later is weak copyleft and inside the phone app'
    assert verdict('MPL-2.0', 'lightningcss', True) is None
    assert verdict('WTFPL', 'x', False) == 'WTFPL is not in the licences register'
    assert verdict('UNKNOWN', 'x', False)


def listing(*args) -> dict:
    out = subprocess.run(['pnpm', *args, 'licenses', 'list', '--prod', '--json'], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    return json.loads(out or '{}')


def main() -> int:
    self_test()
    app = {p['name'] for ps in listing('--filter', '@yuhshi/app').values() for p in ps}
    problems, counted = [], 0
    for lic, packages in listing('-r').items():
        for p in packages:
            counted += 1
            why = verdict(lic, p['name'], p['name'] in app)
            if why:
                problems.append(f"  {p['name']}@{','.join(p.get('versions', []))}: {why}")
    # A check that saw nothing has checked nothing (it once listed only the root, which has no run-time packages: M3, 2026-12-23).
    if not app or counted < len(app):
        print(f'G10 licence check failed: pnpm listed only {counted} packages.')
        return 1
    if problems:
        print(f'G10 licence check failed ({len(problems)} of {counted} packages):\n' + '\n'.join(sorted(problems)))
        return 1
    print(f'G10 licence check passed: {counted} run-time packages ({len(app)} in the phone app).')
    return 0


if __name__ == '__main__':
    sys.exit(main())
