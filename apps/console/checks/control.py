"""Console screen checks of YuhControl (registers/control.v1.json), like m5.py: l20.py holds the rest.

    (cd apps/console && npx next start -p 3199 &)
    CONSOLE=http://127.0.0.1:3199/staff python3 apps/console/checks/control.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console-control'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0]
R = json.load(open(os.path.join(HERE, '..', '..', '..', 'registers', 'control.v1.json')))
IDS = [t['id'] for t in R['things']]


def country(code, people, usd, budget, state, **more):
    parts = [0.44, 0.06, 0.32, 0.1, 0.01, 0.07]
    free = round(people * 0.94)
    return {'country': code, 'people': people, 'free': free, 'joined': round(people * 0.12), 'incomeMinor': round(people * 31.7), 'costs': dict(zip(IDS, [usd * x for x in parts])), 'usd': usd, 'each': usd / free, 'budget': budget, 'budgetEach': 0.06, 'own': False, 'state': state, 'step': 0, **more}


COUNTRIES = [country('NG', 48210, 3104.8, 2719.2, 'over', step=1), country('IN', 39120, 1987.4, 2206.4, 'near'), country('CD', 4120, 121.9, 232.3, 'fine'), country('VC', 212, 4.1, 20, 'fine', own=True, budgetEach=0.09)]
FULL = {
    'ok': True, 'month': '2026-12', 'isNow': True, 'day': 25, 'days': 31, 'test': True,
    'growth': {'days': [{'day': f'2026-12-{d:02d}', 'joined': [310, 280, 295, 402, 511, 620, 588][d % 7], 'here': 21000 + d * 640 + (d % 7) * 900} for d in range(1, 26)], 'joined': 10731, 'checked': 8120, 'invited': 2204, 'people': 91804, 'left': 118, 'back': {'of': 9310, 'share': 0.41}},
    'use': {'started': 60412, 'finished': 41877, 'nobodyFound': 3120, 'stopped': 5204, 'calls': 18220, 'rooms': 1204, 'pubs': 388, 'videos': 27750},
    'safety': {'urgent': 2, 'waiting': 41, 'urgentHours': 3, 'appeals': 6, 'videos': 18, 'late': 1, 'help': 0, 'reports': 1204, 'decided': 1163, 'inADay': 1080, 'appealsDecided': 52, 'changed': 9},
    'money': {'minor': 4183120, 'byKind': [{'kind': 'plan', 'minor': 3120450}, {'kind': 'org', 'minor': 410200}, {'kind': 'ads', 'minor': 390010}, {'kind': 'hours', 'minor': 262460}], 'bills': [{'id': 'b1', 'name': 'Google Cloud', 'usdMinor': 1240215}, {'id': 'b2', 'name': 'Amazon Simple Email Service', 'usdMinor': 6120}], 'billsMinor': 1246335},
    'costs': {'prices': [{'id': t['id'], 'usd': t['usd'], 'from': 'Africa’s Talking, bill of November' if t['id'] == 'texts' else t['from'], 'set': t['id'] == 'texts'} for t in R['things']], 'freeUsd': 5218.2, 'paidUsd': 811.4, 'sharedUsd': 96.03, 'freePeople': 86290, 'byThing': [{'id': i, 'usd': 5218.2 * x} for i, x in zip(IDS, [0.44, 0.06, 0.32, 0.1, 0.01, 0.07])], 'budgetEach': 0.06, 'countries': COUNTRIES, 'few': {'countries': 7, 'people': 14, 'usd': 0.62}},
    'steps': [{'what': 'price', 'about': 'texts', 'usd': 0.041, 'note': 'Africa’s Talking, bill of November', 'by': 'kofi.boateng', 'at': '2026-12-04T10:00:00.000Z'}, {'what': 'budget', 'about': 'VC', 'usd': 0.09, 'note': 'Few people and long distances', 'by': 'esi.owusu', 'at': '2026-12-03T10:00:00.000Z'}, {'what': 'bill', 'about': 'Google Cloud', 'usd': 12402.15, 'note': None, 'by': 'kofi.boateng', 'at': '2026-12-02T10:00:00.000Z'}],
}
ZERO = {k: 0 for k in FULL['safety']}
EMPTY = {**FULL, 'day': 1, 'growth': {'days': [{'day': '2026-12-01', 'joined': 0, 'here': 0}], 'joined': 0, 'checked': 0, 'invited': 0, 'people': 0, 'left': 0, 'back': None}, 'use': {k: 0 for k in FULL['use']}, 'safety': ZERO, 'money': {'minor': 0, 'byKind': [], 'bills': [], 'billsMinor': 0},
         'costs': {**FULL['costs'], 'freeUsd': 0, 'paidUsd': 0, 'sharedUsd': 0, 'freePeople': 0, 'byThing': [{'id': i, 'usd': 0} for i in IDS], 'countries': [], 'few': None}, 'steps': []}
problems = {}
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for width, scheme, d, zoom in [(360, 'light', 'ltr', 1), (390, 'dark', 'rtl', 1), (768, 'light', 'ltr', 1), (1280, 'dark', 'ltr', 1), (1280, 'light', 'ltr', 1), (360, 'light', 'ltr', 2)]:
        for state in ('full', 'month', 'change', 'empty', 'error'):
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            found = []
            page.on('pageerror', lambda e: found.append(str(e)))

            def handle(route, request, state=state):
                url = request.url
                if 'whoami' in url:
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['control']}
                elif request.method == 'POST':
                    data = {'ok': False, 'code': 'invalid', 'message': 'Say why. The other staff read this.', 'field': 'note'}
                elif '/internal/v1/control' in url:
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else EMPTY if state == 'empty' else FULL
                else:
                    data = {'ok': True}
                route.fulfill(status=(422 if request.method == 'POST' else 503) if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            # Someone with only this role starts here.
            page.get_by_role('heading', name='YuhControl').wait_for()
            page.get_by_text('Try again' if state == 'error' else 'What people did').first.wait_for()
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'full':
                for s in page.locator('summary').all():
                    s.click()
            if state == 'month':
                page.locator('.day-field').click()
                page.get_by_role('button', name='Next year').wait_for()
                assert page.locator('.day-cells button').count() == 12, 'not the twelve months'
            if state == 'change':
                page.get_by_role('button', name='Change: Text messages').click()
                page.get_by_role('button', name='Save', exact=True).click()
                page.locator('p.error').wait_for()
                page.get_by_label('Find a country').fill('s')
                page.get_by_text('Vincent').first.wait_for()
            name = f'control-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
    browser.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
