"""Console screen checks of build session M5's Shops, YuhPartners and YuhDev tabs (registers/shops.v1.json, yuhpartners.v1.json, yuhdev.v1.json), like m4.py: l20.py holds the rest.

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
ASK = {'id': 'ptr_01JDX4Q2M8N5P6R7S8T9V0W1Y2', 'at': '2026-12-24T08:00:00.000Z', 'programme': 'affiliate', 'state': 'waiting', 'words': 'I teach English online to about 40 adults and write a blog for them: https://amara-teaches.example/blog. I would tell them where they can practise with real people.', 'sentAt': '2026-12-24T08:00:00.000Z', 'person': 'amara.ngozi.ada.okafor.eze', 'country': 'NG', 'business': None, 'paying': 0, 'addedMinor': 0, 'canAct': True}
PARTNERS = {'ok': True, 'reasons': ['rules', 'misleading', 'spam', 'unclear', 'not-now'], 'items': [
    ASK, {**ASK, 'id': 'ptr_2', 'programme': 'integration', 'words': 'Our museum in Oaxaca would like to hold live tours on YuhShi each month.', 'person': 'museo.textil', 'country': 'MX'}, {**ASK, 'id': 'ptr_3', 'person': 'esi.owusu', 'canAct': False},
    {**ASK, 'id': 'ptr_4', 'state': 'in', 'programme': 'reseller', 'business': 'Kwame and Partners Agency', 'person': 'kwame.partners', 'country': 'GH', 'paying': 12, 'addedMinor': 48250}, {**ASK, 'id': 'ptr_5', 'state': 'paused', 'person': 'kofi.sounds', 'country': 'GH', 'paying': 3, 'addedMinor': 747}],
    'steps': [{'id': 'ptr_5', 'did': 'pause', 'reason': 'misleading', 'by': 'esi.owusu', 'at': '2026-12-23T10:00:00.000Z'}, {'id': 'ptr_4', 'did': 'approve', 'reason': None, 'by': 'kofi.boateng', 'at': '2026-12-22T10:00:00.000Z'}]}
DEV = {'id': 'dev_01JDX4Q2M8N5P6R7S8T9V0W1Y2', 'business': None, 'person': 'amara.ngozi.ada.okafor.eze', 'country': 'NG', 'what': 'A map of cultural events for my town: https://amara-teaches.example/map', 'tier': 'free', 'keys': 1, 'calls': 48213, 'chars': 1200, 'since': '2026-12-20T08:00:00.000Z', 'off': None, 'canAct': True}
DEVS = {'ok': True, 'reasons': ['rules', 'resale', 'tracking', 'load', 'unsafe'], 'items': [
    DEV, {**DEV, 'id': 'dev_2', 'business': 'Kwame and Partners Agency', 'person': 'kwame.partners', 'country': 'GH', 'tier': 'pro', 'keys': 3, 'calls': 1402877}, {**DEV, 'id': 'dev_3', 'person': 'kofi.sounds', 'off': {'reason': 'resale', 'note': 'Your site sells our lists.'}}, {**DEV, 'id': 'dev_4', 'person': 'esi.owusu', 'canAct': False}],
    'steps': [{'id': 'dev_3', 'did': 'off', 'reason': 'resale', 'by': 'esi.owusu', 'at': '2026-12-23T10:00:00.000Z'}]}
PROJECT = {'id': 'tpr_01JDX4Q2M8N5P6R7S8T9V0W1Y2', 'at': '2026-12-25T08:00:00.000Z', 'state': 'team', 'business': 'Okafor and Daughters Textile Studio', 'maker': 'amara.ngozi.ada.okafor.eze', 'title': 'A warm voice for a two-minute film about weaving', 'brief': 'The film shows one cloth from the first thread to the last. We need someone to read 240 words in Igbo.\n\nThe words are ready.', 'lang': 'en', 'category': 'voice', 'languages': ['ig', 'en'], 'people': 1, 'budget': 45000, 'wantedDays': None, 'openDays': 14, 'sentAt': '2026-12-25T08:00:00.000Z', 'flags': [], 'reports': [], 'canAct': True}
PROJECTS = {'ok': True, 'reasons': ['misleading', 'notAllowed', 'unclear', 'words', 'pay', 'personal', 'employment'], 'items': [
    PROJECT, {**PROJECT, 'id': 'tpr_2', 'business': 'Kofi Sounds', 'maker': 'kofi.sounds', 'title': 'Singer wanted, under 25', 'category': 'music', 'languages': [], 'people': 3, 'wantedDays': 14, 'flags': ['personal', 'employment', 'unpaid']}, {**PROJECT, 'id': 'tpr_3', 'state': 'open', 'title': 'Our menu in French', 'category': 'translation', 'reports': [{'reason': 'scam', 'note': 'They asked me to pay first.'}]}, {**PROJECT, 'id': 'tpr_4', 'canAct': False}],
    'steps': [{'id': 'tpr_01JDX4Q2M8N5P6R7S8T9V0W1Y9', 'did': 'decline', 'reason': 'personal', 'note': 'Say what they should be able to do.', 'by': 'esi.owusu', 'at': '2026-12-24T10:00:00.000Z'}]}
TASK = {'kind': 'task', 'options': [], 'skip': False}
TESTS = {'ok': True, 'reasons': ['identity', 'sensitive', 'misleading', 'length', 'unclear', 'words', 'unsafe'], 'refuse': ['notRead', 'nonsense', 'unkind'], 'answers': [], 'steps': [], 'items': [
    {'id': 'svy_5', 'kind': 'test', 'address': 'https://try.adom-foods.example/a-new-shop-page/with-a-long-address-that-has-to-break-somewhere', 'pictures': [{'id': 'pho_1', 'status': 'shown', 'width': 390, 'height': 844}, {'id': 'pho_2', 'status': 'held', 'width': 390, 'height': 844}], 'at': '2026-12-25T08:00:00.000Z', 'state': 'team', 'business': 'Adom Foods', 'businessKind': 'company', 'businessCountry': 'GH', 'lowFee': False, 'registered': '', 'maker': 'esi.owusu', 'title': 'Order a sauce on our new page', 'purpose': 'We are changing our shop page and want to see where people get stuck before it opens.', 'lang': 'en', 'countries': [], 'questions': [{**TASK, 'ask': 'Find out which sauce is the hottest'}, {**TASK, 'ask': 'Sign in and put two bottles in the basket'}, {'ask': 'What held you up?', 'kind': 'words', 'options': [], 'skip': True}], 'minutes': 5, 'payCents': 100, 'hourCents': 1200, 'people': 100, 'sentAt': '2026-12-25T08:00:00.000Z', 'flags': ['unsafe'], 'reports': [], 'canAct': True}]}
PIECE = {'id': 'pfp_01JDX4Q2M8N5P6R7S8T9V0W1Y2', 'owner': 'amara.ngozi.ada.okafor.eze', 'at': '2026-12-25T08:00:00.000Z', 'piece': {'title': 'Labels for a honey maker in Enugu', 'part': 'All the drawings', 'year': 2025, 'about': 'Two sisters keep forty hives and wanted a label their mother could read.', 'pictures': ['pho_1', 'pho_2'], 'on': None}, 'words': None, 'reports': [{'reason': 'scam', 'note': 'I drew this one, not her.'}], 'canAct': True}
FOLIOS = {'ok': True, 'reasons': ['misleading', 'contact', 'not-theirs', 'unkind', 'unclear'], 'reported': [PIECE, {**PIECE, 'id': 'usr_2', 'piece': None, 'words': {'line': 'Call me on the other app', 'about': ''}}, {**PIECE, 'id': 'pfp_3', 'canAct': False}],
    'pictures': [{'id': 'pho_9', 'title': 'Portrait of a drummer', 'why': 'C5', 'owner': 'kofi.sounds', 'at': '2026-12-25T09:00:00.000Z', 'canAct': True}], 'steps': [{'did': 'take-down', 'reason': 'not-theirs', 'by': 'esi.owusu', 'at': '2026-12-24T10:00:00.000Z'}]}
HELD = {'ok': True, 'items': [{'id': 'pho_1', 'what': 'picture', 'kind': 'profile', 'rule': 'no-hate', 'found': ['hate-symbol', 'weapons'], 'at': '2026-12-29T09:00:00.000Z'}, {'id': 'med_2', 'what': 'video', 'kind': 'exchange', 'rule': None, 'found': [], 'at': '2026-12-29T10:00:00.000Z'}, {'id': 'pho_3', 'what': 'picture', 'kind': 'profile', 'rule': 'be-yourself', 'found': ['possible-impersonation'], 'at': '2026-12-29T11:00:00.000Z'}]}
TABS = {'Pictures': ('pictures', HELD), 'Portfolios': ('portfolios', FOLIOS), 'Projects': ('talent', PROJECTS), 'YuhSurvey': ('surveys', TESTS), 'YuhDev': ('yuhdev', DEVS), 'Shops': ('shops', DESK), 'YuhPartners': ('yuhpartners', PARTNERS)}
problems = {}
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for width, scheme, d, zoom in [(360, 'light', 'ltr', 1), (390, 'dark', 'rtl', 1), (768, 'light', 'ltr', 1), (1280, 'dark', 'ltr', 1), (360, 'light', 'ltr', 2)]:
        for tab, state in [(t, s) for t in TABS for s in ('waiting', 'empty', 'error')]:
            base, full = TABS[tab]
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            found = []
            page.on('pageerror', lambda e: found.append(str(e)))

            def handle(route, request, state=state):
                url = request.url
                if '/pictures/' in url and '/file' in url or '/pictures/' in url and base != 'pictures':
                    return route.fulfill(status=200, content_type='image/svg+xml', body='<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844"><rect width="390" height="844" fill="#FDBA74"/></svg>')
                if 'whoami' in url:
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['content', 'safety']}
                elif url.endswith(f'/internal/v1/{base}'):
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else full if state == 'waiting' else {**full, 'items': [], 'steps': [], **({'pictures': [], 'reported': []} if tab == 'Portfolios' else {})}
                else:
                    data = {'ok': True, 'items': [], 'videos': [], 'connectors': [], 'waiting': []}
                route.fulfill(status=503 if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            page.get_by_role('tab', name=tab, exact=True).click()
            page.wait_for_timeout(500)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'waiting' and tab == 'Pictures':
                page.get_by_role('button', name='Show it', exact=True).first.click()
                page.get_by_role('button', name='Look at it', exact=True).first.click()
                page.wait_for_timeout(300)
            elif state == 'waiting':
                word = 'Switch off' if tab == 'YuhDev' else 'Take down' if tab == 'Portfolios' else 'Decline'
                page.get_by_role('button', name=word, exact=True).first.click()
                page.get_by_role('button', name=word, exact=True).first.click()
                page.locator('p.error').wait_for()
                for s in page.locator('summary').all():
                    s.click()
            name = f'{base}-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
