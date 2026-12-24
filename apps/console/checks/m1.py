"""Console screen checks of build session M1 (YuhSupport), like m4.py: the console's own l20.py is M5's.

    (cd apps/console && npx next start -p 3199 &)
    CONSOLE=http://127.0.0.1:3199/staff python3 apps/console/checks/m1.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console-m1'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0]
CASE = {'id': 'sup_1', 'number': 'YS-4K7QW2', 'topic': 'cart', 'lang': 'fr', 'urgent': True, 'signedIn': False, 'at': '2026-12-23T07:20:00.000Z'}
OPEN = {**CASE, 'state': 'answered', 'stars': None, 'details': {'device': 'web', 'language': 'fr', 'country': 'CM'}, 'username': 'amara.ngozi.okafor', 'writing': True, 'translates': False, 'cart': True, 'messages': [
    {'id': 'a', 'staff': False, 'you': False, 'words': 'Mon panier est vide depuis ce matin et quelqu’un me menace.', 'translated': 'My cart is empty since this morning and someone is threatening me.', 'photo': None, 'at': '2026-12-23T07:00:00.000Z'},
    {'id': 'b', 'staff': True, 'you': True, 'words': 'Thank you for telling us. I am looking at it now.', 'translated': None, 'photo': None, 'at': '2026-12-23T07:20:00.000Z', 'sign': 'read'}]}
problems = {}
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for width, scheme, d, zoom in [(360, 'light', 'ltr', 1), (390, 'dark', 'rtl', 1), (768, 'light', 'ltr', 1), (1280, 'dark', 'ltr', 1), (360, 'light', 'ltr', 2)]:
        for state in ('waiting', 'case', 'empty', 'error'):
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            found = []
            page.on('pageerror', lambda e: found.append(str(e)))

            def handle(route, request, state=state):
                url = request.url
                if 'whoami' in url:
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['feedback']}
                elif url.endswith('/cart'):
                    data = {'ok': True, 'items': [{'kind': 'listing', 'title': 'Basket patterns from Bamenda', 'qty': 1, 'later': False}]}
                elif url.endswith('/support/sup_1'):
                    data = {'ok': True, **OPEN}
                elif '/support?' in url:
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else {'ok': True, 'here': False, 'totals': {'open': 1, 'closed': 12} if state != 'empty' else {}, 'rating': {'cases': 12, 'mean': 4.4} if state != 'empty' else None, 'cases': [CASE] if state != 'empty' else []}
                else:
                    data = {'ok': True, 'items': [], 'videos': [], 'connectors': [], 'waiting': []}
                route.fulfill(status=503 if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            page.get_by_role('tab', name='YuhSupport').click()
            page.wait_for_timeout(500)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'case':
                page.get_by_role('button', name='I’m here').click()
                page.get_by_role('button', name='Open YS-4K7QW2').click()
                page.get_by_role('button', name='See their YuhCart (logged)').click()
                page.get_by_text('Basket patterns').wait_for()
            name = f'support-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
