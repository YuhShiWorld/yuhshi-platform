"""
L20 screen checks for every staff console view (sign-in gates, Partners, By country, Reports, Appeals) (CLAUDE.md rule 11): 360, 390, 768 and 1280 px,
light and dark, right to left, 200% text, keyboard only; no console errors, sideways scrolling or cut-off
text. Runs against `next start` (after `next build`) and answers the API from a fake.

    pnpm --filter @yuhshi/console build && npx next start -p 3199   (in apps/console)
    python3 checks/l20.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console'
os.makedirs(OUT, exist_ok=True)

QUEUE = [
    {'id': 'rpt_1', 'queue': 'urgent', 'reason': 'self-harm', 'subjectKind': 'person', 'subjectId': 'usr_1', 'note': 'She wrote that she would not be here tomorrow. Please look quickly.', 'reportedAt': '2026-12-01T09:00:00.000Z', 'overdue': True,
     'person': {'userId': 'usr_1', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'earlierDecisions': 0}},
    {'id': 'rpt_2', 'queue': 'standard', 'reason': 'scam', 'subjectKind': 'message', 'subjectId': 'msg_1', 'note': None, 'reportedAt': '2026-12-01T08:00:00.000Z', 'overdue': False,
     'person': {'userId': 'usr_2', 'displayName': 'Kofi', 'username': 'kofi.b', 'earlierDecisions': 2}},
]
APPEALS = [{'id': 'apl_1', 'note': 'It was a joke between friends and we have talked since.', 'appealedAt': '2026-12-01T10:00:00.000Z', 'outcome': 'limit', 'rule': 'no-threats', 'reason': 'threat', 'by': 'person'}]


ROOT = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'registers')
CONNECTORS = json.load(open(os.path.join(ROOT, 'connectors.v1.json')))['connectors']
COVERAGE = json.load(open(os.path.join(ROOT, 'coverage.v1.json')))


def env(i, live):
    if live or i % 3:
        return {'fieldsFilled': [], 'ready': False, 'countriesOn': [], 'lastTest': None, 'contract': None, 'waitingApprovals': []}
    return {'fieldsFilled': [f['id'] for f in CONNECTORS[i]['fields']], 'ready': True, 'countriesOn': ['NG', 'ZA', 'IN'],
            'lastTest': {'at': '2026-12-01T10:00:00.000Z', 'ok': True, 'message': 'The test passed: the partner answered with your account.'},
            'contract': None, 'waitingApprovals': [{'id': 'apr_1', 'countries': ['NG'], 'requestedBy': 'usr_other', 'requestedAt': '2026-12-01T10:00:00.000Z'}] if i == 0 else []}


def connections():
    out = []
    for i, c in enumerate(CONNECTORS):
        out.append({'id': c['id'], 'name': c['name'], 'roles': c['roles'], 'status': c['status'], 'countries': c['countries'], 'integration': c['integration'],
                    'apply': c['apply'], 'docs': c['docs'], 'note': c.get('note'), 'howSure': None, 'fields': c['fields'], 'automaticTest': bool(c.get('test')),
                    'requestMessage': f"Hello {c['name']} team, CruxOmni Group would like API keys for YuhShi.", 'environments': {'test': env(i, False), 'live': env(i, True)}})
    return out


def coverage(country):
    names = {c['id']: c['name'] for c in CONNECTORS}
    slots = []
    for slot, what in COVERAGE['slots'].items():
        entry = COVERAGE['countries'].get(country, {}).get(slot, {'gap': 'No partner yet'})
        if 'gap' in entry:
            slots.append({'slot': slot, 'what': what, 'gap': entry['gap'], 'partners': []})
        else:
            slots.append({'slot': slot, 'what': what, 'partners': [{'id': p, 'name': names.get(p, p), 'next': 'request-keys'} for p in entry['partners']]})
    return {'ok': True, 'country': country, 'excluded': None, 'slots': slots}


SAFETY_CASES = [
    {'id': 'cas_01', 'kind': 'safety-mail', 'source': 'mail', 'urgent': True, 'overdue': False, 'receivedAt': '2026-12-02T05:10:00Z', 'dueAt': '2026-12-02T09:10:00Z', 'memberFound': False, 'where': None, 'contact': 'worried.parent.of.a.very.long.name@example-mail-provider.com', 'details': {'subject': 'Someone is threatening my daughter on YuhShi', 'text': 'They keep sending messages from new accounts.\nPlease help.', 'attachments': 2}, 'outcomes': ['handled', 'made-a-report', 'no-action'], 'repeatInfringer': False},
    {'id': 'cas_02', 'kind': 'name-review', 'source': 'system', 'urgent': False, 'overdue': True, 'receivedAt': '2026-11-29T05:10:00Z', 'dueAt': '2026-12-01T05:10:00Z', 'memberFound': True, 'where': 'yuhsh1_official_support_desk', 'contact': None, 'details': {'name': 'yuhsh1_official_support_desk'}, 'outcomes': ['allowed', 'refused'], 'repeatInfringer': False},
]
LEGAL_CASES = [
    {'id': 'cas_03', 'kind': 'copyright-notice', 'source': 'form', 'urgent': False, 'overdue': False, 'receivedAt': '2026-12-02T05:10:00Z', 'dueAt': '2026-12-04T05:10:00Z', 'memberFound': True, 'where': '@kofi.boateng.photography pho_01J00000000000000000000000', 'contact': 'rights@studio.example', 'details': {'work': 'Photograph "Lagos Dawn" (2025), published on our studio site', 'name': 'Ada Obi', 'goodFaith': True, 'accurate': True, 'signature': 'Ada Obi'}, 'outcomes': ['removed', 'incomplete', 'no-breach'], 'repeatInfringer': True},
    {'id': 'cas_04', 'kind': 'law-enforcement', 'source': 'mail', 'urgent': True, 'overdue': False, 'receivedAt': '2026-12-02T05:10:00Z', 'dueAt': '2026-12-02T09:10:00Z', 'memberFound': False, 'where': None, 'contact': 'officer@police.example', 'details': {'subject': 'Emergency disclosure request', 'text': 'Risk to life. Please call.', 'attachments': 1}, 'outcomes': ['disclosed-with-valid-process', 'emergency-disclosure', 'asked-for-valid-process', 'refused'], 'repeatInfringer': False},
]


VIDEOS = [
    {'id': 'vid_1', 'format': 'glints', 'seconds': 41, 'aspect': 0.563, 'title': 'Sunday jollof at my grandmother’s house in Ibadan, from the pot to the table', 'description': 'Smoky party jollof cooked over firewood. The bottom of the pot is the best part.', 'country': 'NG', 'visibility': 'everyone', 'why': 'held', 'rule': 'adults-only', 'submittedAt': '2026-12-02T08:00:00.000Z'},
    {'id': 'vid_2', 'format': 'yarns', 'seconds': 170, 'aspect': 1.778, 'title': None, 'description': None, 'country': 'BR', 'visibility': 'everyone', 'why': 'first-public', 'rule': None, 'submittedAt': '2026-12-02T09:00:00.000Z'},
    {'id': 'vid_3', 'format': 'glints', 'seconds': 12, 'aspect': 0.563, 'title': 'Frevo', 'description': None, 'country': 'BR', 'visibility': 'connected', 'why': 'look-again', 'rule': 'no-sexual-content', 'submittedAt': '2026-12-01T09:00:00.000Z'},
    # A text YuhYarn: its words on a card, no video (the longest words, a long handle and line breaks).
    {'id': 'vid_4', 'format': 'yarns', 'seconds': 30, 'aspect': 0.5625, 'title': None, 'description': None, 'country': 'GH', 'visibility': 'everyone', 'why': 'first-public', 'rule': None, 'submittedAt': '2026-12-02T10:00:00.000Z', 'card': {'card': 'pulse', 'words': 'Good morning, Accra!\nThanks @amara.ngozi.ada.okafor.eze for the internationalisation tips. ' * 3}},
]


def handler(state):
    def handle(route):
        url = route.request.url
        def send(status, body):
            route.fulfill(status=status, content_type='application/json', body=json.dumps(body))
        if '/internal/v1/whoami' in url:
            if state == 'signed-out':
                return send(200, {'ok': True, 'signedIn': False, 'staff': False, 'passkey': False})
            if state == 'not-staff':
                return send(200, {'ok': True, 'signedIn': True, 'staff': False, 'passkey': False, 'roles': []})
            if state == 'needs-passkey':
                return send(200, {'ok': True, 'signedIn': True, 'staff': True, 'passkey': False, 'roles': ['connections']})
            return send(200, {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['safety', 'connections', 'legal', 'content', 'blog', 'feedback', 'translation']})
        if url.endswith('/internal/v1/blog/topics'):
            return send(200, {'ok': True, 'topics': [{'id': 'product-news', 'name': 'Product news', 'about': ''}, {'id': 'safety', 'name': 'Safety', 'about': ''}]})
        if url.endswith('/internal/v1/blog/letter-next'):
            return send(200, {'ok': True, 'posts': [] if state == 'blog-empty' else [{'slug': 'how-yuhshi-keeps-calls-safe', 'title': 'How YuhShi keeps calls safe', 'queuedAt': '2026-12-16T08:00:00.000Z'}]})
        if url.endswith('/internal/v1/blog/posts') and route.request.method == 'GET':
            return send(200, {'ok': True, 'me': 'usr_me', 'posts': [] if state == 'blog-empty' else [
                {'id': 'bpo_1', 'title': 'Videos now fill the whole screen, edge to edge, on every phone', 'status': 'review', 'author': 'Ama from YuhShi', 'authorId': 'usr_ama', 'submittedBy': 'usr_ama', 'updatedAt': '2026-12-17T08:00:00.000Z', 'publishAt': None, 'live': False},
                {'id': 'bpo_2', 'title': 'How YuhShi keeps calls safe', 'status': 'published', 'author': 'Kofi', 'authorId': 'usr_me', 'submittedBy': 'usr_me', 'updatedAt': '2026-12-16T08:00:00.000Z', 'publishAt': '2026-12-16T08:00:00.000Z', 'live': True},
            ]})
        if '/internal/v1/blog/posts/' in url and route.request.method == 'GET':
            return send(200, {'ok': True, 'steps': [], 'versions': 3, 'post': {'id': 'bpo_1', 'slug': 'videos-now-fill-the-whole-screen', 'status': 'review', 'title': 'Videos now fill the whole screen, edge to edge, on every phone', 'summary': 'Every video on YuhShi now fills the screen, and a swipe moves on from anywhere on it.', 'words': '## What changes\n\nVideos now fill the screen.\n\n- A swipe works from anywhere', 'inShort': [], 'cover': {'id': 'pic_01ABC', 'alt': 'A phone playing a video edge to edge'}, 'topics': ['product-news'], 'author': {'id': 'usr_ama', 'name': 'Ama from YuhShi'}, 'submittedBy': 'usr_ama', 'publishAt': None, 'embargoUntil': None, 'correction': None, 'live': False, 'letter': True, 'checks': []}})
        if url.endswith('/internal/v1/rights/waiting'):
            return send(200, {'ok': True, 'songs': [] if state == 'rights-empty' else [
                {'id': 'sng_1', 'kind': 'registered', 'status': 'waiting', 'title': 'Sunlight over Bamenda', 'artist': 'Ama K', 'holder': 'Ama K', 'contact': 'ama.k.music@example.com', 'seconds': 214, 'createdAt': '2026-12-17T08:00:00.000Z', 'note': None},
                {'id': 'sng_2', 'kind': 'registered', 'status': 'waiting', 'title': 'Harmattan', 'artist': 'The Kumasi Strings', 'holder': 'Gold Coast Records Ltd', 'contact': 'rights@goldcoastrecords.example', 'seconds': 187, 'createdAt': '2026-12-18T08:00:00.000Z', 'note': None},
            ]})
        if '/internal/v1/feedback/ratings' in url:
            return send(200, {'ok': True, 'ratings': [] if state == 'feedback-empty' else [
                {'service': 'discover', 'n': 214, 'average': 4.2, 'splits': {'country': {'NG': {'n': 88, 'average': 4.4}, 'GH': {'n': 41, 'average': 3.9}}, 'language': {'en': {'n': 150, 'average': 4.1}}, 'device': {}, 'plan': {}}},
                {'service': 'yuhkin', 'n': None, 'average': None, 'splits': {}},
            ], 'leaving': [] if state == 'feedback-empty' else [
                {'month': '2026-12', 'reasons': [{'reason': 'time', 'people': 31}, {'reason': 'content', 'people': 12}, {'reason': 'problems', 'people': 7}], 'hidden': True},
                {'month': '2026-11', 'reasons': [], 'hidden': True}]})
        if '/internal/v1/feedback' in url and route.request.method == 'GET':
            return send(200, {'ok': True, 'items': [] if state == 'feedback-empty' else [
                {'id': 'fbk_1', 'service': 'discover', 'screen': 'tab.discover', 'kind': 'idea', 'words': 'Let me pin a favourite YuhGlint to the top of my profile so people see it first, like a featured video.', 'lang': 'en', 'context': {'device': 'android', 'language': 'en', 'country': 'NG'}, 'route': None, 'status': 'received', 'reason': None, 'group': 'fbk_1', 'asked': 37, 'sentAt': '2026-12-10T08:00:00.000Z', 'overdue': True, 'from': 'member'},
                {'id': 'fbk_2', 'service': 'yuhkin', 'screen': None, 'kind': 'wording', 'words': '"Kin" reads oddly in Twi; "Abusua" would feel warmer.', 'lang': 'tw', 'context': {}, 'route': 'translation-board', 'status': 'received', 'reason': None, 'group': None, 'asked': 1, 'sentAt': '2026-12-11T08:00:00.000Z', 'overdue': False, 'from': None},
            ]})
        if '/internal/v1/claims' in url:
            facts = ['YuhShi (yuhshi.com) is an online service of CruxOmni Group. Everything sold on it is digital or happens online.', 'The buyer has had this YuhShi account since 3 June 2026, and confirmed its email address and phone number.', 'Order ord_01JD3Z8K7Q2M4N5P6R7S8TORD1: a digital item from another member, "Kente and kitenge cloth patterns, 48 seamless designs", 20.00 USD, paid on 12 December 2026. The full price was shown before paying.', 'It was handed over to the buyer in their account on 12 December 2026.', 'The buyer confirmed on 13 December 2026 that they had received it.']
            cl = lambda **x: {'id': 'bcl_01JD3Z8K7Q2M4N5P6R7S8TBCL1', 'partner': 'stripe', 'partnerRef': 'stripe:du_1MtJUT2eZvKYlo2CNaw2HvEv', 'buyer': 'amara.ngozi.ada.okafor.eze', 'amountMinor': 32483750000, 'currency': 'IDR', 'state': 'answer', 'reason': 'not-received', 'asking': False, 'part': False, 'answerBy': '2027-01-05T00:00:00.000Z', 'openedAt': '2026-12-23T09:00:00.000Z', 'things': [{'title': 'Kente and kitenge cloth patterns, 48 seamless designs', 'seller': 'okafor.and.daughters.textiles'}], 'facts': facts, 'canAccept': True, **x}
            if state == 'claims-empty':
                return send(200, {'ok': True, 'items': [], 'ended': [], 'off': [], 'steps': []})
            return send(200, {'ok': True, 'items': [cl(), cl(id='bcl_01JD3Z8K7Q2M4N5P6R7S8TBCL2', partner='dlocal', partnerRef='dlocal:CHAR42342', buyer='kofi.b', amountMinor=1520000, currency='NGN', reason='fraud', asking=True, answerBy=None, things=[{'title': 'YuhPass Plus', 'seller': None}], facts=facts[:2], canAccept=False), cl(id='bcl_01JD3Z8K7Q2M4N5P6R7S8TBCL3', partner='razorpay', partnerRef='razorpay:disp_AHfqOvkldwsbqt', buyer=None, amountMinor=None, currency=None, state='look', reason='other', answerBy=None, things=[], facts=[]), cl(id='bcl_01JD3Z8K7Q2M4N5P6R7S8TBCL4', state='waiting', buyer='lena.k', amountMinor=4100, currency='EUR', things=[{'title': 'Drum night, live from Kigali', 'seller': 'kofi.b'}], facts=[])],
                'ended': [{'id': 'bcl_9', 'how': 'won', 'buyer': 'lena.k', 'amountMinor': 999, 'currency': 'USD', 'at': '2026-12-20T09:00:00.000Z'}, {'id': 'bcl_8', 'how': 'lost', 'buyer': 'kofi.b', 'amountMinor': 1999, 'currency': 'USD', 'at': '2026-12-18T09:00:00.000Z'}],
                'off': [{'id': 'usr_1', 'username': 'kofi.b'}], 'steps': [{'id': 'bcl_01JD3Z8K7Q2M4N5P6R7S8TBCL9', 'did': 'answer', 'by': 'Amara Ngozi Adaeze Okafor-Eze', 'note': 'Handed over the same day, and the buyer said so.', 'at': '2026-12-19T09:00:00.000Z'}]})
        if '/internal/v1/payments' in url:
            pay = lambda **x: {'id': 'ord_01JD3Z8K7Q2M4N5P6R7S8TORD1', 'title': 'Kente and kitenge cloth patterns, 48 seamless designs', 'things': 1, 'buyer': 'amara.ngozi.ada.okafor.eze', 'amountMinor': 32483750000, 'currency': 'IDR', 'partnerRef': 'stripe:cs_test_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0u1V2w3X4y5Z6', 'at': '2026-12-23T09:00:00.000Z', 'why': 'given', 'canGiveBack': True, **x}
            return send(200, {'ok': True, 'items': [] if state == 'payments-empty' else [pay(), pay(id='ord_01JD3Z8K7Q2M4N5P6R7S8TORD2', title='YuhPass Fam', buyer='kofi.b', amountMinor=7600000, currency='NGN', partnerRef='flutterwave:ord_01JD3Z8K7Q2M4N5P6R7S8TORD2', why='back', canGiveBack=False), pay(id='pay_01JD3Z8K7Q2M4N5P6R7S8TPAY1', title=None, things=3, buyer='lena.k', amountMinor=4100, currency='EUR', why='several', canGiveBack=False)],
                'steps': [] if state == 'payments-empty' else [{'id': 'ord_01JD3Z8K7Q2M4N5P6R7S8TORD9', 'did': 'settled', 'by': 'Amara Ngozi Adaeze Okafor-Eze', 'note': 'Seen in the partner’s dashboard as done on 22 December.', 'at': '2026-12-23T09:00:00.000Z'}]})
        if '/internal/v1/payouts' in url:
            goes = lambda **x: {'id': 'pyo_01JD3Z8K7Q2M4N5P6R7S8TPYO1', 'person': 'amara.ngozi.ada.okafor.eze', 'realName': 'Amara Ngozi Adaeze Okafor-Eze', 'nameChecked': False, 'country': 'RW', 'partner': 'flutterwave', 'usdMinor': 24850, 'pointsMinor': 2500, 'sendMinor': 347900, 'sendCurrency': 'RWF', 'place': 'Bank of Kigali', 'last4': '4567', 'at': '2026-12-23T09:00:00.000Z', 'detailsAt': '2026-12-20T09:00:00.000Z', 'why': 'first', 'partnerRef': None, 'sales': 14, 'buyers': 11, 'firstSale': '2026-11-02T09:00:00.000Z', 'canAct': True, **x}
            return send(200, {'ok': True, 'items': [] if state == 'payouts-empty' else [goes(), goes(id='pyo_01JD3Z8K7Q2M4N5P6R7S8TPYO2', person='kofi.b', realName='Kofi Boateng', nameChecked=True, country='GH', why='funds', sendMinor=1250000, sendCurrency='GHS', place='MTN MoMo', last4='8821', pointsMinor=0), goes(id='pyo_01JD3Z8K7Q2M4N5P6R7S8TPYO3', person='lena.k', realName='Lena Kowalska', country='PL', partner='stripe', why='slow', sendMinor=41000, sendCurrency='USD', place=None, last4=None, canAct=False, pointsMinor=0, sales=1, buyers=1)],
                'steps': [] if state == 'payouts-empty' else [{'id': 'pyo_01JD3Z8K7Q2M4N5P6R7S8TPYO9', 'did': 'stop', 'by': 'Amara Ngozi Adaeze Okafor-Eze', 'note': 'All sales to one buyer within an hour, from a new account.', 'at': '2026-12-23T09:00:00.000Z'}]})
        if '/internal/v1/ads' in url and url.split('?')[0].endswith('/picture'):
            return route.fulfill(status=200, content_type='image/jpeg', body=open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'app', 'checks', 'fixtures', 'ad-wide.jpg'), 'rb').read())
        if '/internal/v1/ads/stops' in url:
            stops = [{'id': 'ast_1', 'word': 'miracle cloth', 'thing': None, 'at': '2026-12-26T10:00:00.000Z', 'by': 'amara.ngozi.ada.okafor.eze', 'mayEnd': True}, {'id': 'ast_2', 'word': 'free gold', 'thing': None, 'at': '2026-12-25T10:00:00.000Z', 'by': 'kofi.b', 'mayEnd': False}]
            return send(200, {'ok': True, 'count': 1284, 'touches': []} if route.request.method == 'POST' else {'ok': True, 'stops': stops})
        if url.endswith('/internal/v1/ads/areas'):
            return send(200, {'ok': True, 'days': 7, 'areas': [{'place': p, 'could': c, 'shown': n} for p, c, n in (('home', 210482, 18204), ('events', 48210, 9120), ('hop', 0, 0), ('yarns', 1, 1), ('instream', 96020, 31044))]})
        if '/internal/v1/ads' in url:
            ad = lambda **x: {'id': 'adv_01JD3Z8K7Q2M4N5P6R7S8TADV1', 'business': 'Okafor and Daughters Textile Studio', 'maker': 'amara.ngozi.ada.okafor.eze', 'name': 'Workshop, country window', 'format': 'window', 'headline': 'Weave your own adire scarf', 'words': 'A two-hour online workshop with our weavers in Lagos. Cloth and dye are sent to you before it starts.', 'lang': 'en', 'subject': 'clothes', 'searchWords': [],
                                'link': 'https://okafordaughters.example/workshops/online/weave-your-own-adire-scarf-from-anywhere', 'thing': None, 'countries': ['GH', 'NG', 'DE'], 'topics': [], 'checks': [{'id': 'landing', 'state': 'team', 'why': 'newPage'}, {'id': 'audience', 'state': 'team', 'why': 'first'}], 'state': 'team', 'sentAt': '2026-12-23T09:00:00.000Z', 'picture': 'pho_1', 'pictureHeld': True, 'reports': [], 'canAct': True, **x}
            return send(200, {'ok': True, 'running': 1 if state == 'ads-empty' else 214, 'reasons': ['misleading', 'scam', 'landing', 'picture', 'subject', 'country', 'words', 'brand'], 'items': [] if state == 'ads-empty' else [
                ad(together=4), ad(id='adv_01JD3Z8K7Q2M4N5P6R7S8TADV2', business='Kofi Sounds', maker='kofi.b', format='search', headline='Beats for your next song', words='Amapiano and highlife packs, ready to use.', searchWords=['beats', 'amapiano'], link=None, thing={'kind': 'listing', 'title': 'Amapiano beat pack'}, countries=[], checks=[], state='running', picture=None, pictureHeld=False, reports=[{'reason': 'scam', 'note': 'It asks people to pay on another app.'}, {'reason': 'spam', 'note': None}]),
                # Everything a person reads in one ad: other words, a poll, ready answers, more photos, AI and rights.
                ad(id='adv_01JD3Z8K7Q2M4N5P6R7S8TADV5', name='Workshop sign-ups, photo', format='photo', headline='Learn adire from our weavers in Lagos', words='Three online workshops, cloth and dye sent to you before each one starts.', button='signUp', ai=True, rights=[{'what': 'photo', 'who': 'Chukwuemeka Oluwaseun Adebayo', 'until': '2027-03-31'}], photos=[{'n': 1, 'held': False}, {'n': 2, 'held': True}],
                   more=['Which workshop would you join first? · Indigo dye · Weaving for two, with tea · Adire scarves', 'Cloth and dye sent to you', 'fr: Apprenez l’adire avec nos tisserandes. Trois ateliers en ligne.', 'Do you send the cloth to Ghana? Yes, to Accra and Kumasi within a week.']),
                ad(id='adv_01JD3Z8K7Q2M4N5P6R7S8TADV3', business='Boateng Film Company', maker='lena.k', format='event', headline='', words='', link=None, thing={'kind': 'event', 'title': 'Drum night, live from Kigali'}, picture=None, pictureHeld=False, canAct=False),
                # A form ad with its cards' pictures, what the form asks and its privacy page (YuhAds like Facebook's, owner 2026-12-25).
                ad(id='adv_01JD3Z8K7Q2M4N5P6R7S8TADV4', name='Workshop sign-ups, form', format='lead', headline='Learn adire from our weavers in Lagos', words='Three online workshops, cloth and dye sent to you before each one starts.', link=None, button='signUp', fields=['name', 'email', 'country'], questions=['Which workshop would you like first?'], privacyUrl='https://okafordaughters.example/privacy', pictureHeld=False,
                   cards=[{'id': 'acd_1', 'headline': 'Indigo dye workshop', 'link': 'https://okafordaughters.example/indigo', 'thing': None, 'picture': 'pho_c1', 'pictureHeld': True}, {'id': 'acd_2', 'headline': 'Adire scarf, made by you', 'link': None, 'thing': {'kind': 'listing', 'title': 'Adire pattern pack, 40 seamless tiles'}, 'picture': None, 'pictureHeld': False}])],
                'steps': [] if state == 'ads-empty' else [{'id': 'adv_01JD3Z8K7Q2M4N5P6R7S8TADV9', 'did': 'decline', 'reason': 'misleading', 'note': 'Say that the price is for one month.', 'by': 'Kofi Boateng', 'at': '2026-12-23T09:00:00.000Z'}]})
        if '/internal/v1/surveys' in url:
            none = state == 'surveys-empty'
            ask = [{'ask': 'What do you cook with most?', 'kind': 'one', 'options': ['Gas', 'Wood or charcoal', 'Electric'], 'skip': False}, {'ask': 'How easy is it to find a pot that lasts?', 'kind': 'scale', 'options': [], 'skip': False}, {'ask': 'What would you change about the pot you use every day?', 'kind': 'words', 'options': [], 'skip': True}]
            one = lambda **x: {'id': 'svy_1', 'kind': 'survey', 'address': None, 'pictures': [], 'at': '2026-12-24T08:00:00.000Z', 'state': 'team', 'business': 'Okafor and Daughters Textile Studio', 'businessKind': 'nonprofit', 'businessCountry': 'NG', 'lowFee': False, 'registered': 'Corporate Affairs Commission, IT 123456', 'maker': 'amara.ngozi.ada.okafor.eze', 'title': 'How you cook at home', 'purpose': 'We make pots, and want to know what people cook with before we design the next one.', 'lang': 'en', 'countries': ['GH', 'NG'], 'questions': ask, 'minutes': 5, 'payCents': 100, 'hourCents': 1200, 'people': 100, 'sentAt': '2026-12-24T08:00:00.000Z', 'flags': [], 'reports': [], 'canAct': True, **x}
            said = lambda **x: {'id': 'svt_1', 'title': 'How you cook at home', 'business': 'Adom Foods', 'state': 'look', 'signs': ['fast', 'same'], 'seconds': 14, 'minutes': 5, 'payCents': 100, 'reason': None, 'appeal': None, 'answers': [{'ask': q['ask'], 'said': a} for q, a in zip(ask, ['Gas', '3 of 5', None])], 'canAct': True, **x}
            return send(200, {'ok': True, 'reasons': ['identity', 'sensitive', 'misleading', 'length', 'unclear', 'words'], 'refuse': ['notRead', 'nonsense', 'unkind'], 'items': [] if none else [one(), one(id='svy_2', at='2026-12-24T09:00:00.000Z', business='Kofi Sounds', businessKind='company', flags=['identity'], title='Tell us about you'), one(id='svy_3', at='2026-12-24T09:30:00.000Z', state='open', canAct=False, businessKind='company', reports=[{'reason': 'scam', 'note': 'It asked for my bank.'}])],
                'answers': [] if none else [said(), said(id='svt_2', state='appealed', signs=['reported'], reason='nonsense', appeal='I wrote in my own way of speaking. Every word answers the question.')],
                'steps': [] if none else [{'id': 'svy_01JD3Z8K7Q2M4N5P6R7S8TSVY9', 'did': 'decline', 'reason': 'unclear', 'note': 'Say what you will do with the answers.', 'by': 'Kofi Boateng', 'at': '2026-12-23T09:00:00.000Z'}]})
        if '/internal/v1/campaigns' in url:
            brief = lambda **x: {'id': 'cmp_01JD3Z8K7Q2M4N5P6R7S8TCMP1', 'business': 'Okafor and Daughters Textile Studio', 'maker': 'amara.ngozi.ada.okafor.eze', 'state': 'team', 'title': 'Wear one piece of adire for a day', 'brief': 'Wear something of ours for one ordinary day, and show us where it goes: the bus, the market, the office.\n\nSay in your own words what the pattern makes you think of.', 'lang': 'en', 'category': 'culture', 'postKind': 'glints', 'postCount': 2, 'postDays': 14, 'changes': 1, 'countries': ['GH', 'NG', 'DE'], 'languages': ['en', 'yo'], 'payCents': 12000, 'places': 5, 'applyBy': '2027-01-09', 'sentAt': '2026-12-23T09:00:00.000Z', 'flags': [], 'reports': [], 'canAct': True, **x}
            return send(200, {'ok': True, 'reasons': ['misleading', 'notAllowed', 'likes', 'unclear', 'words', 'pay'], 'items': [] if state == 'campaigns-empty' else [brief(), brief(id='cmp_2', business='Kofi Sounds', maker='kofi.b', title='Review our beat pack', brief='A bonus of $5 for every 1,000 views, and a 5 star review, please.', flags=['likes'], countries=[], languages=[], postKind='yarns', postCount=1), brief(id='cmp_3', business='Boateng Film Company', maker='lena.k', state='open', title='A morning walk in your city', reports=[{'reason': 'scam', 'note': 'They asked to pay on another app.'}], canAct=False)],
                'steps': [] if state == 'campaigns-empty' else [{'id': 'cmp_01JD3Z8K7Q2M4N5P6R7S8TCMP9', 'did': 'decline', 'reason': 'unclear', 'note': 'Say what people should see in the first seconds.', 'by': 'Kofi Boateng', 'at': '2026-12-23T09:00:00.000Z'}]})
        if '/internal/v1/switches' in url:
            return send(200, switches(state))
        if url.endswith('/internal/v1/connections'):
            return send(200, {'ok': True, 'me': 'usr_me', 'connectors': connections()})
        if '/internal/v1/coverage/' in url:
            return send(200, coverage(url.rsplit('/', 1)[-1].upper()))
        if '/internal/v1/safety/queue' in url:
            if state == 'error':
                return send(500, {'ok': False, 'code': 'internal', 'message': 'Something went wrong on our side. Nothing was changed; try again.'})
            return send(200, {'ok': True, 'items': [] if state == 'empty' else QUEUE})
        if '/internal/v1/safety/appeals' in url and route.request.method == 'GET':
            return send(200, {'ok': True, 'items': APPEALS})
        if '/internal/v1/cases' in url and route.request.method == 'GET':
            return send(200, {'ok': True, 'items': [] if state == 'cases-empty' else (LEGAL_CASES if 'role=legal' in url else SAFETY_CASES)})
        if url.endswith('/internal/v1/gifts/held') and route.request.method == 'GET':
            # Held YuhGifts (owner 2026-12-16): a gift circle and a room gift with a long name.
            return send(200, {'ok': True, 'items': [] if state == 'gifts-empty' else [
                {'sendId': 'gsd_01JD3Z8K7Q2M4N5P6R7S8TGFT1', 'gift': 'wingmedal', 'from': 'kofi.b', 'to': ['ama.mensah'], 'place': 'post', 'placeId': 'vid_1', 'points': 350, 'at': '2026-12-16T09:00:00.000Z', 'signals': ['circle']},
                {'sendId': 'gsd_01JD3Z8K7Q2M4N5P6R7S8TGFT2', 'gift': 'worldlet', 'from': 'amara.ngozi.ada.okafor.eze', 'to': ['ama.mensah', 'priya.raman.from.chennai.india'], 'place': 'group-call', 'placeId': 'rom_1', 'points': 49990, 'at': '2026-12-16T09:30:00.000Z', 'signals': ['circle', 'spike']},
            ]})
        if url.endswith('/internal/v1/kin/proposals') and route.request.method == 'GET':
            return send(200, {'ok': True, 'items': [] if state == 'kin-empty' else [
                {'id': 'kin_01JD3Z8K7Q2M4N5P6R7S8TKIN1', 'interest': 'music', 'name': 'Afrobeats', 'about': 'From Lagos to the world: new releases, classics and dance.', 'by': 'ama.mensah', 'at': '2026-12-16T09:00:00.000Z'},
                {'id': 'kin_01JD3Z8K7Q2M4N5P6R7S8TKIN2', 'interest': 'hobbies', 'name': 'Chess openings for curious beginners', 'about': None, 'by': 'amara.ngozi.ada.okafor.eze', 'at': '2026-12-16T09:30:00.000Z'},
            ]})
        if url.endswith('/internal/v1/translation/ratings'):
            # RATING: ratings by language pair (groups under 5 hidden by the server) and the urgent queue.
            empty = state == 'translation-empty'
            return send(200, {'ok': True, 'pairs': [] if empty else [
                {'from': 'yo', 'to': 'en', 'kind': 'comments', 'n': 12, 'average': 2.4, 'offensive': 2},
                {'from': 'ar', 'to': 'fr', 'kind': 'comments', 'n': 1840, 'average': 4.6, 'offensive': 0},
            ], 'urgent': [] if empty else [{'kind': 'comments', 'id': 'cmt_01JD3Z8K7Q2M4N5P6R7S8TURG1', 'to': 'en', 'since': '2026-12-17T08:00:00.000Z'}]})
        if url.endswith('/internal/v1/translation/fixed'):
            return send(200, {'ok': True})
        if '/internal/v1/chat/reported/' in url:
            m = lambda i, who, words, **o: {'id': f'msg_{i}', 'senderId': who, 'at': f'2026-12-01T07:5{i}:00.000Z', 'words': words, 'removed': False, 'attachment': None, 'reported': False, **o}
            return send(200, {'ok': True, 'messages': [m(1, 'usr_9', 'Hello, is the room still free?'), m(2, 'usr_2', 'Yes. Send the deposit first to this account and I will hold it for you until Friday.', reported=True), m(3, 'usr_9', '', attachment='photo'), m(4, 'usr_2', '', removed=True)], 'earlier': [{'words': 'Yes, it is free.', 'at': '2026-12-01T07:51:00.000Z'}]})
        if url.endswith('/internal/v1/letter') and route.request.method == 'GET':
            posts = [{'id': 'bpo_1', 'title': 'Reply to YuhYarns in private', 'topics': ['product-news']}, {'id': 'bpo_2', 'title': 'Keeping calls safe for everyone', 'topics': ['safety']}]
            issue = lambda i, status, **o: {'id': f'lis_{i}', 'status': status, 'note': 'Hello. Here is what is new this week.', 'returned': None, 'approvedAt': None, 'createdAt': '2026-12-21T08:00:00.000Z', 'sent': 0, 'opened': 0, 'unsubscribed': 0, 'posts': posts, 'mayApprove': False, **o}
            return send(200, {'ok': True, 'subscribers': 128, 'waiting': [] if state == 'letter-empty' else posts, 'issues': [] if state == 'letter-empty' else [issue(1, 'draft'), issue(2, 'review', mayApprove=True), issue(3, 'approved', approvedAt='2026-12-22T08:00:00.000Z', sent=96)]})
        if url.endswith('/internal/v1/spotlight') and route.request.method == 'GET':
            # YuhSpotlight (MVP2): what staff chose, with each creator's answer.
            return send(200, {'ok': True, 'items': [] if state == 'spotlight-empty' else [
                {'videoId': 'vid_01JD3Z8K7Q2M4N5P6R7S8TSPT1', 'title': 'Akwaaba: how we welcome guests in Kumasi', 'creator': 'ama.mensah', 'reason': 'A warm, clear look at a welcome custom, explained by someone who lives it.', 'askedAt': '2026-12-15T10:00:00.000Z', 'state': 'yes'},
                {'videoId': 'vid_01JD3Z8K7Q2M4N5P6R7S8TSPT2', 'title': None, 'creator': 'amara.ngozi.ada.okafor.eze', 'reason': 'Teaches three greetings in Yorùbá with the tones shown slowly.', 'askedAt': '2026-12-16T08:00:00.000Z', 'state': 'asked'},
                {'videoId': 'vid_01JD3Z8K7Q2M4N5P6R7S8TSPT3', 'title': 'Market day', 'creator': 'kofi.b', 'reason': 'Everyday life on a busy street.', 'askedAt': '2026-12-14T08:00:00.000Z', 'state': 'out'},
            ]})
        if url.endswith('/internal/v1/spotlight'):
            return send(200, {'ok': True, 'asked': True})
        if url.endswith('/internal/v1/videos/review'):
            return send(200, {'ok': True, 'items': [] if state == 'videos-empty' else VIDEOS})
        if '/internal/v1/videos/' in url and url.endswith('/file'):
            return route.fulfill(status=200, content_type='video/mp4', body=open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'review-video.mp4'), 'rb').read())
        if '/decide' in url:
            return send(200, {'ok': True})
        return send(404, {'ok': False, 'code': 'notFound', 'message': 'There is nothing here.'})
    return handle


def switches(state):
    """Every switch of registers/switches.v1.json as the server sends it, set the way each state needs."""
    reg = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'registers', 'switches.v1.json'), encoding='utf-8'))
    test = state == 'switches'
    off = lambda *places: [{'place': p, 'on': False} for p in places]
    sets = {} if test else {'yuhcart': off('*') if state == 'switches-off' else off('BR', 'GH', 'NG') if state == 'switches-asked' else [], 'yuhmarket': off('NG', 'CD', 'CF'), 'hop-gender': [{'place': 'GH', 'on': True}], 'partner:flutterwave': off('NG')}
    asks = {'yuhcart': [{'place': 'NG', 'at': '2026-12-23T09:00:00.000Z', 'mine': False}, {'place': 'GH', 'at': '2026-12-23T10:00:00.000Z', 'mine': True}]} if state == 'switches-asked' else {}
    note = 'The payment partner has a fault with payments for several things.'
    who = 'Amara Ngozi Adaeze Okafor-Eze'
    steps = {} if test else {'yuhcart': [{'place': '*', 'step': 'off', 'by': who, 'note': note, 'at': '2026-12-23T09:00:00.000Z'}] + ([{'place': 'NG', 'step': 'asked', 'by': who, 'note': 'The partner says the fault is mended.', 'at': '2026-12-23T09:00:00.000Z'}] if asks else [])}
    missing = ['the on-phone nudity check, checked on real phones', 'people reviewing reports day and night']
    of = lambda f, **x: {'set': sets.get(f, []), 'asks': asks.get(f, []), 'steps': steps.get(f, []), **x}
    rows = [{**{k: f[k] for k in ('id', 'name', 'what', 'places')}, 'on': f['on'] or test, 'partner': False, 'needs': f.get('needs'), 'missing': missing if f.get('needs') == 'launchBar' and not test else [], **of(f['id'])} for f in reg['features']]
    for pid, name, what, places in (('flutterwave', 'Flutterwave', 'payments,payouts,local-payment-methods', True), ('klipy', 'KLIPY', 'gifs', False), ('stripe', 'Stripe', 'payments,payouts,seller-check,local-payment-methods', True)):
        rows.append({'id': f'partner:{pid}', 'name': name, 'what': what, 'places': places, 'on': True, 'partner': True, 'missing': [], **of(f'partner:{pid}')})
    return {'ok': True, 'oneIsEnough': test, 'coming': reg['coming']['names'], 'features': rows}


STATES = [('gate-signed-out', 'signed-out'), ('gate-not-staff', 'not-staff'), ('gate-passkey', 'needs-passkey'), ('partners', 'partners'), ('partner-open', 'partner-open'), ('by-country', 'country'), ('reports', None), ('reports-message', 'message'), ('reports-empty', 'empty'), ('reports-error', 'error'), ('reports-chosen', 'choose'), ('reports-missing', 'missing'), ('appeals', 'appeals'), ('cases', 'cases'), ('cases-empty', 'cases-empty'), ('legal', 'legal'), ('legal-missing', 'legal-missing'), ('videos', 'videos'), ('videos-empty', 'videos-empty'), ('videos-watch', 'videos-watch'), ('videos-missing', 'videos-missing'), ('spotlight', 'spotlight'), ('spotlight-empty', 'spotlight-empty'), ('spotlight-problem', 'spotlight-problem'), ('kin', 'kin'), ('kin-empty', 'kin-empty'), ('gifts', 'gifts'), ('gifts-empty', 'gifts-empty'), ('console-blog', 'blog'), ('console-blog-editor', 'blog-editor'), ('console-blog-empty', 'blog-empty'), ('console-feedback', 'feedback'), ('console-feedback-ratings', 'feedback-ratings'), ('console-feedback-empty', 'feedback-empty'), ('translation', 'translation'), ('translation-empty', 'translation-empty'), ('claims', 'claims'), ('claims-empty', 'claims-empty'), ('claims-missing', 'claims-missing'), ('claims-sure', 'claims-sure'), ('payments', 'payments'), ('payments-empty', 'payments-empty'), ('payments-missing', 'payments-missing'), ('payouts', 'payouts'), ('payouts-empty', 'payouts-empty'), ('payouts-missing', 'payouts-missing'), ('switches', 'switches'), ('switches-asked', 'switches-asked'), ('switches-off', 'switches-off'), ('switches-place', 'switches-place'), ('switches-missing', 'switches-missing'), ('ads', 'ads'), ('ads-empty', 'ads-empty'), ('ads-missing', 'ads-missing'), ('ads-stop', 'ads-stop'), ('campaigns', 'campaigns'), ('campaigns-missing', 'campaigns-missing'), ('campaigns-empty', 'campaigns-empty'), ('surveys', 'surveys'), ('surveys-missing', 'surveys-missing'), ('surveys-answers', 'surveys-answers'), ('surveys-empty', 'surveys-empty'), ('rights', 'rights'), ('rights-empty', 'rights-empty'), ('console-letter', 'letter'), ('console-letter-empty', 'letter-empty')]
CHECK = open(os.path.join(os.path.dirname(__file__), '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0]

report = []
with sync_playwright() as p:
    # Every browser engine (rule 36): Chromium, WebKit (Safari) or Firefox, by L20_BROWSER.
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    combos = [(w, s, 'ltr', 1) for w in (360, 390, 768, 1280) for s in ('light', 'dark')] + [(360, 'light', 'rtl', 1), (1280, 'dark', 'rtl', 1)] + [(w, 'light', 'ltr', 2) for w in (360, 768)]
    if os.environ.get('L20_CI'):
        combos = [(360, 'light', 'ltr', 1), (360, 'light', 'ltr', 2), (390, 'dark', 'rtl', 1), (1280, 'dark', 'ltr', 1)]
    # L20_STATES takes name prefixes, so one area can be checked on its own (as in the app's checks).
    wanted = [x for x in os.environ.get('L20_STATES', '').split(',') if x]
    states = [st for st in STATES if not wanted or any(st[0].startswith(x) for x in wanted)]
    for width, scheme, d, zoom in combos:
        for name, state in states:
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            errors = []
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'interactive-widget' not in m.text else None)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route('**/internal/v1/**', handler(state))
            page.goto(BASE)
            page.wait_for_timeout(800)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state in (None, 'message', 'empty', 'error', 'choose', 'missing'):
                page.get_by_role('tab', name='Reports', exact=True).click()
                page.wait_for_timeout(400)
            if state == 'message':
                page.get_by_test_id('open-message-msg_1').click()
                page.get_by_test_id('message-msg_1').wait_for()
            if state in ('letter', 'letter-empty'):
                page.get_by_role('tab', name='YuhLetter').click()
                page.wait_for_timeout(400)
            if state in ('partners', 'partner-open', 'country'):
                page.get_by_role('tab', name='By country' if state == 'country' else 'Partners', exact=True).click()
                page.wait_for_timeout(500)
            if state == 'partner-open':
                page.locator('.card button, .card summary, .card [aria-expanded]').first.click()
                page.wait_for_timeout(400)
            if state == 'appeals':
                page.get_by_role('tab', name='Appeals').click()
                page.wait_for_timeout(400)
            if state in ('cases', 'cases-empty', 'legal', 'legal-missing'):
                page.get_by_role('tab', name='Legal' if state.startswith('legal') else 'Cases').click()
                page.wait_for_timeout(400)
            if state and state.startswith('spotlight'):
                page.get_by_role('tab', name='YuhSpotlight').click()
                page.wait_for_timeout(400)
            if state and state.startswith('gifts'):
                page.get_by_role('tab', name='Held gifts').click()
                page.wait_for_timeout(400)
            if state and state.startswith('translation'):
                page.get_by_role('tab', name='Translation ratings').click()
                page.wait_for_timeout(400)
            if state and state.startswith('kin'):
                page.get_by_role('tab', name='YuhKin').click()
                page.wait_for_timeout(400)
            if state and state.startswith('blog'):
                page.get_by_role('tab', name='YuhBlog').click()
                page.wait_for_timeout(400)
                if state == 'blog-editor':
                    page.get_by_role('button', name='Open').first.click()
                    page.wait_for_timeout(500)
            if state and state.startswith('claims'):
                page.get_by_role('tab', name='Bank claims', exact=True).click()
                page.wait_for_timeout(400)
                if state == 'claims':
                    page.get_by_text('What happened').click()
                if state == 'claims-missing':
                    page.get_by_role('button', name='Send this to the bank').first.click()
                if state == 'claims-sure':
                    page.get_by_role('button', name='The buyer keeps the money').first.click()
            if state and state.startswith('payments'):
                page.get_by_role('tab', name='Payments', exact=True).click()
                page.wait_for_timeout(400)
                if state == 'payments':
                    page.get_by_text('What happened').click()
                if state == 'payments-missing':
                    page.get_by_role('button', name='Give the money back').click()
            if state and state.startswith('payouts'):
                page.get_by_role('tab', name='Payouts', exact=True).click()
                page.wait_for_timeout(400)
                if state == 'payouts':
                    page.get_by_text('What happened').click()
                if state == 'payouts-missing':
                    page.get_by_role('button', name='Let it go').first.click()
            if state and state.startswith('ads'):
                page.get_by_role('tab', name='YuhAds').click()
                page.wait_for_timeout(400)
                if state == 'ads':
                    page.get_by_text('What happened').click()
                    page.get_by_text('How full each area is').click()
                    page.get_by_text('Inside long videos').wait_for()
                if state == 'ads-stop':
                    page.get_by_text('Take a word out of every ad').click()
                    page.get_by_label('A word or a few').fill('miracle cloth')
                    page.get_by_role('button', name='Find the ads').click()
                    page.get_by_text('1,284 ads would stop.').scroll_into_view_if_needed()
                if state == 'ads-missing':
                    page.get_by_role('button', name='Decline').first.click()
                    page.get_by_role('button', name='Decline').first.click()
                    page.get_by_role('alert').first.wait_for()
            if state and state.startswith('campaigns'):
                page.get_by_role('tab', name='YuhCampaign').click()
                page.wait_for_timeout(400)
                if state == 'campaigns':
                    page.get_by_text('What happened').click()
                if state == 'campaigns-missing':
                    page.get_by_role('button', name='Decline').first.click()
                    page.get_by_role('button', name='Decline').first.click()
                    page.get_by_role('alert').first.wait_for()
            if state and state.startswith('surveys'):
                page.get_by_role('tab', name='YuhSurvey').click()
                page.wait_for_timeout(400)
                if state == 'surveys':
                    page.get_by_text('What happened').click()
                if state == 'surveys-missing':
                    page.get_by_role('button', name='Decline').first.click()
                    page.get_by_role('button', name='Decline').first.click()
                    page.get_by_role('alert').first.wait_for()
                if state == 'surveys-answers':
                    page.get_by_text('Asked again').scroll_into_view_if_needed()
            if state and state.startswith('switches'):
                page.get_by_role('tab', name='Switches').click()
                page.wait_for_timeout(400)
                if state == 'switches-off':
                    page.get_by_text('What happened').click()
                if state in ('switches-place', 'switches-missing'):
                    page.get_by_label('Place', exact=True).select_option('NG')
                if state == 'switches-missing':
                    page.locator('.switch-row', has_text='YuhCart').get_by_role('button').click()
                    page.get_by_role('button', name='Switch off: Nigeria').click()
                    page.get_by_role('alert').first.wait_for()
            if state and state.startswith('rights'):
                page.get_by_role('tab', name='Rights registry').click()
                page.wait_for_timeout(400)
            if state and state.startswith('feedback'):
                page.get_by_role('tab', name='YuhFeedback').click()
                page.wait_for_timeout(400)
                if state == 'feedback-ratings':
                    page.get_by_role('tab', name='Ratings', exact=True).click()
                    page.wait_for_timeout(300)
            if state == 'spotlight-problem':
                page.get_by_role('button', name='Ask the creator').click()
                page.wait_for_timeout(200)
            if state and state.startswith('videos'):
                page.get_by_role('tab', name='Videos').click()
                page.wait_for_timeout(400)
            if state in ('videos-watch', 'videos-missing'):
                page.get_by_role('button', name='Watch the video').nth(1).click()
                page.wait_for_timeout(500)
            if state == 'videos-missing':
                page.locator('li.card').nth(1).get_by_role('button', name='Remove it').click()
                page.wait_for_timeout(200)
            if state == 'legal-missing':
                page.get_by_role('button', name='Decide').first.click()
                page.wait_for_timeout(200)
            if state == 'choose':
                page.get_by_label('Limit for 7 days').first.check()
                page.get_by_label('Community Guidelines rule').first.select_option('no-threats')
            if state == 'missing':
                page.get_by_role('button', name='Decide').first.click()
                page.wait_for_timeout(200)
            problems = page.evaluate(CHECK.replace("#root *", "body *"))
            tag = f'{name}-{width}-{scheme}-{d}' + (f'-x{zoom}' if zoom != 1 else '')
            page.screenshot(path=os.path.join(OUT, tag + '.png'), full_page=True)
            errs = [e for e in errors if 'Failed to load resource' not in e]
            if problems or errs:
                report.append({'state': tag, 'problems': problems, 'console': errs[:3]})
            ctx.close()
    # Keyboard only: tabs, outcomes, rule and Decide are reachable and show focus.
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    page = ctx.new_page()
    page.route('**/internal/v1/**', handler(None))
    page.goto(BASE)
    page.wait_for_timeout(800)
    seen = []
    for _ in range(12):
        page.keyboard.press('Tab')
        seen.append(page.evaluate("() => { const a = document.activeElement; const o = getComputedStyle(a); return (a.getAttribute('aria-label') || a.value || a.textContent || a.tagName).trim().slice(0, 30) + (o.outlineStyle !== 'none' || o.boxShadow !== 'none' ? '' : ' [no focus ring]'); }"))
    report.append({'keyboard': seen})
    browser.close()
with open(os.path.join(OUT, 'report.json'), 'w') as f:
    json.dump(report, f, indent=1)
print(json.dumps(report, indent=1))
failing = [r for r in report if 'state' in r]
if os.environ.get('L20_CI') and failing:
    sys.exit(1)
