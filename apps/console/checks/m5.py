"""Console screen checks of build session M5's Shops tab (registers/shops.v1.json), like m4.py: l20.py holds the rest.

    (cd apps/console && npx next start -p 3199 &)
    CONSOLE=http://127.0.0.1:3199/staff python3 apps/console/checks/m5.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console-m5'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0]
W = {'name': 'Okafor and Daughters Textile Studio', 'line': 'Handwoven cloth and patterns from Lagos', 'about': 'I draw every pattern by hand and weave the first piece myself before it goes on sale.'}
ITEM = {'code': 'k7fq2m9x', 'at': '2026-12-24T08:00:00.000Z', 'state': 'waiting', 'sentAt': '2026-12-24T08:00:00.000Z', 'words': W, 'before': None, 'owner': 'amara.ngozi.ada.okafor.eze', 'country': 'NG', 'onSite': False, 'reports': [], 'canAct': True}
DESK = {'ok': True, 'reasons': ['misleading', 'contact', 'not-theirs', 'unkind', 'unclear'], 'items': [
    ITEM, {**ITEM, 'code': 'r4tw8hzn', 'state': 'listed', 'onSite': True, 'words': {**W, 'name': 'Accra Sounds'}, 'owner': 'kofi.sounds', 'reports': [{'reason': 'scam', 'note': 'This name belongs to a studio in Osu.'}]},
    {**ITEM, 'code': 'x3ad6pqe', 'before': {**W, 'name': 'Esi draws'}, 'owner': 'esi.owusu', 'canAct': False}],
    'steps': [{'code': 'w5nk9tdq', 'did': 'take-down', 'reason': 'not-theirs', 'by': 'esi.owusu', 'at': '2026-12-23T10:00:00.000Z'}, {'code': 'w5nk9tdq', 'did': 'approve', 'reason': None, 'by': 'kofi.boateng', 'at': '2026-12-22T10:00:00.000Z'}]}
problems = {}
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for width, scheme, d, zoom in [(360, 'light', 'ltr', 1), (390, 'dark', 'rtl', 1), (768, 'light', 'ltr', 1), (1280, 'dark', 'ltr', 1), (360, 'light', 'ltr', 2)]:
        for state in ('waiting', 'empty', 'error'):
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            found = []
            page.on('pageerror', lambda e: found.append(str(e)))

            def handle(route, request, state=state):
                url = request.url
                if 'whoami' in url:
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['content', 'safety']}
                elif url.endswith('/internal/v1/shops'):
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else DESK if state == 'waiting' else {**DESK, 'items': [], 'steps': []}
                else:
                    data = {'ok': True, 'items': [], 'videos': [], 'connectors': [], 'waiting': []}
                route.fulfill(status=503 if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            page.get_by_role('tab', name='Shops', exact=True).click()
            page.wait_for_timeout(500)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'waiting':
                page.get_by_role('button', name='Decline').first.click()
                page.get_by_role('button', name='Decline').first.click()
                page.locator('p.error').wait_for()
                for s in page.locator('summary').all():
                    s.click()
            name = f'shops-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
