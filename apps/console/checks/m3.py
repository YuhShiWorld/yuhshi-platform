"""Screen checks of build session M3's Console tabs (YuhMarket and YuhStore, and their safety), with l20.py's own page check and the
same sizes. l20.py belongs to session M5, so these live here until M joins them. Run like l20.py:

    pnpm --filter @yuhshi/console build && npx next start -p 3199   (in apps/console)
    python3 checks/m3.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

from shot import whole

BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console-m3'
os.makedirs(OUT, exist_ok=True)
# The app's own page check, taken the way l20.py takes it.
with open(os.path.join(os.path.dirname(__file__), '..', '..', 'app', 'checks', 'l20.py')) as f:
    CHECK = f.read().split('CHECK = r"""')[1].split('"""')[0]

LONG = 'amara.ngozi.ada.okafor.eze'
FILE = {'id': 'fil_1', 'name': 'The night market of Onitsha, the complete illustrated edition.epub', 'bytes': 24000000, 'ext': 'epub', 'check': 'none', 'clip': None}
SOUND = {'id': 'fil_2', 'name': 'Amapiano beat pack.zip', 'bytes': 81000000, 'ext': 'zip', 'check': 'harmful', 'clip': {'kind': 'audio', 'status': 'shown', 'seconds': 30}}
base = {'about': 'A graphic story in six parts about one night in the biggest market in Onitsha, told by the people who sell there.', 'languages': ['en', 'ig'], 'sample': None, 'culture': None, 'whatsNew': None, 'clip': None, 'pictures': [], 'country': 'NG', 'own': False, 'cultureRules': False, 'isUpdate': False}
ITEMS = [
    {**base, 'id': 'lst_1', 'code': 'k7m2p9q1', 'category': 'comics', 'title': 'The night market of Onitsha: a graphic story in six parts', 'prices': {'once': 499}, 'files': [FILE], 'pictures': [{'id': 'pho_1', 'status': 'shown'}, {'id': 'pho_2', 'status': 'held'}], 'by': LONG, 'isUpdate': True, 'whatsNew': 'Part six is here.'},
    {**base, 'id': 'lst_2', 'code': 'k7m2p9q2', 'category': 'beats', 'title': 'Amapiano beat pack', 'prices': {'personal': 299, 'commercial': 1199, 'extended': 3599}, 'files': [SOUND], 'by': 'kofi.sounds', 'country': 'GH'},
    {**base, 'id': 'lst_3', 'code': 'k7m2p9q3', 'category': 'festival-guides', 'title': 'A first-timer’s guide to Durbar', 'prices': {'free': True}, 'files': [FILE], 'by': 'adaeze.makes', 'culture': 'advisor', 'cultureRules': True},
    {**base, 'id': 'lst_4', 'code': 'k7m2p9q4', 'category': 'slides', 'title': 'Clean pitch slides', 'prices': {'once': 999}, 'files': [FILE], 'by': 'ama.mensah', 'own': True},
]
SELLERS = [
    {'userId': 'usr_1', 'username': LONG, 'country': 'ZA', 'askedAt': '2026-12-20T10:00:00.000Z', 'identity': True, 'payout': True, 'firstDone': True, 'firstByYou': False, 'own': False},
    {'userId': 'usr_2', 'username': 'kofi.sounds', 'country': 'GH', 'askedAt': '2026-12-21T10:00:00.000Z', 'identity': True, 'payout': False, 'firstDone': False, 'firstByYou': False, 'own': False},
]
FOUND = [
    {'id': 'lst_1', 'code': 'k7m2p9q1', 'title': ITEMS[0]['title'], 'category': 'comics', 'sellerId': 'usr_1', 'by': LONG, 'onSale': True, 'takenDown': False, 'sellerPaused': False, 'reasons': ['scam']},
    {'id': 'lst_2', 'code': 'k7m2p9q2', 'title': 'Amapiano beat pack', 'category': 'beats', 'sellerId': 'usr_2', 'by': 'kofi.sounds', 'onSale': False, 'takenDown': True, 'sellerPaused': True, 'reasons': []},
]
problem = {'kind': 'not-as-described', 'note': 'Parts four and five are the same file.', 'at': '2026-12-21T10:00:00.000Z', 'answer': 'Sorry! Part five is fixed in the new version.', 'decision': None, 'decisionNote': None, 'appealed': False}
PROBLEMS = [
    {'id': 'ord_1', 'number': 'YS-7K2M9QXA', 'title': ITEMS[0]['title'], 'amount': 499, 'currency': 'USD', 'at': '2026-12-20T10:00:00.000Z', 'appealNote': None, 'decidedByYou': False, 'problem': problem},
    {'id': 'ord_2', 'number': 'YS-Q4RT8WZN', 'title': 'Amapiano beat pack', 'amount': 1199, 'currency': 'USD', 'at': '2026-12-18T10:00:00.000Z', 'appealNote': 'The files still don’t open on my phone.', 'decidedByYou': True, 'problem': {**problem, 'kind': 'does-not-open', 'answer': None, 'decision': 'seller', 'decisionNote': 'The files open on three devices.', 'appealed': True}},
]
app = {'category': 'learning', 'line': 'A phrase game to play with your Phrasebook', 'about': 'Match phrases with their meaning, alone or with a friend beside you on a YuhGo. Each round takes about two minutes.', 'uses': ['languages', 'save'], 'newUses': [], 'keeps': 'Your game progress', 'languages': ['en', 'fr'], 'lite': True, 'offline': 'partly', 'price': {'free': True},
       'address': None, 'returns': [], 'codeBytes': 184000, 'icon': {'id': 'pho_i'}, 'pictures': [{'id': 'pho_1'}], 'whatsNew': None, 'own': False, 'isUpdate': False}
APPS = [
    {**app, 'id': 'app_1', 'code': 'a7m2p9q1', 'kind': 'mini-app', 'name': 'PhraseQuest', 'dev': 'LinguaWorks', 'by': 'lingua.works', 'isUpdate': True, 'newUses': ['save'], 'whatsNew': 'Rounds with a friend.', 'together': 'everyone'},
    {**app, 'id': 'app_2', 'code': 'a7m2p9q2', 'kind': 'connected-app', 'name': 'TutorBridge', 'dev': 'Sofia Marchetti-Oyelaran Studio for Playful Things', 'by': LONG, 'price': {'amount': 499, 'way': 'monthly', 'trialDays': 7}, 'address': 'https://tutorbridge.com/', 'returns': ['https://tutorbridge.com/sign-in/return-from-yuhshi'], 'codeBytes': None},
    {**app, 'id': 'app_3', 'code': 'a7m2p9q3', 'kind': 'mini-app', 'name': 'Culture Cards', 'dev': 'Ama Mensah', 'by': 'ama.mensah', 'own': True, 'uses': []},
]
LISTED = [
    {'id': 'app_1', 'code': 'a7m2p9q1', 'name': 'PhraseQuest', 'line': app['line'], 'kind': 'mini-app', 'by': LONG, 'running': True, 'off': False, 'pick': True, 'own': False, 'reasons': ['scam']},
    {'id': 'app_4', 'code': 'a7m2p9q4', 'name': 'Shop Books', 'line': 'Your YuhMarket sales in one tidy sheet', 'kind': 'connected-app', 'by': 'kofi.sounds', 'running': False, 'off': True, 'pick': False, 'own': False, 'reasons': []},
]
REVIEWS = [{'id': 'arv_1', 'stars': 1, 'words': 'Rude words about the person who made it.', 'name': 'PhraseQuest', 'reason': 'harassment'}]
service = {'about': 'I draw a logo from the meaning of your name, with three first ideas to choose from and two rounds of changes.', 'languages': ['en', 'fr'], 'from': 4000, 'days': 7, 'country': 'GH', 'own': False, 'isUpdate': False, 'pictures': []}
SERVICES = [
    {**service, 'id': 'wsv_1', 'code': 'w7m2p9q1', 'category': 'design', 'title': 'Logos with a story behind them, for bakeries, bands and brave ideas', 'by': LONG, 'pictures': [{'id': 'pho_1', 'status': 'shown'}, {'id': 'pho_2', 'status': 'held'}], 'isUpdate': True},
    {**service, 'id': 'wsv_2', 'code': 'w7m2p9q2', 'category': 'research', 'title': 'What to know before you open a shop in Accra', 'by': 'kofi.sounds', 'from': None, 'days': None},
    {**service, 'id': 'wsv_3', 'code': 'w7m2p9q3', 'category': 'writing', 'title': 'Wedding speeches', 'by': 'ama.mensah', 'own': True},
]
SERVED = [
    {'id': 'wsv_1', 'code': 'w7m2p9q1', 'title': SERVICES[0]['title'], 'category': 'design', 'by': LONG, 'shown': True, 'takenDown': False, 'own': False, 'reasons': ['scam']},
    {'id': 'wsv_4', 'code': 'w7m2p9q4', 'title': 'Posters', 'category': 'design', 'by': 'kofi.sounds', 'shown': False, 'takenDown': True, 'own': False, 'reasons': []},
]
JOBS = [{'id': 'wjb_1', 'title': 'Logos with a story', 'problem': True, 'reasons': []}, {'id': 'wjb_2', 'title': 'Subtitles in five languages', 'problem': False, 'reasons': ['harassment']}]
JOB = {'id': 'wjb_1', 'title': 'Logos with a story', 'brief': 'A logo for my bakery in Kigali: warm colours, a loaf in it.', 'quoteNote': None, 'briefFiles': [{'id': 'fil_1', 'name': 'The shop front, seen from the other side of the road.jpg', 'bytes': 840000, 'check': 'clean'}], 'stages': [
    {'id': 'wst_1', 'n': 1, 'title': 'First ideas', 'what': 'Three sketches', 'amount': 5000, 'days': 4, 'revisions': 1, 'number': 'YS-7K2M9QXA', 'step': 'in-dispute', 'dueAt': '2026-12-22T10:00:00.000Z', 'late': True, 'deliveries': [{'id': 'wdl_1', 'n': 1, 'words': 'Here are the ideas.', 'changes': 'Could the loaf be rounder?', 'at': '2026-12-21T10:00:00.000Z', 'files': [{'id': 'fil_2', 'name': 'Three ideas.pdf', 'bytes': 2400000, 'check': 'harmful'}]}]}],
    'notes': [{'id': 'n1', 'by': 'buyer', 'event': 'asked', 'words': '', 'at': '2026-12-19T10:00:00.000Z'}, {'id': 'n2', 'by': 'seller', 'event': None, 'words': 'Lovely. Is the loaf a real one you bake?', 'at': '2026-12-19T11:00:00.000Z'}]}
BASIC = {'ok': True, 'lines': [{'country': 'NG', 'way': 'dial', 'number': '*384*98*2210#', 'partner': 'africas-talking', 'cost': 'free'}, {'country': 'CI', 'way': 'text', 'number': '+2250700000000', 'partner': 'africas-talking', 'cost': 'usual'}],
         'addresses': [{'partner': 'africas-talking', 'way': 'dial', 'url': 'https://api.yuhshi.com/webhooks/africas-talking/basic/dial?key=sample-key-only-for-this-check'}, {'partner': 'infobip', 'way': 'text', 'url': 'https://api.yuhshi.com/webhooks/infobip/basic/text?key=sample-key-only-for-this-check'}],
         'totals': {'linked': 128, 'daily': None}, 'waitsFor': ['a dial code, a text number or a call number for each country, put in here']}
# The safety desk (registers/violations.v1.json): accounts to close, words that may hurt, reports with what follows.
BRINGS = {'outcome': 'limit', 'days': 3, 'limits': ['comments'], 'more': {'limits': ['live', 'messages'], 'days': 7}, 'closing': False, 'number': 3, 'track': 'community'}
AMARA = {'userId': 'usr_1', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': LONG}
WORDS = [
    {'kind': 'comment', 'id': 'cmt_1', 'rule': 'T1', 'guideline': 'no-threats', 'level': 3, 'held': True, 'words': 'I will find you and hurt you, just wait until Friday', 'at': '2026-12-02T07:00:00.000Z', 'overdue': True, 'person': AMARA, 'brings': BRINGS},
    {'kind': 'kin-post', 'id': 'kpo_1', 'rule': 'B1', 'guideline': 'no-harassment', 'level': 2, 'held': False, 'words': 'You are such an idiot', 'at': '2026-12-02T08:00:00.000Z', 'overdue': False, 'person': {'userId': 'usr_2', 'displayName': 'Kofi', 'username': 'kofi.b'}, 'brings': {**BRINGS, 'outcome': 'warning', 'days': 7, 'limits': [], 'more': None, 'number': 1}}]
CLOSINGS = [{'id': 'dcs_1', 'rule': 'never-allowed', 'what': 'post', 'askedAt': '2026-12-02T06:00:00.000Z', 'earlier': 4, 'person': AMARA}]
SPACE_BRINGS = {'name': 'Highlife and Afrobeats nights of Accra and Kumasi', 'why': 'left', 'number': 3, 'outcome': 'limit', 'days': 14, 'limits': ['find', 'join', 'live'], 'closing': False}
SPACES = [
    {'id': 'svi_1', 'name': 'Highlife and Afrobeats nights of Accra and Kumasi', 'about': 'Songs from home, every evening.', 'rule': 'never-allowed', 'what': 'space-post', 'why': 'runner', 'words': 'A post by a moderator', 'outcome': 'suspension', 'earlier': 4, 'at': '2026-12-02T06:00:00.000Z', 'ask': 'close', 'note': None, 'overdue': False},
    {'id': 'svi_2', 'name': 'Cooking with grandmother', 'about': None, 'rule': 'no-spam', 'what': 'space-post', 'why': 'many', 'words': None, 'outcome': 'limit', 'earlier': 1, 'at': '2026-12-02T06:00:00.000Z', 'ask': 'appeal', 'note': 'We hid all of them the same evening.', 'overdue': True}]
REPORTED = [{'id': 'rpt_1', 'queue': 'urgent', 'reason': 'threat', 'subjectKind': 'comment', 'subjectId': 'cmt_9', 'words': 'Watch your back, I know where you live', 'note': 'He writes this under every video of mine.', 'from': None, 'reportedAt': '2026-12-02T07:00:00.000Z', 'overdue': True, 'person': {**AMARA, 'earlierDecisions': 2, 'counts': {'community': 2}}}]
STATES = [('m3-safety-desk', 'Reports', 'desk'),
          ('m3-basic-phones', 'Basic phones', 'addresses'), ('m3-basic-phones-empty', 'Basic phones', 'empty'), ('m3-basic-phones-error', 'Basic phones', 'error'),
          ('m3-market', 'YuhMarket', None), ('m3-market-empty', 'YuhMarket', 'empty'), ('m3-market-error', 'YuhMarket', 'error'), ('m3-market-refused', 'YuhMarket', 'refused'),
          ('m3-market-safety', 'YuhMarket safety', None), ('m3-market-safety-empty', 'YuhMarket safety', 'empty'), ('m3-market-safety-find', 'YuhMarket safety', 'find'),
          ('m3-store', 'YuhStore', None), ('m3-store-empty', 'YuhStore', 'empty'), ('m3-store-error', 'YuhStore', 'error'), ('m3-store-try', 'YuhStore', 'try'), ('m3-store-safety', 'YuhStore safety', None), ('m3-store-safety-find', 'YuhStore safety', 'find'),
          ('m3-work', 'YuhWork', None), ('m3-work-empty', 'YuhWork', 'empty'), ('m3-work-error', 'YuhWork', 'error'), ('m3-work-safety', 'YuhWork safety', 'look'), ('m3-work-safety-find', 'YuhWork safety', 'find')]


def handler(state):
    def handle(route):
        url, method = route.request.url, route.request.method

        def send(status, body):
            route.fulfill(status=status, content_type='application/json', body=json.dumps(body))
        if '/whoami' in url:
            return send(200, {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['content', 'safety', 'connections']})
        if '/preview/' in url or '/picture?' in url or '/picture/' in url:
            return route.fulfill(status=200, content_type='image/svg+xml', body='<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="orange"/></svg>')
        if url.endswith('/try'):
            return route.fulfill(status=200, content_type='text/html; charset=utf-8', body='<!doctype html><title>PhraseQuest</title><body style="font:18px system-ui;background:#EEF0FF;padding:20px"><h1>PhraseQuest</h1><p>What does “Medaase” mean?</p>')
        if url.endswith('/internal/v1/connections'):
            return send(200, {'ok': True, 'me': 'usr_1', 'connectors': []})
        if '/internal/v1/safety' in url and state == 'desk':
            return send(200, {'ok': True, 'brings': {'no-threats': {**BRINGS, 'space': SPACE_BRINGS}}} if url.endswith('/brings') else {'ok': True, 'items': WORDS if url.endswith('/words') else CLOSINGS if url.endswith('/closings') else SPACES if url.endswith('/spaces') else REPORTED})
        if '/internal/v1/basic-phones' in url and state != 'error':
            return send(200, {**BASIC, 'lines': []} if state == 'empty' else BASIC)
        if '/internal/v1/basic-phones' not in url and '/internal/v1/market' not in url and '/internal/v1/store' not in url and '/internal/v1/work' not in url:
            return send(200, {'ok': True, 'items': [], 'reports': [], 'appeals': []})
        if method == 'POST':
            return send(409, {'ok': False, 'code': 'conflict', 'message': 'A preview is still being checked. Try again in a minute.'})
        if state == 'error':
            return send(503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi could not be reached. Nothing was changed; try again in a moment.'})
        if '/internal/v1/work' in url:
            if '/jobs/' in url:
                return send(200, {'ok': True, 'job': JOB})
            return send(200, {'ok': True, 'items': [] if state == 'empty' or '?q=' in url else SERVICES if url.endswith('/services') else SERVED, 'jobs': [] if state == 'empty' else JOBS})
        if '/internal/v1/store' in url:
            return send(200, {'ok': True, 'items': [] if state == 'empty' or '?q=' in url else APPS if url.endswith('/apps') else LISTED, 'reviews': REVIEWS})
        rows = [] if state == 'empty' or '?q=' in url else ITEMS if url.endswith('/listings') else SELLERS if url.endswith('/sellers') else PROBLEMS if url.endswith('/problems') else FOUND
        return send(200, {'ok': True, 'items': rows})
    return handle


report = []
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    combos = [(w, s, 'ltr', 1) for w in (360, 390, 768, 1280) for s in ('light', 'dark')] + [(360, 'light', 'rtl', 1), (1280, 'dark', 'rtl', 1)] + [(w, 'light', 'ltr', 2) for w in (360, 768)]
    if os.environ.get('L20_CI'):
        combos = [(360, 'light', 'ltr', 1), (360, 'light', 'ltr', 2), (390, 'dark', 'rtl', 1), (1280, 'dark', 'ltr', 1)]
    for width, scheme, d, zoom in combos:
        for name, tab, state in STATES:
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            errors = []
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'interactive-widget' not in m.text else None)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route('**/internal/v1/**', handler(state))
            page.goto(BASE)
            page.get_by_role('tab', name=tab, exact=True).click()
            page.wait_for_timeout(400)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'desk':
                if page.get_by_text('just wait until Friday').count():
                    errors.append('hurtful words show before the reviewer opens them')
                page.get_by_role('button', name='Show the words').first.click()
                page.get_by_role('button', name='It’s fine').last.click()
                page.get_by_role('radio', name='It breaks a rule').check()
                page.get_by_label('Community Guidelines rule').select_option('no-threats')
                page.get_by_test_id('brings-rpt_1').wait_for()
                page.get_by_test_id('space-brings-rpt_1').wait_for()
            if state == 'refused':
                page.get_by_role('button', name='Approve', exact=True).first.click()
                page.get_by_role('alert').first.wait_for()
            if state == 'addresses':
                page.get_by_role('button', name='Show the addresses').click()
            if state == 'try':
                page.get_by_role('button', name='Try the app').first.click()
                page.wait_for_timeout(300)
            if state == 'look':
                page.get_by_role('button', name='Open the work').first.click()
                page.get_by_role('heading', name='Messages').wait_for()
            if state == 'find':
                page.get_by_role('searchbox').fill('@nobody.here')
                page.get_by_role('button', name='Find').click()
                page.wait_for_timeout(300)
            problems = page.evaluate(CHECK.replace('#root *', 'body *'))
            tag = f'{name}-{width}-{scheme}-{d}' + (f'-x{zoom}' if zoom != 1 else '')
            whole(page, os.path.join(OUT, tag + '.png'))
            errs = [e for e in errors if 'Failed to load resource' not in e]
            if problems or errs:
                report.append({'state': tag, 'problems': problems, 'console': errs[:3]})
            ctx.close()
    browser.close()
with open(os.path.join(OUT, 'report.json'), 'w') as f:
    json.dump(report, f, indent=1)
print(json.dumps(report, indent=1))
sys.exit(1 if report else 0)
