"""
L20 screen checks for the public site (CLAUDE.md rules 11 to 13): every live page at 360, 390, 768 and 1280 px,
light and dark, and 200% text; no sideways scrolling, cut-off, squeezed or mid-word-broken text, no console
errors. Runs against `next start` (after `next build`).

    pnpm --filter @yuhshi/site build && npx next start -p 3240   (in apps/site)
    SITE=http://127.0.0.1:3240 python3 checks/l20.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

from shot import whole

BASE = os.environ.get('SITE', 'http://127.0.0.1:3240')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(os.path.dirname(__file__), '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')
# '/#pledge-flag': the pledge form with a long country chosen, so its flag sits in the box (decision 10).
PAGES = ['/', '/#pledge-flag', '/facts', '/cookies', '/privacy-choices', '/nowhere', '/@ama.mensah/lists/k7m2p9qa', '/blog', '/blog/topics/safety', '/blog/corrections', '/blog/videos-now-fill-the-whole-screen', '/feedback', '/letter', '/emails/stop?key=abcdefghijklmnopqrstuvwx&choice=learning', '/letter/confirm?token=a', '/letter/settings?key=a&stop=1', '/support', '/support/case?key=a', '/help', '/yuhcheck', '/status', '/countries', '/countries/south-africa', '/countries/united-states', '/countries/saint-vincent-and-the-grenadines', '/countries/nowhere', '/open-source', '/open-source#all', '/#day-soon', '/#day-on', '/yuhcheck#day-on', '/events', '/events/language-cafe-01jdx4q2m8n5p6r7s8t9v0w1y2']
# The pages about each service, the documents and the company (2026-12-29).
NEW = ['/exchanges', '/passport', '/chat', '/missions', '/world', '/discover', '/phrasebook', '/search', '/studio', '/wallet', '/learn', '/explore', '/assistant', '/translate', '/lite', '/kind-words', '/account', '/age-checks', '/report', '/report-vulnerability', '/legal/terms', '/legal/privacy', '/legal/guidelines', '/brand', '/accessibility', '/compliance']
PAGES += NEW
if os.environ.get('ONLY'):
    PAGES = [x for x in PAGES if x in os.environ['ONLY'].split(',')] or NEW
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
            # YuhShi Day's line and ring show by the reader's own calendar.
            if '#day-' in path:
                pg.clock.set_fixed_time('2027-10-09T10:00:00' if path.endswith('-on') else '2027-09-20T10:00:00')
            answer = pg.goto(BASE + path)
            pg.wait_for_timeout(500)
            if path.endswith('#pledge-flag'):
                pg.select_option('select[name="country"]', 'VC')
                pg.wait_for_selector('.select-flag .flag[data-loaded]')
                pg.locator('#pledge').scroll_into_view_if_needed()
                pg.wait_for_timeout(200)
            if path.endswith('#all'):
                pg.evaluate("document.querySelectorAll('details').forEach((d) => (d.open = true))")
            if '#day-' in path:
                pg.locator('.day-soon' if path.endswith('soon') else '.day-on').wait_for()
            problems = pg.evaluate(CHECK)
            tag = f"site{path.replace('/', '-').replace('#', '-').replace('?', '-').replace('&', '-').replace('=', '-')}-{w}-{scheme}-x{z}"
            whole(pg, os.path.join(OUT, tag + '.png')) if os.environ.get('ONLY') else pg.screenshot(path=os.path.join(OUT, tag + '.png'))
            # The not-found page answers 404 on purpose; that is its only expected console message.
            errs = [e for e in errs if not (path.endswith('nowhere') and '404' in e)]
            # With no server behind the site, a page about one thing says so and answers 503 (rule "every-door").
            errs = [e for e in errs if not (answer and answer.status == 503 and '503' in e)]
            if problems or errs:
                report.append({'state': tag, 'problems': problems, 'console': errs[:3]})
            c.close()
    b.close()
with open(os.path.join(OUT, 'report.json'), 'w') as f:
    json.dump(report, f, indent=1)
print(json.dumps(report, indent=1))
if os.environ.get('L20_CI') and report:
    sys.exit(1)
