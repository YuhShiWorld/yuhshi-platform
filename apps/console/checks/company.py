"""Console screen checks of build session M5's Careers and newsroom tab (registers/company-pages.v1.json), like m4.py: l20.py holds the rest.

    (cd apps/console && npx next start -p 3199 &)
    CONSOLE=http://127.0.0.1:3199/staff python3 apps/console/checks/company.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console-company'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0]
ROLE = {'title': 'Safety reviewer, French and Yoruba', 'summary': 'Read reports from people on YuhShi and decide, kindly and fairly, what happens next.', 'words': '## What you do\n\nYou read what people report.\n\n- Look at urgent reports first', 'team': 'Safety', 'place': 'From home', 'remote': True, 'countries': ['BR', 'NG', 'PH'], 'hours': 'full', 'pay': 'US$1,800 to US$2,300 a month', 'closes': '2099-02-12', 'showAt': None, 'post': None}
STORY = {**ROLE, 'title': 'YuhShi opens its newsroom', 'summary': 'News from YuhShi now has a place of its own, where every story is read by two people first.', 'team': '', 'place': '', 'countries': [], 'pay': '', 'closes': None, 'showAt': '2099-01-04T08:00:00.000Z', 'post': 'our-newsroom'}
ITEM = {'id': 'cpg_1', 'kind': 'role', 'slug': None, 'draft': ROLE, 'live': None, 'state': 'review', 'at': '2026-12-24T08:00:00.000Z', 'shownAt': None, 'down': False, 'closed': False, 'checks': [], 'mine': False}
DESK = {'ok': True, 'items': [
    ITEM, {**ITEM, 'id': 'cpg_2', 'kind': 'story', 'slug': 'yuhshi-opens-its-newsroom', 'draft': STORY, 'live': STORY, 'state': 'approved', 'shownAt': '2099-01-04T08:00:00.000Z', 'mine': True},
    {**ITEM, 'id': 'cpg_3', 'draft': {**ROLE, 'title': 'Language Lead', 'pay': '', 'team': ''}, 'state': 'draft', 'mine': True}, {**ITEM, 'id': 'cpg_4', 'kind': 'story', 'draft': {**STORY, 'title': '', 'summary': '', 'words': ''}, 'state': 'draft', 'mine': True}],
    'steps': [{'title': 'YuhShi opens its newsroom', 'did': 'approve', 'note': None, 'by': 'amara.ngozi.ada.okafor.eze', 'at': '2026-12-23T10:00:00.000Z'}, {'title': 'Community manager', 'did': 'take-down', 'note': 'The role is filled', 'by': 'kofi.boateng', 'at': '2026-12-22T10:00:00.000Z'}]}
OPEN = {'review': 0, 'shown': 1, 'missing': 2, 'blank': 3}
problems = {}
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for width, scheme, d, zoom in [(360, 'light', 'ltr', 1), (390, 'dark', 'rtl', 1), (768, 'light', 'ltr', 1), (1280, 'dark', 'ltr', 1), (360, 'light', 'ltr', 2)]:
        for tab, state in [('Careers and news', s) for s in ('waiting', 'empty', 'error', *OPEN)]:
            base, full = 'company-pages', DESK
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            found = []
            page.on('pageerror', lambda e: found.append(str(e)))

            def handle(route, request, state=state):
                url = request.url
                if 'whoami' in url:
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['blog', 'content']}
                elif url.endswith(f'/internal/v1/{base}'):
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else full if state != 'empty' else {**full, 'items': [], 'steps': []}
                else:
                    data = {'ok': True, 'posts': [], 'topics': [], 'items': [], 'videos': [], 'connectors': [], 'waiting': []}
                route.fulfill(status=503 if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            page.get_by_role('tab', name=tab, exact=True).click()
            page.wait_for_timeout(500)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'waiting':
                page.locator('summary').click()
            if state in OPEN:
                page.get_by_role('button', name='Open', exact=False).nth(OPEN[state]).click()
                page.wait_for_timeout(200)
            if state == 'review':
                page.get_by_role('button', name='Approve').wait_for()
            if state == 'shown':
                page.get_by_label('Title').fill('YuhShi has a newsroom now')
                page.get_by_role('button', name='Back to the list').click()
                page.locator('p.error').wait_for()
            name = f'{base}-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
