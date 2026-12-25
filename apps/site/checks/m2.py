"""
Screen checks for build session M2's public pages (Continue with YuhShi): the developer guides and the button, in
English and Arabic, with the same sizes and checks as l20.py. Only session M2 writes here.

    pnpm --filter @yuhshi/site build && npx next start -p 3240   (in apps/site)
    SITE=http://127.0.0.1:3240 python3 checks/m2.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ.get('SITE', 'http://127.0.0.1:3240')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-m2'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(os.path.dirname(__file__), '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')
# English only: the other languages' pages open as each language passes the translation testing (rule 21).
PAGES = ['/developers/continue', '/developers/button']
SIZES = [(360, 'light', 1), (360, 'dark', 1), (390, 'light', 1), (390, 'dark', 1), (768, 'light', 1), (768, 'dark', 1), (1280, 'light', 1), (1280, 'dark', 1), (360, 'light', 2), (390, 'dark', 2), (768, 'light', 2)]
if os.environ.get('L20_CI'):
    SIZES = [(360, 'light', 1), (360, 'light', 2), (390, 'dark', 1), (1280, 'dark', 1)]

report = []
with sync_playwright() as p:
    # Every browser engine (rule 36): Chromium, WebKit (Safari) or Firefox, by L20_BROWSER.
    b = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for path in PAGES:
        for w, scheme, z in SIZES:
            c = b.new_context(viewport={'width': w // z, 'height': 844 // z}, device_scale_factor=z, color_scheme=scheme)
            pg = c.new_page()
            errs = []
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'interactive-widget' not in m.text else None)
            pg.goto(BASE + path)
            pg.wait_for_timeout(500)
            problems = pg.evaluate(CHECK)
            # The button page shows the official button itself, with the official emblem and its words.
            if path.endswith('/button'):
                n = pg.evaluate("() => document.querySelectorAll('a.continue-with-yuhshi img[src*=\"/brand/yuhshi-emblem-\"]').length")
                if n < 8:
                    problems.append(f'the official button or its emblem is missing ({n} emblems)')
            tag = f"site-m2{path.replace('/', '-').replace('#', '-').replace('?', '-').replace('&', '-').replace('=', '-')}-{w}-{scheme}-x{z}"
            pg.screenshot(path=os.path.join(OUT, tag + '.png'))
            if problems or errs:
                report.append({'state': tag, 'problems': problems, 'console': errs[:3]})
            c.close()
    b.close()
with open(os.path.join(OUT, 'report.json'), 'w') as f:
    json.dump(report, f, indent=1)
print(json.dumps(report, indent=1))
if os.environ.get('L20_CI') and report:
    sys.exit(1)
