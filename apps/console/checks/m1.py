"""Console screen checks of build session M1 (YuhSupport and Emails), like m4.py: the console's own l20.py is M5's.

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
ABOUT = {'fact': 'signOut', 'about': 'Sign out'}
HELPERS = [{'id': f'usr_{i}', 'you': i == 1, 'name': n, 'status': st, 'load': l, 'max': 3, 'langs': ['en'], 'teams': t, 'lead': i == 1} for i, (n, st, l, t) in enumerate([('Aisha', 'here', 1, ['safety']), ('John', 'here', 2, []), ('Mercy', 'here', 1, ['payments', 'account']), ('Mireille', 'away', 0, ['learning'])])]
LIVE = {'ok': True, 'me': {'name': 'John', 'langs': ['en', 'fr'], 'teams': [], 'lead': True, 'max': 3, 'status': 'here', 'resting': False},
        'offers': [{'id': 'sup_1', 'purpose': 'helper', 'team': 'payments', 'topic': 'payments', 'lang': 'fr', 'urgent': False, 'signedIn': True, 'from': 'Mercy', 'speaks': True, 'again': True, 'waited': 4, 'left': 38, 'note': 'Passed on to the payments team: Paid twice this morning, please check the second one.', 'assist': ABOUT, 'tried': [ABOUT]}],
        'chats': [{'id': 'sup_1', 'number': 'YS-4K7QW2', 'topic': 'cart', 'urgent': False, 'unread': True, 'mine': True}, {'id': 'sup_2', 'number': 'YS-7RTW4M', 'topic': 'videos', 'urgent': False, 'unread': False, 'mine': True}],
        'helpers': HELPERS, 'known': ['videos'],
        'lead': {'waiting': [{'id': 'sup_5', 'number': 'YS-2PLX9K', 'topic': 'account', 'team': 'safety', 'lang': 'en', 'purpose': 'helper', 'urgent': True, 'waited': 48, 'close': True}], 'faults': [{'topic': 'calls', 'n': 7}]}}
QUIET = {**LIVE, 'me': {**LIVE['me'], 'name': None, 'lead': False, 'status': 'away'}, 'offers': [], 'chats': [], 'helpers': [], 'known': [], 'lead': None}
CASE = {'id': 'sup_1', 'number': 'YS-4K7QW2', 'topic': 'cart', 'lang': 'fr', 'urgent': True, 'signedIn': False, 'state': 'open', 'at': '2026-12-23T07:20:00.000Z', 'taken': 'other', 'stars': None}
TOTALS = {'ok': True, 'days': 30, 'waiting': 14, 'urgent': 1, 'untaken': 9, 'oldestMinutes': 1820, 'firstAnswerMinutes': 95, 'opened': 412, 'solvedByAssist': 57,
          'byTopic': [{'id': 'payments', 'n': 6}, {'id': 'videos', 'n': 5}, {'id': 'other', 'n': 3}], 'byLang': [{'id': 'en', 'n': 8}, {'id': 'fr', 'n': 6}], 'byCountry': [{'id': 'CM', 'n': 7}, {'id': 'other', 'n': 7}]}
REPLIES = {'ok': True, 'lang': 'fr', 'replies': [{'id': 'wallet', 'fits': True, 'question': 'YuhWallet', 'words': 'Your YuhWallet shows what you have and what you bought.', 'theirs': None},
           {'id': 'signOut', 'fits': False, 'question': 'Sign out', 'words': 'Before you sign out, YuhShi tells you if anything is still waiting to be sent.', 'theirs': None}]}
OPEN = {**CASE, 'state': 'answered', 'stars': None, 'details': {'device': 'web', 'language': 'fr', 'country': 'CM'}, 'username': 'amara.ngozi.okafor', 'writing': True, 'with': False, 'helper': 'John', 'assist': {**ABOUT, 'team': 'account'}, 'tried': [ABOUT], 'events': [{'id': 'spe_1', 'kind': 'joined', 'name': 'John', 'to': None, 'team': None, 'at': '2026-12-23T07:15:00.000Z'}, {'id': 'spe_2', 'kind': 'moved', 'name': 'John', 'to': 'Mercy', 'team': 'payments', 'at': '2026-12-23T07:25:00.000Z'}], 'translates': False, 'cart': True, 'taken': 'you', 'mergedInto': None, 'solvedBy': None,
        'notes': [{'id': 'n1', 'you': False, 'words': 'The cart service was slow at 07:00. Asked the payments team to look.', 'at': '2026-12-23T07:10:00.000Z'}],
        'linked': [{'id': 'sup_9', 'number': 'YS-9RTW4M', 'state': 'closed', 'why': 'follows'}], 'joinable': [], 'messages': [
    {'id': 'a', 'staff': False, 'you': False, 'words': 'Mon panier est vide depuis ce matin et quelqu’un me menace.', 'translated': 'My cart is empty since this morning and someone is threatening me.', 'photo': None, 'at': '2026-12-23T07:00:00.000Z'},
    {'id': 'b', 'staff': True, 'you': True, 'words': 'Thank you for telling us. I am looking at it now.', 'translated': None, 'photo': None, 'at': '2026-12-23T07:20:00.000Z', 'sign': 'read'}]}
MAIL = lambda i, area, what, **m: {'id': i, 'area': area, 'send': 'must', 'what': what, 'kept': True, 'sent': 0, 'waiting': 0, 'out': 0, 'bounced': 0, 'complaint': 0, 'paused': None, 'preview': True, 'places': [], **m}
MAILS = {'ok': True, 'partner': 'test', 'emails': [
    MAIL('code', 'account', 'Sign-in link and codes the person asked for', kept=False, preview=False),
    MAIL('new-device', 'account', 'Signed in on a new device', sent=1240, waiting=3, out=2, bounced=4, complaint=1, places=[{'country': 'NG', 'sent': 610, 'bounced': 3, 'complaint': 1}, {'country': 'TZ', 'sent': 220, 'bounced': 0, 'complaint': 0}]),
    MAIL('summary', 'keep-ups', 'What waits in Notifications, for someone who has been away', send='choose', sent=88, waiting=41, paused='2026-12-23T09:00:00.000Z')]}
LOOK = {'ok': True, 'subject': 'New sign-in to your account', 'text': 'New sign-in', 'html': '<!doctype html><html lang="en"><head><style>@media (prefers-color-scheme:dark){body{background:#171923;color:#fff}}</style></head><body><h1>New sign-in to your account</h1></body></html>', 'langs': [{'code': 'en', 'name': 'English'}, {'code': 'ar', 'name': 'العربية'}]}
REG = json.load(open(os.path.join(HERE, '..', '..', '..', 'registers', 'support.v1.json')))['routing']
NAMES = {'services': {x['id']: x['id'].replace('yuh', 'Yuh', 1).capitalize() for x in REG['services']}, 'areas': {a: a for x in REG['services'] for a in [*[y['id'] for y in x['areas']], *REG['everyService']]}}
NAMES['services'].update({'yuhmarket': 'YuhMarket', 'yuhcart': 'YuhCart', 'yuhvids': 'Videos: YuhVids, YuhYarns and YuhStudio', 'yuhpass': 'YuhPass and plans', 'account': 'Account and signing in', 'yuhcalls': 'YuhHop, YuhGo and G-YuhGo'})
NAMES['areas'].update({'refund': 'A refund', 'broken': 'Something isn’t working', 'upload': 'Uploading or posting a video', 'charged': 'A charge that is wrong or that I don’t know', 'hacked': 'Someone else is in my account', 'payFailed': 'A payment that didn’t go through', 'camera': 'Camera, microphone or connection'})
ROUTES = {'ok': True, 'lead': True, 'names': NAMES, 'routes': [{'service': x['id'], 'area': a, 'team': x['team'], 'backup': REG['backup']['teams'].get(x['team']), 'fast': a in REG['fast']['areas'], 'changed': (x['id'], a) == ('yuhmarket', 'file')} for x in REG['services'] for a in [y['id'] for y in x['areas']]],
          'grows': [{'service': 'yuhcalls', 'area': 'camera', 'n': 42, 'usual': 6}], 'learns': [{'service': 'yuhmarket', 'area': 'refund', 'from': 'market', 'to': 'payments', 'n': 11}]}
for x, sv, ar in ((LIVE['offers'][0], 'yuhpass', 'charged'), (LIVE['chats'][0], 'yuhcart', 'payFailed'), (LIVE['chats'][1], 'yuhvids', 'upload'), (LIVE['lead']['waiting'][0], 'account', 'hacked'), (CASE, 'yuhcart', 'payFailed'), (OPEN, 'yuhcart', 'payFailed')):
    x.update({'service': sv, 'area': ar, 'fast': True, 'country': 'CM'})
ITEM = {'kind': 'payment', 'id': 'pay_1', 'title': 'Basket patterns from Bamenda, the complete collection', 'number': 'pay_01JFQ7', 'state': 'failed', 'at': '2026-12-23T06:58:00.000Z'}
LIVE['offers'][0]['item'] = OPEN['item'] = ITEM
LIVE['me'].update({'services': ['yuhcart', 'yuhpass'], 'places': ['CM', 'NG']})
LIVE['known'] = ['yuhvids/upload']
LIVE['lead']['faults'] = [{'topic': 'yuhcalls/camera', 'n': 7}]
OPEN['events'].append({'id': 'spe_3', 'kind': 'sorted', 'name': 'John', 'to': None, 'team': 'yuhcart/payFailed', 'at': '2026-12-23T07:26:00.000Z'})
TOTALS.update({'byService': [{'id': 'yuhcart', 'n': 6}, {'id': 'yuhvids', 'n': 5}, {'id': 'other', 'n': 3}], 'byArea': [{'id': 'yuhcart/payFailed', 'n': 6}, {'id': 'yuhvids/upload', 'n': 5}, {'id': 'other', 'n': 3}]})
problems = {}
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for width, scheme, d, zoom in [(360, 'light', 'ltr', 1), (390, 'dark', 'rtl', 1), (768, 'light', 'ltr', 1), (1280, 'dark', 'ltr', 1), (360, 'light', 'ltr', 2)]:
        for state in ('waiting', 'live', 'routes', 'case', 'case-hurt', 'case-other', 'low', 'empty', 'error', 'emails', 'emails-open', 'emails-error', 'letter-day'):
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            found = []
            page.on('pageerror', lambda e: found.append(str(e)))

            def handle(route, request, state=state):
                url = request.url
                if 'whoami' in url:
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['connections' if state.startswith('emails') else 'blog' if state == 'letter-day' else 'support']}
                elif url.endswith('/preview?lang=en'):
                    data = LOOK
                elif url.endswith('/internal/v1/emails'):
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'emails-error' else MAILS
                elif '/internal/v1/blog' in url:
                    # The Blog tab stands first for this role; only YuhLetter is looked at here.
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'}
                elif url.endswith('/internal/v1/letter'):
                    issue = lambda n, status, **m: {'id': f'let_{n}', 'status': status, 'day': '2027-10-09', 'note': '', 'returned': None, 'approvedAt': None, 'createdAt': '2027-09-08T10:00:00.000Z', 'sent': 0, 'opened': 0, 'unsubscribed': 0, 'posts': [], 'mayApprove': True, **m}
                    data = {'ok': True, 'subscribers': 128, 'waiting': [], 'issues': [issue(1, 'draft'), issue(2, 'review', posts=[{'id': 'bpo_1', 'title': 'Safer calls with people you have just met', 'topics': ['safety']}], note='See you there.')]}
                elif url.endswith('/cart'):
                    data = {'ok': True, 'items': [{'kind': 'listing', 'title': 'Basket patterns from Bamenda', 'qty': 1, 'later': False}]}
                elif url.endswith('/support/live'):
                    data = LIVE if state in ('live', 'case') else QUIET
                elif url.endswith('/support/routes'):
                    data = ROUTES if state in ('live', 'routes', 'case') else {**ROUTES, 'lead': False}
                elif url.endswith('/support/totals'):
                    data = TOTALS if state != 'empty' else {**TOTALS, 'waiting': 0, 'urgent': 0, 'untaken': 0, 'oldestMinutes': None, 'byTopic': [], 'byLang': [], 'byCountry': []}
                elif url.endswith('/replies'):
                    data = REPLIES
                elif url.endswith('/support/sup_1'):
                    if state == 'case-hurt':
                        # Kind Words: hurtful words to a helper stand covered, and the live chat can be ended (kind-words.v1.json).
                        hurt = lambda i, words: {'id': f'spm_h{i}', 'staff': False, 'you': False, 'by': None, 'words': words, 'translated': None, 'photo': None, 'at': f'2026-12-23T07:3{i}:00.000Z'}
                        data = {'ok': True, **OPEN, 'urgent': False, 'hurt': 2, 'taken': 'you', 'live': {'state': 'on', 'names': ['John']}, 'messages': [*OPEN['messages'], hurt(1, 'You are useless'), hurt(2, 'You idiot, fix it')]}
                        route.fulfill(status=200, content_type='application/json', body=json.dumps(data))
                        return
                    data = {'ok': True, **OPEN} if state != 'case-other' else {'ok': True, **OPEN, 'signedIn': True, 'urgent': False, 'taken': 'other', 'cart': False, 'joinable': [{'id': 'sup_4', 'number': 'YS-HX3P7Q', 'topic': 'payments'}]}
                elif '/support?view=low' in url:
                    data = {'ok': True, 'here': False, 'totals': {'open': 1, 'closed': 12, 'mine': 1}, 'rating': {'cases': 12, 'mean': 4.4}, 'cases': [{**CASE, 'urgent': False, 'state': 'closed', 'taken': None, 'stars': 1}]}
                elif '/support?' in url:
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else {'ok': True, 'here': False, 'totals': {'open': 1, 'closed': 12} if state != 'empty' else {}, 'rating': {'cases': 12, 'mean': 4.4} if state != 'empty' else None, 'cases': [CASE] if state != 'empty' else []}
                else:
                    data = {'ok': True, 'items': [], 'videos': [], 'connectors': [], 'waiting': []}
                route.fulfill(status=503 if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            page.get_by_role('tab', name='Emails' if state.startswith('emails') else 'YuhLetter' if state == 'letter-day' else 'YuhSupport').click()
            page.wait_for_timeout(500)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'case':
                page.get_by_role('button', name='Here', exact=True).click()
                page.get_by_role('button', name='Open YS-4K7QW2').click()
                page.get_by_role('button', name='See their YuhCart (logged)').click()
                page.get_by_label('Their YuhCart').first.wait_for()
                page.get_by_label('Start from a saved reply').select_option('wallet')
                page.get_by_role('button', name='Hand back').wait_for()
                page.get_by_role('button', name='Pass on').click()
                page.get_by_label('Note for the next helper').fill('Paid twice this morning.')
            if state == 'live':
                page.get_by_role('button', name='Accept').wait_for()
                page.get_by_role('button', name='Set the teams of Mercy').click()
            if state == 'live':
                page.get_by_role('button', name='Change', exact=True).click()
                page.get_by_text('Services you know well').first.click()
            if state == 'routes':
                page.get_by_role('button', name='Send them to Payments').wait_for()
                page.locator('section', has_text='Where tickets go').last.get_by_label('Service').select_option('yuhmarket')
                page.get_by_label('What about it').select_option('refund')
                page.get_by_label('If nobody there can').wait_for()
                page.get_by_text('Filter by service').click()
                page.locator('#support-lang').wait_for()
            if state == 'case':
                page.get_by_role('button', name='Change what it’s about').click()
            if state == 'case-hurt':
                page.get_by_role('button', name='Open YS-4K7QW2').click()
                page.get_by_role('button', name='End the live chat').wait_for()
                if page.get_by_text('You idiot').count():
                    found.append('hurtful words show before the helper opens them')
            if state == 'case-other':
                page.get_by_role('button', name='Open YS-4K7QW2').click()
                page.get_by_role('button', name='Take over').wait_for()
                page.get_by_role('button', name='Join into this case').wait_for()
            if state == 'low':
                page.get_by_role('button', name='Rated low').click()
                page.get_by_text('rated 1 of 5').wait_for()
            if state == 'emails-open':
                page.get_by_role('button', name='See it').first.click()
                page.get_by_role('button', name='Show it dark').wait_for()
            name = f'support-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
