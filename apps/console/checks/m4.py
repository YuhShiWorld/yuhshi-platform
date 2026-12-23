"""Console screen checks of build session M4 (YuhLearn): the console's own l20.py belongs to M5, so M4's tab is looked at here.

    (cd apps/console && npx next start -p 3199 &)
    CONSOLE=http://127.0.0.1:3199/staff python3 apps/console/checks/m4.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console-m4'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0]
COURSE = {'id': 'crs_1', 'title': 'Everyday Twi for visitors', 'about': 'A calm first week of Twi: greet people the right way, buy fruit at the market and say thank you.', 'subject': 'languages', 'level': 'beginner',
          'outcomes': ['Greet an elder with respect', 'Count and bargain at the market'], 'priceCents': 1200, 'teacher': 'kofi.boateng', 'sentAt': '2026-12-22T09:00:00.000Z', 'approvals': 1, 'youApproved': False,
          'lessons': [{'id': f'vid_{i}', 'title': t, 'about': None, 'seconds': 420, 'preview': i == 0} for i, t in enumerate(['Greetings: morning, evening and meeting an elder', 'Numbers at the market', 'Saying thank you'])]}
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
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['content']}
                elif url.endswith('/learn/courses'):
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else {'ok': True, 'needed': 2, 'courses': [COURSE] if state == 'waiting' else []}
                else:
                    data = {'ok': True, 'items': [], 'videos': [], 'connectors': [], 'waiting': []}
                route.fulfill(status=503 if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            page.get_by_role('tab', name='YuhLearn').click()
            page.wait_for_timeout(500)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'waiting':
                page.locator('summary').first.click()
                page.get_by_role('button', name='Send back').click()
                page.locator('p.error').wait_for()
            name = f'learn-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
