"""Screen checks of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm3-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""
import json
import re
from urllib.parse import parse_qs, urlparse

STATES = [
    ('m3-market', '/market', True, 'm3'),
    ('m3-market-group', '/market', True, 'm3-group'),
    ('m3-market-search', '/market', True, 'm3-search'),
    ('m3-market-elsewhere', '/market', True, 'm3-elsewhere'),
    ('m3-market-empty', '/market', True, 'm3-empty'),
    ('m3-market-offline', '/market', True, 'm3-offline'),
    # YuhMarket's one row on YuhHome (owner, 2026-12-25), why an item is there, and the way back in YuhMarket.
    ('m3-home-market', '/home', True, 'home-m3-market'),
    ('m3-home-market-why', '/home', True, 'home-m3-market-why'),
    ('m3-home-market-off', '/market', True, 'm3-home-off'),
    ('m3-item', '/market', True, 'm3-item'),
    ('m3-item-zoom', '/market', True, 'm3-item-zoom'),
    ('m3-item-words', '/market', True, 'm3-item-words'),
    ('m3-item-words-rate', '/market', True, 'm3-item-words-rate'),
    ('m3-item-licence', '/market', True, 'm3-item-licence'),
    ('m3-item-sound', '/market', True, 'm3-item-sound'),
    ('m3-item-save', '/market', True, 'm3-item-save'),
    ('m3-item-pay', '/market', True, 'm3-item-pay'),
    ('m3-item-month', '/market', True, 'm3-item-month'),
    ('m3-lists', '/profile', True, 'm3-lists'),
    ('m3-library', '/market/library', True, 'm3'),
    ('m3-kind-ask', '/chat', True, 'm3-kind-ask'),
    ('m3-kind-pauses', '/chat', True, 'm3-kind-pauses'),
    ('m3-kind-paused', '/chat', True, 'm3-kind-paused'),
    ('m3-kind-warned', '/chat', True, 'm3-kind-warned'),
    ('m3-kind-steps', '/chat', True, 'm3-kind-steps'),
    ('m3-kind-covered', '/chat', True, 'm3-kind-covered'),
    ('m3-kind-person', '/chat', True, 'm3-kind-person'),
    ('m3-kind-list', '/chat', True, 'm3-kind-list'),
    ('m3-kind-support', '/support', True, 'm3-kind-support'),
    ('m3-kind-choices', '/settings/safety', True, 'm3-kind-choices'),
    # Violations (registers/violations.v1.json; owner, 2026-12-29): the window, account status, limits and public words.
    ('m3-vio-window', '/home', True, 'm3-vio-window'),
    ('m3-vio-paused', '/home', True, 'm3-vio-paused'),
    ('m3-vio-appeal', '/home', True, 'm3-vio-appeal'),
    ('m3-vio-good', '/settings/safety/decisions', True, 'm3-vio-good'),
    ('m3-vio-status', '/settings/safety/decisions', True, 'm3-vio-status'),
    ('m3-vio-offline', '/settings/safety/decisions', True, 'm3-vio-offline'),
    ('m3-vio-one', '/settings/safety/decisions', True, 'm3-vio-one'),
    ('m3-vio-lesson', '/settings/safety/decisions', True, 'm3-vio-lesson'),
    ('m3-vio-how', '/settings/safety/decisions', True, 'm3-vio-how'),
    ('m3-vio-rules', '/settings/safety/decisions', True, 'm3-vio-rules'),
    ('m3-vio-chat-off', '/chat', True, 'm3-vio-chat-off'),
    ('m3-vio-kin', '/discover/interests', True, 'm3-vio-kin'),
    # A whole YuhSpace's own count (registers/violations.v1.json spaces).
    ('m3-spv-status', '/world/spaces/status?id=spc_1', True, 'm3-spv-status'),
    ('m3-spv-good', '/world/spaces/status?id=spc_1', True, 'm3-spv-good'),
    ('m3-spv-one', '/world/spaces/status?id=spc_1', True, 'm3-spv-one'),
    ('m3-spv-appeal', '/world/spaces/status?id=spc_1', True, 'm3-spv-appeal'),
    ('m3-spv-how', '/world/spaces/status?id=spc_1', True, 'm3-spv-how'),
    ('m3-spv-closed', '/world/spaces/status?id=spc_1', True, 'm3-spv-closed'),
    ('m3-spv-gone', '/world/spaces/status?id=spc_1', True, 'm3-spv-gone'),
    ('m3-spv-desk', '/world/spaces/space?id=spc_1', True, 'm3-spv-desk'),
    ('m3-spv-waiting', '/world/spaces/space?id=spc_1', True, 'm3-spv-waiting'),
    ('m3-spv-member', '/world/spaces/space?id=spc_1', True, 'm3-spv-member'),
    ('m3-spv-told', '/notifications', True, 'm3-spv-told'),
    ('m3-spv-door', '/world/spaces/space?id=spc_1', True, 'm3-spv-door'),
    ('m3-lic', '/market/licensing', True, 'm3-lic'),
    ('m3-lic-only', '/market/licensing', True, 'm3-lic-only'),
    ('m3-lic-none', '/market/licensing', True, 'm3-lic-none'),
    ('m3-lic-offline', '/market/licensing', True, 'm3-lic-offline'),
    ('m3-lic-wider', '/market', True, 'm3-lic-wider'),
    ('m3-lic-mine', '/market/library', True, 'm3-lic-mine'),
    ('m3-lic-one', '/market/library/licence?id=lic_1', True, 'm3-lic-one'),
    ('m3-lic-own', '/market/library/licence?id=lic_2', True, 'm3-lic-own'),
    ('m3-lic-ask', '/market/licensing/ask?id=lst_2', True, 'm3-lic-ask'),
    ('m3-lic-waiting', '/market/library/request?id=lca_1', True, 'm3-lic-waiting'),
    ('m3-lic-priced', '/market/library/request?id=lca_2', True, 'm3-lic-priced'),
    ('m3-lic-paid', '/market/library/request?id=lca_4', True, 'm3-lic-paid'),
    ('m3-lic-maker', '/market/library/request?id=lca_3', True, 'm3-lic-maker'),
    ('m3-lic-side', '/market/selling', True, 'm3-lic-side'),
    ('m3-library-empty', '/market/library', True, 'm3-empty'),
    ('m3-orders', '/market/library', True, 'm3-orders'),
    ('m3-order', '/market/library', True, 'm3-order'),
    ('m3-order-problem', '/market/library', True, 'm3-order-problem'),
    ('m3-selling', '/market/selling', True, 'm3'),
    ('m3-selling-rules', '/market/selling', True, 'm3-rules'),
    ('m3-edit', '/market/selling', True, 'm3-edit'),
    ('m3-edit-site', '/market/selling', True, 'm3-edit-site'),
    ('m3-edit-new', '/market/selling', True, 'm3-edit-new'),
    ('m3-store', '/market', True, 'm3-store'),
    ('m3-store-search', '/market', True, 'm3-store-search'),
    ('m3-store-empty', '/market', True, 'm3-store-empty'),
    ('m3-store-offline', '/market', True, 'm3-store-offline'),
    ('m3-store-app', '/market', True, 'm3-store-app'),
    ('m3-store-app-priced', '/market', True, 'm3-store-app-priced'),
    ('m3-store-ask', '/market', True, 'm3-store-ask'),
    ('m3-store-review', '/market', True, 'm3-store-review'),
    ('m3-store-run', '/market', True, 'm3-store-run'),
    # Mini apps over a G-YuhGo: l20.py starts the call for every state whose set-up starts with "group-".
    ('m3-store-call', '/discover', True, 'group-m3-apps'),
    ('m3-store-call-none', '/discover', True, 'group-m3-none'),
    ('m3-store-call-ask', '/discover', True, 'group-m3-ask'),
    ('m3-store-call-app', '/discover', True, 'group-m3-app'),
    # Shown to everyone: the line with Join, the question before showing, and what someone who joined can do.
    ('m3-together-line', '/discover', True, 'group-m3-together-line'),
    ('m3-together-needs', '/discover', True, 'group-m3-together-needs'),
    ('m3-together-ask', '/discover', True, 'group-m3-together-ask'),
    ('m3-together-joined', '/discover', True, 'group-m3-together-joined'),
    # Profiles, their modes and first messages (owner, 2026-12-29).
    ('m3-person', '/person?name=amara.ngozi', True, 'm3-person'),
    ('m3-person-both', '/person?name=amara.ngozi', True, 'm3-person-both'),
    ('m3-person-first', '/person?name=amara.ngozi', True, 'm3-person-first'),
    ('m3-person-private', '/person?name=amara.ngozi', True, 'm3-person-private'),
    ('m3-person-asks', '/person?name=amara.ngozi', True, 'm3-person-asks'),
    ('m3-person-away', '/person?name=amara.ngozi', True, 'm3-person-away'),
    ('m3-person-gone', '/person?name=amara.ngozi', True, 'm3-person-gone'),
    ('m3-person-self', '/person?name=amara.ngozi', True, 'm3-person-self'),
    ('m3-person-more', '/person?name=amara.ngozi', True, 'm3-person-more'),
    ('m3-person-write', '/person?name=amara.ngozi', True, 'm3-person-write'),
    ('m3-person-answer', '/person?name=amara.ngozi', True, 'm3-person-answer'),
    ('m3-modes', '/settings/profile-and-availability', True, 'm3-modes'),
    ('m3-modes-asks', '/settings/profile-and-availability', True, 'm3-modes-asks'),
    ('m3-modes-private', '/settings/profile-and-availability', True, 'm3-modes-private'),
    ('m3-modes-away', '/settings/profile-and-availability', True, 'm3-modes-away'),
    ('m3-modes-day', '/settings/profile-and-availability', True, 'm3-modes-day'),
    ('m3-modes-hide', '/settings/profile-and-availability', True, 'm3-modes-hide'),
    ('m3-mine-private', '/discover/mine', True, 'm3-mine-private'),
    ('m3-modes-week', '/settings/profile-and-availability', True, 'm3-modes-week'),
    # Ready to send: a tap too early says what is missing, above a full button and under a small one.
    ('m3-needs-work', '/work', True, 'm3-needs-work'),
    ('m3-needs-new', '/market/selling', True, 'm3-needs-new'),
    ('m3-store-connected', '/settings/apps', True, 'm3-store'),
    # Settings › Basic phone (owner, 2026-12-25): nothing linked yet, the code, a linked phone, stopped and locked, no code here.
    ('m3-basic', '/settings/basic-phone', True, 'm3-basic'),
    ('m3-basic-code', '/settings/basic-phone', True, 'm3-basic-code'),
    ('m3-basic-linked', '/settings/basic-phone', True, 'm3-basic-linked'),
    ('m3-basic-locked', '/settings/basic-phone', True, 'm3-basic-locked'),
    ('m3-basic-offline', '/settings/basic-phone', True, 'm3-basic-offline'),
    ('m3-store-remove', '/settings/apps', True, 'm3-store-remove'),
    ('m3-store-connected-none', '/settings/apps', True, 'm3-store-empty'),
    ('m3-store-allow', '/apps/allow?app=app_2&back=https%3A%2F%2Ftutorbridge.com%2Fback&want=name%20languages&state=s&challenge=' + 'a' * 43, True, 'm3-store'),
    ('m3-store-rules', '/market/apps/making', True, 'm3-store-rules'),
    ('m3-store-making', '/market/apps/making', True, 'm3-store'),
    ('m3-store-family', '/settings/apps', True, 'm3-store-family'),
    ('m3-store-family-get', '/market/app?id=app_2', True, 'm3-store-family-get'),
    ('m3-store-family-share', '/market/app?id=app_2', True, 'm3-store-family-share'),
    ('m3-store-team', '/profile/business/apps', True, 'm3-store-team'),
    ('m3-store-team-none', '/profile/business/apps', True, 'm3-store-team-none'),
    ('m3-store-team-app', '/profile/business/apps', True, 'm3-store-team-app'),
    ('m3-store-team-admin', '/profile/business/apps', True, 'm3-store-team-admin'),
    ('m3-store-team-get', '/market/app?id=app_2', True, 'm3-store-team-get'),
    ('m3-store-edit', '/market/apps/making', True, 'm3-store-edit'),
    ('m3-store-edit-connected', '/market/apps/making', True, 'm3-store-edit-connected'),
    ('m3-store-edit-secret', '/market/apps/making', True, 'm3-store-edit-secret'),
    ('m3-work', '/work', True, 'm3-work'),
    ('m3-work-none', '/work', True, 'm3-work-none'),
    ('m3-work-offline', '/work', True, 'm3-work-offline'),
    ('m3-work-service', '/work', True, 'm3-work-service'),
    ('m3-work-ask', '/work', True, 'm3-work-ask'),
    ('m3-work-mine', '/work/mine', True, 'm3-work'),
    ('m3-work-mine-none', '/work/mine', True, 'm3-work-none'),
    ('m3-work-quoted', '/work/mine', True, 'm3-work-quoted'),
    ('m3-work-words', '/work/mine', True, 'm3-work-words'),
    ('m3-work-late', '/work/mine', True, 'm3-work-late'),
    ('m3-work-delivered', '/work/mine', True, 'm3-work-delivered'),
    ('m3-work-changes', '/work/mine', True, 'm3-work-changes'),
    ('m3-work-late-date', '/work/mine', True, 'm3-work-late-date'),
    ('m3-work-typing', '/work/mine', True, 'm3-work-typing'),
    ('m3-work-quote', '/work/mine', True, 'm3-work-quote'),
    ('m3-work-rules', '/work/services', True, 'm3-work-rules'),
    ('m3-work-offers', '/work/services', True, 'm3-work'),
    ('m3-work-edit', '/work/services', True, 'm3-work-edit'),
]

AMA = {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VB1', 'username': 'adaeze.makes', 'displayName': 'Adaeze Obi', 'country': 'NG'}
LONG = {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VB2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'ZA'}
KOFI = {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VB3', 'username': 'kofi.sounds', 'displayName': 'Kofi Boateng', 'country': 'GH'}


def card(i, category, title, seller, price=None, licence=False, monthly=False, preview='pages', picture=True):
    return {'id': f'lst_{i}', 'code': f'k7m2p9q{i}', 'category': category, 'title': title, 'from': price, 'currency': 'USD', 'licence': licence, 'monthly': monthly, 'preview': preview,
            'picture': {'id': f'pho_{i}', 'width': 900, 'height': 1200} if picture else None, 'seller': seller}


CARDS = [
    card(1, 'recipe-books', 'Jollof, 12 ways', AMA, None),
    card(2, 'beats', 'Amapiano beat pack', KOFI, 299, licence=True, preview='audio', picture=False),
    card(3, 'comics', 'The night market of Onitsha: a graphic story in six parts', LONG, 499),
    card(4, 'fonts', 'Sahel Display', KOFI, 1499, licence=True, preview='sample', picture=False),
    card(5, 'photos', 'Market colours, Accra', KOFI, 799, licence=True, preview='image'),
    card(6, 'podcasts', 'Harmattan stories', AMA, 399, monthly=True, preview='audio', picture=False),
    card(7, 'festival-guides', 'A first-timer’s guide to Durbar', LONG, None),
    card(8, 'slides', 'Clean pitch slides', AMA, 999, picture=False),
]


def item(c, **more):
    ways = [] if c['from'] is None else [{'way': w, 'amount': a, 'saleId': f"{c['id']}:{w}"} for w, a in ((('personal', c['from']), ('commercial', c['from'] * 4), ('extended', c['from'] * 12)) if c['licence'] else (('monthly' if c['monthly'] else 'once', c['from']),))]
    out = {**c, 'about': 'Twelve ways to cook jollof, from Lagos party smoke to a quiet pot for two. Every recipe has a shopping list and the story of who taught it to me.', 'languages': ['en', 'yo', 'fr'], 'offline': True, 'sample': None, 'free': c['from'] is None, 'onSale': True, 'priceCountry': None if c['from'] is None else 'NG',
           'ways': ways, 'pictures': [{'id': f"pho_{c['id']}_{n}", 'width': 900, 'height': 1200} for n in (1, 2, 3)] if c['picture'] else [], 'clip': None, 'files': {'count': 1, 'bytes': 8400000, 'types': ['epub', 'pdf']},
           'updates': [{'version': 2, 'note': 'Two new recipes from Accra.', 'at': '2026-12-10T10:00:00.000Z'}], 'mine': False, 'has': False, 'clean': c['from'] is None, 'saved': []}
    out.update(more)
    return out


def order(**more):
    return {**{'id': 'ord_1', 'number': 'YS-7K2M9QXA', 'kind': 'file', 'listingId': 'lst_3', 'title': CARDS[2]['title'], 'way': 'once', 'terms': None, 'amount': 499, 'currency': 'USD', 'role': 'buyer', 'step': 'delivered', 'money': 'held',
               'steps': [{'step': s, 'at': '2026-12-20T10:00:00.000Z'} for s in ('placed', 'paid', 'delivered')], 'at': '2026-12-20T10:00:00.000Z', 'reviewUntil': '2026-12-28T10:00:00.000Z', 'problem': None}, **more}


def listing(i, title, state, **more):
    return {**{'id': f'lst_m{i}', 'code': f'm7m2p9q{i}', 'category': 'recipe-books', 'title': title, 'about': 'Twelve ways to cook jollof, from Lagos party smoke to a quiet pot for two.', 'languages': ['en', 'yo'], 'offline': True, 'prices': {'once': 499}, 'sample': None, 'culture': None, 'whatsNew': None,
               'state': state, 'reason': None, 'onSale': state == 'listed', 'paused': False, 'takenDown': False, 'hasLive': state == 'listed', 'changed': False,
               'files': [{'id': 'fil_1', 'name': 'Jollof, 12 ways, the complete illustrated edition for home cooks.pdf', 'bytes': 8400000, 'ext': 'pdf', 'check': 'harmful' if i == 2 else 'checking', 'clip': None}], 'clip': None,
               'pictures': [{'id': 'pho_e1', 'status': 'shown', 'width': 900, 'height': 1200}, {'id': 'pho_e2', 'status': 'checking', 'width': 900, 'height': 1200}], 'keeps': {'once': 449}, 'missing': []}, **more}


def app(i, name, line, kind='mini-app', category='learning', price=None, monthly=False, stars=None, reviews=None, dev='LinguaWorks', verified=True, **more):
    return {**{'id': f'app_{i}', 'code': f'a7m2p9q{i}', 'name': name, 'line': line, 'kind': kind, 'category': category, 'lite': True, 'icon': None, 'stars': stars, 'reviews': reviews, 'price': price, 'currency': 'USD', 'monthly': monthly, 'trialDays': 0,
               'dev': {'id': 'usr_dev', 'name': dev, 'verified': verified}, 'has': False, 'mine': False, 'pick': False}, **more}


APPS = [
    app(1, 'PhraseQuest', 'A phrase game to play with your Phrasebook', stars=4.6, reviews=128, pick=True),
    app(2, 'TutorBridge', 'Book language tutors and bring your phrases along', kind='connected-app', price=499, monthly=True, trialDays=7, stars=4.4, reviews=41, dev='TutorBridge'),
    app(3, 'Culture Cards', 'Questions to start a good talk on a YuhGo', category='calls', dev='Sofia Marchetti-Oyelaran Studio for Playful Things', verified=False, lite=False),
    app(4, 'Shop Books', 'Your YuhMarket sales in one tidy sheet', kind='connected-app', category='business', price=999, dev='Ledgerly'),
    app(5, 'Voice Notes to Text', 'Turn your own recordings into words you can search', category='tools', price=299, stars=4.1, reviews=12),
]
USES = {'app_1': ['languages', 'phrases', 'save'], 'app_2': ['name', 'languages'], 'app_4': ['name', 'market-sales']}
HAS = {'allowed': ['languages'], 'toAsk': [], 'openedAt': '2026-12-22T10:00:00.000Z', 'ended': False, 'endsAt': None, 'trialUntil': None, 'mayUse': True, 'paidUntil': None, 'orderId': None, 'fromFamily': False, 'shared': False, 'team': None}


def made(i, name, kind, state, **more):
    return {**{'id': f'app_m{i}', 'code': f'd7m2p9q{i}', 'kind': kind, 'category': 'learning', 'name': name, 'line': 'A phrase game to play with your Phrasebook', 'about': 'Match phrases with their meaning, alone or with a friend beside you.', 'uses': ['languages', 'save'], 'keeps': 'Your game progress', 'languages': ['en', 'fr'],
               'lite': True, 'offline': 'partly', 'price': {'amount': 499, 'way': 'monthly', 'trialDays': 7, 'bands': {'D': 99}}, 'family': False, 'address': None, 'returns': [], 'codeBytes': 184000, 'icon': None, 'pictures': [{'id': 'pho_a1', 'status': 'shown', 'width': 900, 'height': 1200}], 'whatsNew': None,
               'state': state, 'reason': None, 'off': False, 'paused': False, 'hasLive': state == 'listed', 'version': 1, 'running': state == 'listed', 'hasSecret': True, 'missing': [], 'keepsOfPrice': 449, 'people': None}, **more}


ORG = 'Okafor Foods and Catering of Enugu'


def team_app(a, admin=False, **more):
    t = {'id': a['id'], 'name': a['name'], 'line': a['line'], 'category': a['category'], 'icon': None, 'free': a['price'] is None, 'state': 'allowed', 'places': 0, 'used': 0, 'running': True, **more}
    return t if admin else {**t, 'next': 3, 'price': None if a['price'] is None else {'amount': a['price'], 'currency': 'USD', 'monthly': a['monthly']}, 'lines': more.get('lines', [])}


def teams(setup, path):
    admin = setup == 'm3-store-team-admin'
    lines = [{'id': 'app_2|org_1|5|1', 'places': 5, 'until': '2027-01-24T10:00:00.000Z', 'ended': False, 'orderId': 'ord_1', 'refundUntil': None}, {'id': 'app_2|org_1|1|2', 'places': 1, 'until': '2027-01-29T10:00:00.000Z', 'ended': False, 'orderId': 'ord_2', 'refundUntil': '2027-01-07T10:00:00.000Z'}]
    bridge = team_app(APPS[1], admin, places=6, used=4, **({} if admin else {'lines': lines}))
    if '/apps/' in path:
        return 200, {'ok': True, 'role': 'admin' if admin else 'owner', 'plan': True, 'item': bridge}
    return 200, {'ok': True, 'id': 'org_1', 'name': ORG, 'role': 'admin' if admin else 'owner', 'plan': setup != 'm3-store-team-none', 'items': [] if setup == 'm3-store-team-none' else [bridge, team_app(APPS[0], admin), team_app(APPS[4], admin, state='not-for-work')]}


def store(setup, method, path, q):
    if path.startswith('/v1/store/teams/'):
        return teams(setup, path)
    if setup == 'm3-store-offline':
        return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhStore can’t be reached right now. Try again in a moment.'}
    if '/pictures/' in path:
        return 404, {'ok': False, 'code': 'notFound', 'message': 'There is nothing here.'}
    if path == '/v1/store':
        words = (q.get('q') or [''])[0].lower()
        items = [] if setup == 'm3-store-empty' else [a for a in APPS if not words or words in a['name'].lower()]
        return 200, {'ok': True, 'picks': [] if words or not items else [APPS[0], APPS[2]], 'items': items, 'more': not words and bool(items)}
    if path.startswith('/v1/store/together/'):
        joined = setup in ('group-m3-together-joined', 'group-m3-together-run')
        shown = {'id': 'shn_1', 'app': {'id': 'app_1', 'name': APPS[0]['name']}, 'by': 'usr_go1', 'mayStop': joined, 'needsApp': setup == 'group-m3-together-needs', 'seat': 2 if joined else None,
                 'people': [{'userId': 'usr_go1', 'seat': 1}, {'userId': 'usr_me', 'seat': 2}] if joined else []}
        return 200, {'ok': True, 'shown': shown if setup.startswith('group-m3-together') and setup != 'group-m3-together-ask' else None}
    if path == '/v1/store/mine':
        full = lambda a, **i: {**a, 'has': True, 'uses': USES.get(a['id'], []), 'keeps': 'Your game progress', 'install': {**HAS, **i}, 'running': True, 'offReason': None}
        if setup == 'm3-store-family':
            return 200, {'ok': True, 'family': [APPS[1]], 'items': [full(APPS[0], allowed=['languages'], fromFamily=True), full(APPS[3], allowed=[], mayUse=False)]}
        if setup == 'group-m3-ask':
            return 200, {'ok': True, 'items': [full(APPS[0], allowed=[], toAsk=USES['app_1'])]}
        return 200, {'ok': True, 'items': [] if setup in ('m3-store-empty', 'group-m3-none') else [
            full(APPS[0], allowed=['languages', 'phrases', 'save']), full(APPS[1], allowed=['name'], trialUntil='2099-01-04T10:00:00.000Z'), full(APPS[2], allowed=['languages'], openedAt='2026-10-01T10:00:00.000Z', endsAt='2099-12-30T10:00:00.000Z'),
            {**full(APPS[4], allowed=[]), 'running': False, 'offReason': 'It asked people for their passwords.'}]}
    if path == '/v1/store/allow':
        return 200, {'ok': True, 'app': {'id': 'app_2', 'name': 'TutorBridge', 'line': APPS[1]['line'], 'keeps': 'Your bookings and lesson notes', 'icon': None, 'category': 'learning'}, 'want': ['name', 'languages'], 'allowed': ['name'], 'has': True, 'free': True, 'site': 'tutorbridge.com'}
    if path.startswith('/v1/store/making/apps/app_m2') and method in ('PUT', 'POST'):
        mine = made(2, 'TutorBridge', 'connected-app', 'draft', address='https://tutorbridge.com/', returns=['https://tutorbridge.com/back'], codeBytes=None)
        return 200, {'ok': True, 'app': mine, **({'secret': 'yss_7Hq2mXv9KpT4bRw8Zc3NfLd6Js1Gy5Ea0UoViQtBxMk'} if path.endswith('/secret') else {})}
    if path == '/v1/store/making':
        rules = setup != 'm3-store-rules'
        return 200, {'ok': True, 'developer': {'ageChecked': True, 'rulesRead': rules, 'name': 'LinguaWorks' if rules else None, 'paused': None, 'verified': False, 'maySell': False}, 'apps': [] if not rules else [
            made(1, 'PhraseQuest', 'mini-app', 'listed', people=1240, together='everyone'), made(2, 'TutorBridge', 'connected-app', 'declined', reason='The sign-in page can’t be used with a keyboard.', address='https://tutorbridge.com/', returns=['https://tutorbridge.com/back'], codeBytes=None),
            made(3, 'Word of the day for travellers', 'mini-app', 'draft', codeBytes=None, missing=['code', 'icon']), made(4, 'Culture Cards', 'mini-app', 'waiting')]}
    m = re.match(r'^/v1/store/apps/(app_\d)(/\w+)?$', path)
    if m:
        a = next(x for x in APPS if x['id'] == m.group(1))
        have = {'m3-store-family-share': {**HAS, 'orderId': 'ord_1', 'shared': True}, 'm3-store-run': HAS, 'group-m3-run': HAS, 'group-m3-together-run': HAS, 'group-m3-together-ask': HAS, 'group-m3-together-joined': HAS, 'm3-store-review': HAS, 'm3-store-ask': {**HAS, 'allowed': [], 'toAsk': USES['app_1']}}.get(setup)
        if m.group(2) == '/allow':
            return 200, {'ok': True, 'install': HAS}
        if m.group(2):
            return 200, {'ok': True, 'answer': {'ok': True, 'value': None}}
        return 200, {'ok': True, 'app': {**a, 'about': 'Match phrases with their meaning, alone or with a friend beside you on a YuhGo. Each round takes about two minutes and uses the phrases you saved yourself.', 'uses': USES.get(a['id'], []), 'keeps': 'Your game progress', 'together': 'everyone' if setup.startswith('group-m3-together') else 'no', 'languages': ['en', 'fr', 'tw'], 'offline': 'partly', 'bytes': 184000 if a['kind'] == 'mini-app' else None,
                                         'family': setup.startswith('m3-store-family'), 'familyHas': setup == 'm3-store-family-get', 'canShare': setup == 'm3-store-family-share', 'teamHas': {'id': 'org_1', 'name': ORG} if setup == 'm3-store-team-get' else None, 'notForWork': ['Night School of Languages'] if setup == 'm3-store-team-get' else [], 'teams': [{'id': 'org_1', 'name': ORG}, {'id': 'org_2', 'name': 'Night School of Languages'}] if setup == 'm3-store-team-get' else [], 'age': 18, 'version': 2, 'whatsNew': 'Rounds with a friend.', 'site': None if a['kind'] == 'mini-app' else 'tutorbridge.com', 'priceCountry': None if a['price'] is None else 'NG', 'running': True, 'offReason': None, 'pictures': [{'id': 'pho_1', 'width': 900, 'height': 1200}, {'id': 'pho_2', 'width': 1200, 'height': 900}],
                                         'install': have, 'has': bool(have), 'refundUntil': None, 'canReview': setup == 'm3-store-review', 'reviewList': [
                                             {'id': 'arv_1', 'stars': 5, 'words': 'Made practising Twi fun. My aunt noticed.', 'usedDays': 21, 'at': '2026-12-20T10:00:00.000Z', 'reply': 'Thank you! More Twi rounds are coming.', 'mine': False},
                                             {'id': 'arv_2', 'stars': 3, 'words': 'Good, but I’d like longer rounds.', 'usedDays': 4, 'at': '2026-12-18T10:00:00.000Z', 'reply': None, 'mine': False}]}}
    return 200, {'ok': True}


def service(i, category, title, line, person, price=None, days=None, verified=True):
    return {'id': f'wsv_{i}', 'code': f'w7m2p9q{i}', 'category': category, 'title': title, 'line': line, 'from': price, 'days': days, 'currency': 'USD', 'languages': ['en', 'yo', 'fr'], 'picture': None, 'person': person, 'verified': verified, 'mine': False}


SERVICES = [
    service(1, 'translation', 'Yoruba and English, both ways', 'I translate letters, menus, subtitles and small websites, and I explain what doesn’t travel well between the two.', AMA, 2000, 3),
    service(2, 'translation', 'Subtitles in five languages', 'English, French, Hausa, Igbo and Yoruba, timed to the picture.', LONG, 4500, 7),
    service(3, 'translation', 'Twi for your shop', 'Signs, labels and messages in Twi that sound like home.', KOFI, None, None, verified=False),
    service(4, 'translation', 'Family letters, read and written', 'I read letters to you and help you answer them in Igbo or English.', AMA, 1000, 2),
]


def stage(n, title, amount, **more):
    return {**{'id': f'wst_{n}', 'n': n, 'title': title, 'what': 'Three sketches on one page each, with a line about where each idea comes from.', 'amount': amount, 'days': 4, 'revisions': 2, 'revisionsLeft': 2, 'orderId': None, 'number': None, 'step': None, 'money': None,
               'dueAt': None, 'late': False, 'newDueAt': None, 'cancelAsked': None, 'reviewUntil': None, 'payable': False, 'deliveries': []}, **more}


def job(setup):
    setup = 'm3-work-late' if setup == 'm3-work-late-date' else setup
    who = {'m3-work-late': 'seller', 'm3-work-quote': 'seller'}.get(setup, 'buyer')
    files = [{'id': 'fil_1', 'name': 'Three first ideas for the bakery, with notes.pdf', 'bytes': 2400000, 'ext': 'pdf', 'check': 'harmful'}, {'id': 'fil_2', 'name': 'Ideas.zip', 'bytes': 18400000, 'ext': 'zip', 'check': 'none'}]
    done = {'orderId': 'ord_1', 'number': 'YS-7K2M9QXA', 'money': 'held'}
    first = {'m3-work-late': stage(1, 'First ideas', 5000, **done, step='in-progress', dueAt='2026-12-21T10:00:00.000Z', late=True, youGet=4350, newDueAt=None, cancelAsked=None),
             'm3-work-delivered': None, 'm3-work-changes': None}.get(setup, stage(1, 'First ideas', 5000, payable=True))
    if first is None:
        first = stage(1, 'First ideas', 5000, **done, step='delivered', reviewUntil='2026-12-30T10:00:00.000Z', revisionsLeft=1, deliveries=[
            {'id': 'wdl_1', 'n': 1, 'words': 'Three ideas. The second one is my favourite.', 'changes': 'Could the loaf be rounder?', 'at': '2026-12-20T10:00:00.000Z', 'files': files[:1]},
            {'id': 'wdl_2', 'n': 2, 'words': 'A rounder loaf, and all three again in the zip.', 'changes': None, 'at': '2026-12-22T10:00:00.000Z', 'files': files[1:]}])
    second = stage(2, 'Final files in every size for the sign and the bags', 7000, revisions=0, revisionsLeft=0, what='', **({'youGet': 6090} if who == 'seller' else {}))
    asked = setup == 'm3-work-quote'
    note = lambda i, by, words='', event=None: {'id': f'wnt_{i}', 'mine': by == who, 'by': by, 'event': event, 'words': words, 'at': f'2026-12-2{i % 4}T10:00:00.000Z'}
    return {'id': 'wjb_1', 'serviceId': 'wsv_1', 'title': 'Logos with a story behind them', 'category': 'design', 'brief': 'A logo for my bakery in Kigali: warm colours, a loaf in it, for the sign and the paper bags. We open in February.', 'wantedDays': 14, 'budget': 15000, 'currency': 'USD',
            'state': 'asked' if asked else 'quoted' if setup in ('m3-work-quoted', 'm3-work-typing', 'm3-work-words') else 'agreed', 'closedWhy': None, 'role': who, 'other': KOFI if who == 'seller' else LONG, 'quoteNote': None if asked else 'I can start on Monday, and I’ll show you the first idea early.', 'quoteUntil': '2026-12-30T10:00:00.000Z' if setup in ('m3-work-quoted', 'm3-work-typing', 'm3-work-words') else None,
            'at': '2026-12-19T10:00:00.000Z', 'briefFiles': [{'id': 'fil_3', 'name': 'The shop front.jpg', 'bytes': 840000, 'ext': 'jpg'}], 'drafts': [], 'closedToWords': False, 'stages': [] if asked else [first, second],
            'notes': [note(1, 'buyer', event='asked'), note(2, 'seller', 'Lovely. Is the loaf a real one you bake, or any loaf?'), note(3, 'buyer', 'A real one! I’ll add a picture of it from the shop.'), note(4, 'buyer', event='file')] + ([] if asked else [note(5, 'seller', event='quoted')])}


def work(setup, method, path, q):
    if setup == 'm3-work-offline':
        return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhWork can’t be reached right now. Try again in a moment.'}
    none = setup == 'm3-work-none'
    if path == '/v1/work':
        return 200, {'ok': True, 'items': [] if none else SERVICES, 'more': not none, 'yours': True, 'offers': True}
    if path == '/v1/work/jobs':
        row = lambda i, title, state, step=None, late=False, other=AMA, new=False, why=None: {'id': f'wjb_{i}', 'title': title, 'category': 'design', 'state': state, 'closedWhy': why, 'step': step, 'late': late, 'role': (q.get('as') or ['buyer'])[0], 'other': other, 'movedAt': '2026-12-22T10:00:00.000Z', 'isNew': new}
        return 200, {'ok': True, 'jobs': [] if none else [row(1, 'Logos with a story behind them', 'quoted', other=LONG, new=True), row(2, 'Subtitles in five languages', 'agreed', 'delivered', new=True), row(3, 'Twi for your shop', 'agreed', 'in-progress', late=True, other=KOFI), row(4, 'Family letters, read and written', 'done', 'received'), row(5, 'A jingle for the radio', 'closed', why='quote-ended', other=KOFI)]}
    if path.startswith('/v1/work/jobs/'):
        return 200, {'ok': True, 'job': job(setup)}
    if path == '/v1/work/offers':
        rules = setup != 'm3-work-rules'
        mine = lambda i, title, state, **more: {**{'id': f'wsv_m{i}', 'code': f'm7w2p9q{i}', 'category': 'design', 'title': title, 'about': 'I draw a logo from the meaning of your name, with three first ideas to choose from.', 'languages': ['en', 'yo'], 'from': 4000, 'days': 7, 'state': state, 'reason': None, 'takenDown': False, 'paused': False, 'hasLive': state == 'listed', 'missing': [], 'pictures': [{'id': 'pho_w1', 'status': 'shown', 'width': 900, 'height': 1200}, {'id': 'pho_w2', 'status': 'checking', 'width': 900, 'height': 1200}]}, **more}
        return 200, {'ok': True, 'seller': {'ageChecked': True, 'rulesRead': rules, 'asked': False, 'identity': rules, 'payout': False, 'approved': setup == 'm3-work-quote', 'paused': None, 'keepsPercent': 87}, 'services': [] if not rules else [
            mine(1, 'Logos with a story behind them', 'declined', reason='Say how many ideas people get.', missing=['languages']), mine(2, 'Posters for market days and festivals', 'listed'), mine(3, 'Wedding cards', 'waiting')]}
    m = re.match(r'^/v1/work/services/(wsv_\d)$', path)
    if m:
        s = next(x for x in SERVICES if x['id'] == m.group(1))
        return 200, {'ok': True, 'service': {**s, 'about': 'I translate letters, menus, subtitles and small websites, and I explain what doesn’t travel well between the two languages. You get the text ready to use, with my notes beside it.', 'shown': True, 'pictures': [{'id': f'pho_{n}', 'width': 900, 'height': 1200} for n in (1, 2, 3)], 'openJob': None}}
    return 200, {'ok': True}


AMARA = {'userId': 'usr_amara1', 'displayName': 'Amara Ngozi Adaeze Okafor', 'username': 'amara.ngozi', 'country': 'NG'}


def answer_person(setup, method, path):
    how = setup.replace('m3-person', '').strip('-')
    if path.startswith('/v1/profiles/'):
        if how == 'gone':
            return 404, {'ok': False, 'code': 'notFound', 'message': 'This profile isn’t here.'}
        p = {'ok': True, 'person': AMARA, 'self': False, 'private': False, 'closed': False, 'state': 'here', 'away': None, 'keepsUp': False, 'withYou': False, 'asked': False, 'asksYou': False, 'write': 'no', 'call': False, 'languages': ['en', 'ig', 'fr'], 'lists': True, 'collections': True, 'videos': True}
        p.update({
            'both': {'keepsUp': True, 'withYou': True, 'write': 'yes', 'call': True}, 'more': {'keepsUp': True, 'withYou': True, 'write': 'yes', 'call': True},
            'first': {'withYou': True, 'write': 'first'}, 'write': {'withYou': True, 'write': 'first'}, 'answer': {'keepsUp': True, 'write': 'answer'},
            'private': {'private': True, 'closed': True, 'videos': False, 'lists': False, 'collections': False, 'languages': [], 'person': {**AMARA, 'country': None}},
            'asks': {'asksYou': True}, 'self': {'self': True},
            'away': {'keepsUp': True, 'withYou': True, 'write': 'yes', 'state': 'away', 'away': {'until': '2027-01-08T17:00:00.000Z', 'reason': 'travelling'}},
        }.get(how, {}))
        return 200, p
    if path == '/v1/videos/sets':
        one = lambda n, t, wide: {'id': f'vid_p{n}', 'title': t, 'seconds': 42, 'format': 'glints', 'still': False, 'creator': AMARA, 'country': 'NG', 'hashtags': [], 'captions': None, 'comments': 'everyone'}
        return 200, {'ok': True, 'set': {'items': [one(1, 'Jollof on an open fire, the way my grandmother taught us in Enugu', False), one(2, 'Morning market in Onitsha', False), one(3, None, False), one(4, 'How we tie a gele in two minutes', False)]}}
    if path == '/v1/yarns':
        return 200, {'ok': True, 'yarns': [{'id': 'vid_y1'}]}
    if path.startswith('/v1/chat/with/') and method == 'GET':
        msgs = [{'id': 'msg_01JD3Z8K7Q2M4N5P6R7S8T9V0W', 'mine': False, 'at': '2026-12-28T10:00:00.000Z', 'words': 'Hello, I saw your video about the night market in Kumasi. May I ask you something about the stalls?', 'edited': False}] if how == 'answer' else []
        return 200, {'ok': True, 'person': AMARA, 'canWrite': how == 'answer', 'how': 'answer' if how == 'answer' else 'first', 'translates': False, 'more': False, 'messages': msgs}
    return None


def answer_modes(setup):
    asks = [{'person': AMARA, 'at': '2026-12-28T09:00:00.000Z'}, {'person': {'userId': 'usr_k1', 'displayName': 'Kwame Asante', 'username': 'kwame', 'country': 'GH'}, 'at': '2026-12-27T09:00:00.000Z'}] if setup.endswith('asks') else []
    week = {'from': 22, 'to': 7, 'days': ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']} if setup.endswith('week') else None
    away = setup.endswith('asks')
    return 200, {'ok': True, 'state': 'away' if away else 'here', 'asks': asks, 'reach': [AMARA] if away else [], 'mode': {'private': away, 'state': 'away' if away else 'here', 'until': '2027-01-08T17:00:00.000Z' if away else None, 'reason': 'travelling' if away else None, 'week': week, 'reach': [AMARA['userId']] if away else [], 'parts': {'country': 'everyone', 'languages': 'everyone', 'lists': 'keep-ups', 'collections': 'everyone'}}}


LIC = lambda c: {k: c[k] for k in ('id', 'category', 'picture', 'preview', 'title', 'seller')}


def licence(i, kind, c, **more):
    return {'id': f'lic_{i}', 'number': ['YL-7KQ4-M2XD', 'YL-3HNB-W8RT', 'YL-9CFA-J5VE'][i - 1], 'kind': kind, 'item': LIC(c), 'what': None, 'place': None, 'length': None, 'only': False, 'videos': False, 'at': '2026-12-20T10:00:00.000Z', 'until': None,
            'runs': True, 'shown': False, 'named': False, 'orderId': 'ord_1', **more}


WANTS = 'The song under a short film about fishermen on the lagoon, for festivals and then online.'


def licence_ask(i, state, role='asker', c=None, **more):
    return {'id': f'lca_{i}', 'role': role, 'item': LIC(c or CARDS[1]), 'other': LONG if role == 'maker' else KOFI, 'what': WANTS, 'place': 'several', 'length': '3y', 'only': False, 'videos': True, 'state': state, 'why': None, 'price': None, 'currency': 'USD',
            'gets': None, 'goodUntil': None, 'answerBy': '2027-01-04T10:00:00.000Z', 'licenceId': None, 'at': '2026-12-28T10:00:00.000Z', **more}


def answer_licences(setup, method, path):
    if path == '/v1/market/licensing':
        if setup == 'm3-lic-offline':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t be reached right now. Try again in a moment.'}
        own = setup == 'm3-lic-only'
        rows = [] if setup == 'm3-lic-none' else [{**LIC(c), 'price': None if own else p, 'currency': 'USD'} for c, p in ((CARDS[1], 999), (CARDS[4], 2499), (CARDS[3], 14900))]
        return 200, {'ok': True, 'groups': [] if not rows else ['music-audio', 'art-photos', 'design'], 'more': bool(rows) and not own, 'items': rows}
    if path == '/v1/market/licences':
        rows = [licence(1, 'commercial', CARDS[1], shown=setup == 'm3-lic-one', named=setup == 'm3-lic-one'), licence(2, 'own', CARDS[2], what=WANTS, place='several', length='3y', only=True, until='2029-12-20T10:00:00.000Z'), licence(3, 'personal', CARDS[3], runs=False)]
        return 200, {'ok': True, 'licences': rows}
    asks = [licence_ask(1, 'asked'), licence_ask(2, 'priced', price=45000, goodUntil='2027-01-05T10:00:00.000Z', c=CARDS[4], only=True), licence_ask(3, 'asked', 'maker', only=True), licence_ask(4, 'paid', licenceId='lic_2'), licence_ask(5, 'closed', why='maker-no', c=CARDS[2])]
    if path == '/v1/market/licence-asks':
        return 200, {'ok': True, 'asks': [asks[2], licence_ask(6, 'priced', 'maker', price=45000, gets=40500, goodUntil='2027-01-05T10:00:00.000Z')] if setup == 'm3-lic-side' else [a for a in asks if a['role'] == 'asker']}
    if path.startswith('/v1/market/licence-asks/'):
        return 200, {'ok': True, 'ask': next((a for a in asks if a['id'] == path.split('/')[4]), asks[0])}
    if path.endswith('/licence-asks'):
        return 200, {'ok': True, 'item': LIC(CARDS[1]), 'takes': True, 'sound': True, 'open': None}
    if path.endswith('/licensing'):
        return 200, {'ok': True, 'may': True, 'takes': True, 'only': {'until': '2029-12-20T10:00:00.000Z'} if setup == 'm3-lic-side' else None}
    return None


SPACE_NAME = 'Accra Weavers and Friends of Kente from Bonwire'
LONG_PERSON = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR'}


def space_decision(n, rule, why, outcome, limits, **more):
    return {'id': f'svi_{n}', 'rule': rule, 'what': 'space-post', 'why': why, 'decidedAt': '2026-12-02T09:00:00.000Z', 'outcome': outcome, 'limits': limits, 'counting': True, 'reversed': False, 'closing': False, 'appealUntil': '2099-01-01T00:00:00.000Z', 'next': {'days': 30, 'limits': ['approve', 'find', 'join', 'live'], 'closing': False}, **more}


def answer_space_status(setup, path):
    how = setup.replace('m3-spv-', '')
    until = '2098-12-16T09:00:00.000Z'
    off = [{'limit': x, 'until': until} for x in (['approve', 'find', 'join', 'live'] if how in ('desk', 'waiting') else ['find', 'join', 'live', 'write'] if how == 'member' else ['find', 'join', 'live'])]
    if path.endswith('/status'):
        if how == 'gone':
            return 404, {'ok': False, 'code': 'notFound', 'message': 'This isn’t available.'}
        three = space_decision(3, 'no-harassment', 'left', 'limit', ['find', 'join', 'live'], until=until, its='You people can’t even weave a straight line, go home')
        rows = [three, space_decision(2, 'no-spam', 'many', 'limit', ['find'], until='2026-12-01T09:00:00.000Z', appeal={'status': 'open'}), space_decision(1, 'stay-on-yuhshi', 'runner', 'warning', [], counting=False, reversed=True, appeal={'status': 'decided', 'outcome': 'overturned'})]
        if how == 'closed':
            rows = [space_decision(5, 'never-allowed', 'runner', 'removal', ['find', 'join', 'live', 'write'], next=None)]
        good = how in ('good', 'how')
        return 200, {'ok': True, 'space': {'id': 'spc_1', 'name': SPACE_NAME}, 'standing': 'good' if good else 'closed' if how == 'closed' else 'limited', 'count': 0 if good else len(rows), 'off': [] if good else off, 'canAppeal': True, 'decisions': [] if good else rows}
    if path.endswith('/moderation'):
        wait = [] if how == 'desk' else [{'kind': 'post', 'id': 'spp_w1', 'text': 'Does anyone know the name of the pattern with the small golden stool repeated in the middle?', 'author': LONG_PERSON}, {'kind': 'discussion', 'id': 'dsc_w1', 'text': 'Thread from Kumasi\nWhere do you buy yours?', 'author': LONG_PERSON}]
        return 200, {'ok': True, 'requests': [], 'waiting': wait, 'reported': [], 'messages': []}
    if path == '/v1/spaces/spc_1':
        runs, inside = how in ('desk', 'waiting'), how != 'door'
        can = {a: (runs or (inside and a in ('read', 'post', 'reply', 'chat'))) for a in ('read', 'post', 'reply', 'chat', 'library', 'events', 'rooms', 'moderate', 'channels', 'invite', 'manage', 'delete')}
        return 200, {'ok': True, 'space': {'id': 'spc_1', 'name': SPACE_NAME, 'about': 'For everyone who weaves kente or wants to learn.', 'type': 'culture', 'access': 'open', 'places': ['GH', 'TG'], 'languages': ['en', 'fr'], 'rules': [], 'kinId': None, 'createdAt': '2026-11-02T09:00:00.000Z', 'founder': LONG_PERSON, 'yourRole': 'founder' if runs else 'member' if inside else None, 'can': can, 'requested': False, 'invited': False, 'banned': False, 'notify': {'discussions': True, 'events': True} if inside else None, 'off': off if inside else [o for o in off if o['limit'] == 'join'], **({'warned': True} if runs else {})}}
    return None


def prepare_space_status(page, setup):
    see, tap = lambda t: page.get_by_test_id(t).first.wait_for(), lambda t: page.get_by_test_id(t).first.click()
    how = setup.replace('m3-spv-', '')
    if how == 'told':
        see('note-evt_t3')
        return page.wait_for_timeout(500)

    def section(name):
        tap('space-section-menu')
        see(f'space-section-{name}')
        page.wait_for_timeout(400)
        tap(f'space-section-{name}')

    if how in ('desk', 'waiting', 'member', 'door'):
        see('space-off-line')
        if how == 'door' and page.get_by_test_id('space-join').count():
            raise AssertionError('Join shows while nobody can join')
        if how == 'member':
            section('feed')
            see('space-post-spp_2')
        elif how != 'door':
            section('moderation')
            see('space-open-status')
        if how == 'waiting':
            tap('space-waiting-spp_w1')
            see('space-approve')
        return page.wait_for_timeout(500)
    see({'gone': 'space-status-problem', 'good': 'standing-good', 'how': 'standing-good', 'closed': 'standing-closed'}.get(how, 'standing-limited'))
    if how in ('one', 'appeal'):
        tap('space-decision-svi_3')
        see('space-next')
    if how == 'appeal':
        tap('space-appeal')
        page.get_by_test_id('space-appeal-note').fill('The person who wrote this is no longer a member. We hid it the same evening.')
    if how == 'how':
        tap('space-status-how')
        see('space-steps')
    page.wait_for_timeout(500)


def answer_told(path):
    """What members read when their YuhSpace closes, opens again, or had a name that isn't said."""
    if path != '/v1/notifications':
        return None
    one = lambda n, kind, name, unread: {'id': f'evt_t{n}', 'kind': kind, 'subject': f'svi_{n}:x', 'at': f'2026-12-02T0{9 - n}:00:00.000Z', 'unread': unread, 'others': 0, 'link': {'spaceId': 'spc_1', 'thing': {'target': 'space', 'id': 'spc_1', 'name': name}}, 'person': None, 'actions': [], 'why': None, 'remindAt': None}
    return 200, {'ok': True, 'unread': 2, 'gone': [], 'items': [one(1, 'space-open-again', SPACE_NAME, True), one(2, 'space-closed', SPACE_NAME, True), one(3, 'space-closed', None, False)]}


def answer(api, method, path, req):
    setup = getattr(api, 'setup', None) or ''
    if setup == 'm3-spv-told':
        said = answer_told(path)
        if said:
            return said
    if setup.startswith('m3-spv') and path.startswith('/v1/spaces/'):
        said = answer_space_status(setup, path)
        if said:
            return said
    if path.startswith('/v1/market/') and ('licen' in path):
        said = answer_licences(setup, method, path)
        if said:
            return said
    if setup.startswith('m3-person'):
        said = answer_person(setup, method, path)
        if said:
            return said
    if setup == 'group-people' and path == '/v1/go/people':
        # Someone unavailable among them: writing instead of ringing.
        return 200, {'ok': True, 'people': [{'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}, {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR', 'away': True}, {'userId': 'usr_go3', 'username': 'priya', 'displayName': 'Priya Nair', 'country': 'IN'}]}
    if setup == 'm3-mine-private' and path == '/v1/me/videos':
        mine = lambda i, title, was, now: {'id': 'vid_M' + i, 'format': 'glints', 'seconds': 41, 'aspect': 0.563, 'title': title, 'description': None, 'language': 'en', 'country': 'NG', 'creator': None, 'copies': {'main': {'bytes': 4200000, 'height': 720}, 'small': None}, 'comments': 'everyone', 'openToRequests': False, 'postedAt': '2026-12-20T10:00:00.000Z', 'visibility': now, **({'chosen': was} if was else {}), 'holdComments': False, 'status': 'posted', 'stage': None, 'translations': {}, 'hashtags': [], 'waiting': 0}
        return 200, {'ok': True, 'items': [mine('1', 'Akwaaba: how we welcome guests', 'everyone', 'connected'), mine('2', 'Our street on market day', None, 'only-me')]}
    if path == '/v1/me/profile-mode/goes-on' and setup.startswith('m3-modes'):
        return 200, {'ok': True, 'more': True, 'items': [
            {'kind': 'work', 'id': 'wjb_1', 'title': 'A logo and a shop sign for a family bakery in Kumasi', 'with': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'at': None},
            {'kind': 'order', 'id': 'ord_1', 'title': 'The night market of Onitsha', 'with': 'Kwame Asante', 'at': None},
            {'kind': 'lesson', 'id': 'tls_1', 'title': None, 'with': 'Priya Nair', 'at': '2027-01-04T17:00:00.000Z'},
            {'kind': 'event', 'id': 'evt_1', 'title': 'Tea with the world', 'with': None, 'at': '2027-01-08T17:00:00.000Z'}]}
    if path == '/v1/me/profile-mode' and setup.startswith('m3-modes'):
        return answer_modes(setup)
    if path.startswith('/v1/me/basic-phone') and setup.startswith('m3-basic'):
        if setup == 'm3-basic-offline':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t be reached right now. Try again in a moment.'}
        if path.endswith('/start'):
            return 202, {'ok': True, 'codeId': 'cod_1', 'last2': '46'}
        if path.endswith('/finish'):
            return 422, {'ok': False, 'code': 'invalid', 'field': 'phoneCode', 'message': 'That is easy to guess. Choose 6 other digits.'}
        locked = setup.endswith('locked')
        phone = {'last2': '46', 'country': 'NG', 'linkedAt': '2026-12-12T10:00:00.000Z', 'lang': 'en', 'wants': ['phrase', 'messages', 'events'], 'stopped': locked, 'locked': locked}
        ways = {'dial': {'number': '*384*98*2210#', 'cost': 'free'}, 'text': {'number': '20880', 'cost': 'usual'}, 'call': {'number': '+234 1 700 0000', 'cost': 'usual'}}
        return 200, {'ok': True, 'country': 'NG', 'ways': ways if setup != 'm3-basic' else {'dial': None, 'text': None, 'call': None}, 'languages': [{'code': 'en', 'name': 'English'}, {'code': 'ar', 'name': 'العربية'}], 'phone': phone if setup.endswith(('linked', 'locked')) else None}
    if path == '/v1/market/home':
        # Long titles and names, with and without a picture, Free, once, a licence and each month.
        return 200, {'ok': True, 'items': CARDS if setup.startswith('home-m3') else []}
    # Prices in the buyer's own money, in one with long numbers.
    if setup.startswith('m3') and path == '/v1/pay/rate':
        return 200, {'ok': True, 'currency': 'NGN', 'rate': 1523.4}
    m = re.match(r'^/v1/shop/(market|app|work)/[^/]+/on-site$', path)
    if m and setup.startswith('m3'):
        at = {'market': 'market', 'app': 'apps', 'work': 'work'}[m.group(1)]
        return 200, {'ok': True, 'on': True, 'link': f'https://yuhshi.com/{at}/the-night-market-of-onitsha-a-graphic-story-in-six-parts-k7fq2m9x'}
    if path.endswith('/translate') and '-words' in setup:
        say = lambda i, kind, **t: {'id': i, 'kind': kind, 'from': 'fr', 'texts': t, 'improved': False}
        return 200, {'ok': True, 'said': [say('lst_1', 'market-listings', about='Six short stories from one night at the Onitsha market, drawn stall by stall. Read it on any phone or e-reader.')] if '/market/' in path else [
            say('wjb_1-quote', 'messages', note='I can start on Monday, and I’ll show you the first idea early.'), say('wst_1', 'messages', title='First ideas', what='Three ideas on paper, with notes on where each one comes from.'),
            say('wnt_2', 'messages', words='Good morning! Is the loaf the kind you bake, or any loaf?')]}
    if path.startswith('/v1/work') and api.signed_in:
        return work(setup, method, path, parse_qs(urlparse(req.url).query))
    if path == '/v1/orgs' and setup.startswith('m3-store-team'):
        return 200, {'ok': True, 'orgs': [{'id': 'org_1', 'name': ORG, 'role': 'admin' if setup == 'm3-store-team-admin' else 'owner', 'asked': False, 'owner': None}]}
    if path.startswith('/v1/store') and api.signed_in:
        return store(setup, method, path, parse_qs(urlparse(req.url).query))
    if setup == 'm3-item-pay' and path == '/v1/pay/price':
        return 200, {'ok': True, 'owned': False, 'kind': 'listing', 'id': 'lst_4:personal', 'title': 'Sahel Display', 'amountMinor': 2283600, 'currency': 'NGN', 'usdMinor': 1499, 'open': True, 'test': True, 'missing': []}
    if setup == 'm3-lists' and re.match(r'^/v1/(me|people/[^/]+)/lists', path):
        own = {'id': 'svl_1', 'kind': 'own', 'name': 'Recipes for the family weekend', 'visibility': 'public', 'count': 0, 'cover': None, 'sort': 'newest', 'things': 3}
        lists = [{'id': k, 'kind': k, 'name': None, 'visibility': 'private', 'count': n, 'cover': None, 'sort': 'newest', 'things': t} for k, n, t in (('later', 2, 1), ('favourites', 4, 0))] + [own]
        if path.endswith('/lists'):
            return 200, {'ok': True, 'lists': lists, 'holding': []}
        return 200, {'ok': True, 'list': {'link': 'https://yuhshi.com/@adaeze.makes/lists/k7m2p9q4', 'sort': 'newest'}, 'items': [], 'unavailable': [], 'things': [{'id': c['id'], 'title': c['title'], 'category': c['category'], 'seller': c['seller']} for c in CARDS[:3]]}
    if not path.startswith('/v1/market') or not api.signed_in:
        return None
    q = parse_qs(urlparse(req.url).query)
    if setup == 'm3-offline':
        return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhMarket can’t be reached right now. Try again in a moment.'}
    if re.search(r'/pictures/', path):
        return 404, {'ok': False, 'code': 'notFound', 'message': 'There is nothing here.'}
    if path == '/v1/market':
        if setup == 'm3-empty':
            return 200, {'ok': True, 'items': [], 'more': False, 'elsewhere': None}
        words = (q.get('q') or [''])[0].lower()
        items = [c for c in CARDS if not words or words in c['title'].lower()]
        if (q.get('group') or ['all'])[0] == 'culture':
            items = [CARDS[6]]
        return 200, {'ok': True, 'items': items, 'more': not words and len(items) > 3, 'elsewhere': 'YuhEvents' if words == 'tickets' else None}
    m = re.match(r'^/v1/market/items/(lst_\d)$', path)
    if m:
        c = next(x for x in CARDS if x['id'] == m.group(1))
        held = {'has': True, 'held': ['personal'], 'asks': True} if setup == 'm3-lic-wider' else {}
        more = {'clip': {'kind': 'audio', 'seconds': 30, 'width': None, 'height': None}, 'pictures': []} if c['preview'] == 'audio' else {'sample': 'Aa Bb Cc 123 Ẹ káàárọ̀'} if c['preview'] == 'sample' else {}
        return 200, {'ok': True, 'item': item(c, **more, **held)}
    if path == '/v1/market/library':
        return 200, {'ok': True, 'items': [] if setup == 'm3-empty' else [
            {**CARDS[2], 'way': 'once', 'gotAt': '2026-12-20T10:00:00.000Z', 'until': None, 'orderId': 'ord_1', 'files': [{'id': 'fil_9', 'name': 'The night market of Onitsha, parts one to six.epub', 'bytes': 24000000, 'ext': 'epub', 'check': 'harmful'}], 'whatsNew': {'note': 'Part six is here.', 'at': '2026-12-22T10:00:00.000Z'}},
            {**CARDS[5], 'way': 'monthly', 'gotAt': '2026-12-01T10:00:00.000Z', 'until': '2026-12-31T10:00:00.000Z', 'orderId': None, 'files': [{'id': 'fil_8', 'name': 'December.mp3', 'bytes': 9100000, 'ext': 'mp3', 'check': 'none'}], 'whatsNew': None}]}
    if path == '/v1/market/saved':
        return 200, {'ok': True, 'items': CARDS[:3]}
    problem = {'kind': 'not-as-described', 'note': 'Parts four and five are the same file.', 'at': '2026-12-21T10:00:00.000Z', 'fixBy': '2026-12-24T10:00:00.000Z', 'answer': 'Sorry! Part five is fixed in the new version.', 'decision': None, 'decisionNote': None, 'appealed': False, 'canAppeal': False}
    disputed = order(step='in-dispute', reviewUntil=None, problem=problem, steps=[{'step': s, 'at': '2026-12-20T10:00:00.000Z'} for s in ('placed', 'paid', 'delivered', 'in-dispute')])
    if path == '/v1/market/orders':
        return 200, {'ok': True, 'orders': [order(), {**disputed, 'id': 'ord_2', 'number': 'YS-Q4RT8WZN'}] if 'as' not in q else [order(id='ord_3', role='seller', sellerGets=449)]}
    if path.startswith('/v1/market/orders/'):
        return 200, {'ok': True, 'order': disputed if setup == 'm3-order-problem' else order()}
    if path == '/v1/market/selling':
        rules = setup != 'm3-rules'
        return 200, {'ok': True, 'seller': {'ageChecked': True, 'rulesRead': rules, 'asked': False, 'identity': False, 'payout': False, 'approved': False, 'paused': None}, 'listings': [] if not rules else [
            listing(1, 'Jollof, 12 ways', 'draft', reason=None, missing=['culture', 'preview']), listing(2, 'The night market of Onitsha: a graphic story in six parts', 'listed'), listing(3, 'Sahel Display', 'declined', reason='The sample shows only capitals.'), listing(4, 'Clean pitch slides', 'waiting')]}
    return 200, {'ok': True}


PICTURE = None


def picture():
    """A made-up recipe page (no network in the checks): a card with a warm dish and lines of words."""
    global PICTURE
    if PICTURE is None:
        import struct
        import zlib
        w, h = 300, 400
        rows = bytearray()
        for y in range(h):
            rows.append(0)
            for x in range(w):
                inside = (x - 150) ** 2 + (y - 130) ** 2
                line = 250 < y < 370 and y % 20 < 8 and 40 < x < (260 if y % 40 < 20 else 210)
                rows += bytes((214, 90, 40) if inside < 70 ** 2 else (250, 246, 238) if inside < 88 ** 2 else (92, 74, 60) if line else (244, 214, 160))
        chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
        PICTURE = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(rows))) + chunk(b'IEND', b'')
    return PICTURE


def prepare_store(page, setup):
    page.route('**/v1/store/**/pictures/**', lambda route: route.fulfill(status=200, content_type='image/png', body=picture()))
    tap = lambda tid: page.get_by_test_id(tid).first.click()
    see = lambda tid: page.get_by_test_id(tid).first.wait_for()
    if urlparse(page.url).path.rstrip('/').endswith('/market'):
        tap('market-tab-apps')
        see({'m3-store-empty': 'store-empty', 'm3-store-offline': 'store-problem'}.get(setup, 'store-items'))
        if setup == 'm3-store-search':
            page.get_by_test_id('market-query').fill('phrase')
            page.wait_for_timeout(500)
            see('store-items')
        elif setup in ('m3-store-app', 'm3-store-app-priced', 'm3-store-ask', 'm3-store-review', 'm3-store-run'):
            tap('store-app-app_2' if setup == 'm3-store-app-priced' else 'store-app-app_1')
            see('store-facts')
            if setup == 'm3-store-ask':
                tap('store-open')
                see('store-uses-never')
                page.wait_for_timeout(300)
                tap('store-use-languages')
            elif setup == 'm3-store-review':
                tap('store-review')
                see('store-review-stars')
            elif setup == 'm3-store-run':
                # Lost connection: what the screen says. A running app is looked at by checks/m3_frame.py, because the
                # checks' own set-up writes to localStorage in every frame, which a sealed frame refuses.
                page.route('**/v1/store/apps/app_1', lambda route: route.fulfill(status=503, json={'ok': False, 'code': 'unavailable', 'message': 'YuhStore can’t be reached right now. Try again in a moment.'}))
                tap('store-open')
                see('store-run-problem')
    elif setup in ('m3-store-team-app', 'm3-store-team-admin'):
        tap('team-app-app_2')
        see('team-app-places')
        page.wait_for_timeout(300)
    elif setup == 'm3-store-remove':
        tap('store-remove-app_1')
        see('store-remove-yes-app_1')
    elif setup.startswith('m3-store-edit'):
        tap('store-made-app_m2' if setup.endswith(('connected', 'secret')) else 'store-made-app_m1')
        see('store-edit-name')
        if setup.endswith('secret'):
            tap('store-edit-secret-make')
            see('store-edit-secret-shown')
            tap('store-edit-secret-copy')
            see('store-edit-secret-copy-said')
            page.evaluate("document.querySelector('[data-testid=store-edit-secret]').scrollIntoView({ block: 'center' })")
    page.wait_for_timeout(400)


def prepare_work(page, setup):
    page.route('**/v1/work/**/pictures/**', lambda route: route.fulfill(status=200, content_type='image/png', body=picture()))
    tap = lambda tid: page.get_by_test_id(tid).first.click()
    see = lambda tid: page.get_by_test_id(tid).first.wait_for()
    where = urlparse(page.url).path.rstrip('/')
    if where == '/work':
        see({'m3-work-none': 'work-empty', 'm3-work-offline': 'work-problem'}.get(setup, 'work-items'))
        if setup == 'm3-work-service':
            tap('work-view-wsv_1')
            see('work-about')
        elif setup == 'm3-work-ask':
            tap('work-ask-wsv_2')
            page.get_by_test_id('work-ask-brief').fill('Subtitles for a twelve-minute film about my grandmother’s kitchen.')
    elif where == '/work/mine':
        see('work-mine-none' if setup == 'm3-work-none' else 'work-job-wjb_1')
        if setup not in ('m3-work', 'm3-work-none'):
            tap('work-job-wjb_1')
            see('work-state')
            if setup == 'm3-work-late-date':
                tap('work-date')
                tap('work-act-day-menu')
                see('work-act-day-next')
            elif setup == 'm3-work-changes':
                tap('work-changes')
                see('work-act-words')
            elif setup == 'm3-work-quote':
                tap('work-quote-go')
                see('work-q-0-price')
                tap('work-q-add')
                page.get_by_test_id('work-q-0-title').fill('First ideas')
                page.get_by_test_id('work-q-0-price').fill('50')
                page.get_by_test_id('work-q-1-price').fill('70')
            elif setup == 'm3-work-typing':
                page.get_by_test_id('work-talk-bar').first.click()
                page.keyboard.type('Could you show me the second idea in blue?')
    elif setup == 'm3-work-edit':
        tap('work-mine-wsv_m1')
        see('work-edit-title')
    page.wait_for_timeout(500)


def prepare_call(page, setup):
    see = lambda tid: page.get_by_test_id(tid).first.wait_for()
    page.route('**/v1/store/**/pictures/**', lambda route: route.fulfill(status=200, content_type='image/png', body=picture()))
    if setup in ('group-m3-together-line', 'group-m3-together-needs'):
        see('app-together')
        return page.wait_for_timeout(500)
    if setup.startswith('group-m3-together'):
        # The page of the app itself is looked at by m3_frame.py; here an empty one that says it is there.
        # The checks' own set-up writes to localStorage in every frame, which a sealed one refuses: only for this picture the
        # frame has no seal. m3_frame.py tries the seal itself.
        page.evaluate("(() => { const set = Element.prototype.setAttribute; HTMLIFrameElement.prototype.setAttribute = function (k, v) { if (k !== 'sandbox') set.call(this, k, v); }; })()")
        page.route('**/v1/store/apps/*/run', lambda route: route.fulfill(status=200, content_type='text/html', body='<p style="font:18px system-ui;padding:20px">What does “Medaase” mean?</p><script>parent.postMessage({yuhshi:1,here:1},"*")</script>'))
    # On small screens and large text the button sits in More (rule 63).
    if page.get_by_test_id('group-apps').count() == 0:
        page.get_by_test_id('group-more').click()
    page.get_by_test_id('group-apps').click()
    if setup == 'group-m3-together-joined':
        see('call-app-together')
    else:
        see('call-apps-none' if setup == 'group-m3-none' else 'store-app-app_1')
    if setup == 'group-m3-ask':
        page.get_by_test_id('store-app-app_1').click()
        see('store-uses-never')
    if setup.startswith('group-m3-together'):
        if setup.endswith('-ask'):
            page.get_by_test_id('store-app-app_1').click()
        page.get_by_test_id('call-app-together').click()
        see('call-app-together-how')
    if setup == 'group-m3-app':
        # Lost connection, as in m3-store-run: a running app is looked at by m3_frame.py.
        page.route('**/v1/store/apps/app_1', lambda route: route.fulfill(status=503, json={'ok': False, 'code': 'unavailable', 'message': 'YuhStore can’t be reached right now. Try again in a moment.'}))
        page.get_by_test_id('store-app-app_1').click()
        see('store-run-problem')
    page.wait_for_timeout(500)


def prepare_person(page, setup):
    see = lambda tid: page.get_by_test_id(tid).first.wait_for()
    see('person-missing' if setup.endswith('gone') else 'person-self' if setup.endswith('self') else 'person-actions')
    if setup in ('m3-person', 'm3-person-both'):
        see('person-video-vid_p1')
    if setup.endswith('more'):
        page.get_by_test_id('person-more').click()
        see('person-more-sheet')
    if setup.endswith(('write', 'answer')):
        # The chat's own answers belong to m1.py; here one with a first message.
        page.route(re.compile(r'/v1/chat/with/usr_amara1(\?|$)'), lambda route: route.fulfill(status=200, content_type='application/json', body=json.dumps(answer_person(setup, 'GET', '/v1/chat/with/usr_amara1')[1])))
        page.get_by_test_id('person-write').click()
        see('chat-first-line' if setup.endswith('write') else 'chat-first-ask')
    page.wait_for_timeout(400)


def prepare_modes(page, setup):
    tap = lambda tid: page.get_by_test_id(tid).first.click()
    page.get_by_test_id('pmode-now').wait_for()
    if setup.endswith('private'):
        tap('pmode-who-private')
        tap('pmode-apply')
        page.get_by_test_id('pmode-apply-needs-attention').wait_for()
    if setup.endswith(('-away', '-day')):
        tap('pmode-state-away')
        if setup.endswith('-day'):
            page.get_by_test_id('pmode-length-menu').click()
            tap('pmode-length-day')
        tap('pmode-apply')
        page.get_by_test_id('pmode-length-error' if setup.endswith('-away') else 'pmode-apply-needs').wait_for()
    if setup.endswith('-hide'):
        tap('pmode-state-hidden')
        page.get_by_test_id('pmode-goes-on').scroll_into_view_if_needed()
    if setup.endswith('week'):
        page.get_by_test_id('pmode-day-sunday').scroll_into_view_if_needed()
    page.wait_for_timeout(400)


def prepare_licences(page, setup):
    tap = lambda tid: page.get_by_test_id(tid).first.click()
    see = lambda tid: page.get_by_test_id(tid).first.wait_for()
    page.route('**/v1/market/items/*/pictures/**', lambda route: route.fulfill(status=200, content_type='image/png', body=picture()))
    if setup in ('m3-lic', 'm3-lic-only', 'm3-lic-none', 'm3-lic-offline'):
        see({'m3-lic-none': 'licence-none', 'm3-lic-offline': 'licence-problem'}.get(setup, 'licence-items'))
        if setup == 'm3-lic-only':
            tap('licence-use-only')
            page.wait_for_timeout(500)
    if setup == 'm3-lic-wider':
        tap('market-item-lst_4')
        see('market-ways')
        page.get_by_test_id('market-ask-licence').scroll_into_view_if_needed()
    if setup == 'm3-lic-mine':
        tap('market-library-tab-licences')
        see('licence-lic_1')
    if setup in ('m3-lic-one', 'm3-lic-own'):
        see('licence-paper')
        if setup == 'm3-lic-one':
            page.get_by_test_id('licence-see').scroll_into_view_if_needed()
    if setup == 'm3-lic-ask':
        see('licence-send')
        tap('licence-send')
        see('licence-what-error')
    if setup in ('m3-lic-waiting', 'm3-lic-priced', 'm3-lic-paid', 'm3-lic-maker'):
        see('licence-asked')
        if setup == 'm3-lic-maker':
            page.get_by_test_id('licence-price').fill('450')
    if setup == 'm3-lic-side':
        tap('market-listing-lst_m2')
        see('licence-side')
        page.get_by_test_id('licence-side').scroll_into_view_if_needed()
    page.wait_for_timeout(500)


def prepare_kind(page, setup):
    """Kind Words: the chat's own answers belong to m1.py; here the same chat with hurtful words in it."""
    from . import m1
    tap = lambda tid: page.get_by_test_id(tid).first.click()
    see = lambda tid: page.get_by_test_id(tid).first.wait_for()
    give = lambda data: (lambda route: route.fulfill(status=200, content_type='application/json', body=json.dumps(data)))
    who = m1.KWAME['userId']
    now = page.evaluate('Date.now()')
    at = lambda minutes: page.evaluate(f'new Date({now} - {minutes} * 60000).toISOString()')
    said = lambda n, mine, minutes, words, **more: {'id': m1.MSG(n), 'mine': mine, 'at': at(minutes), 'words': words, **more}
    if setup == 'm3-kind-choices':
        page.get_by_test_id('kind-choices').scroll_into_view_if_needed()
        return page.wait_for_timeout(300)
    if setup == 'm3-kind-support':
        tap('support-case-sup_2')
        see('support-words')
        page.get_by_test_id('support-words').fill('You are useless, fix my payment now')
        tap('support-send')
        see('support-kind')
        return page.wait_for_timeout(400)
    reader = setup in ('m3-kind-covered', 'm3-kind-list')
    msgs = [said(1, True, 9, 'Sorry, I can’t come to the market on Friday.')]
    msgs += [said(2, False, 8, 'You idiot, you promised me!'), said(3, False, 7, 'You are so pathetic'), said(4, False, 6, 'I know where you live')] if reader else [said(2, False, 8, 'Again? You said that last week too.')]
    if setup == 'm3-kind-paused':
        msgs.append(said(5, True, 1, 'You idiot, leave me alone', sign='received', canRemove=True))
    page.route(re.compile(rf'/v1/chat/with/{who}(\\?|$)'), give({'ok': True, 'person': m1.KWAME, 'canWrite': True, 'translates': False, 'more': False, 'messages': msgs}))
    page.route('**/v1/chat/with/*/now', give({'ok': True, 'doing': None, 'newest': msgs[-1]['id'], 'sign': None}))
    page.route('**/v1/chat/with/*/kind', give({'ok': True, 'fine': False, 'theirs': False, 'warned': page.evaluate(f'new Date({now} + 5 * 86400000).toISOString()') if setup == 'm3-kind-warned' else None}))
    if setup == 'm3-kind-list':
        page.route('**/v1/chat/list', give({'ok': True, 'unread': True, 'chats': [{'person': m1.KWAME, 'unread': True, 'last': {'id': m1.MSG(3), 'mine': False, 'at': at(7), 'removed': False, 'words': 'You are so pathetic', 'what': 'words'}}]}))
        page.reload()
        see('chat-new')
        return page.wait_for_timeout(400)
    tap(f'chat-row-{who}')
    if reader:
        see('chat-care')
        return page.wait_for_timeout(600)
    if setup == 'm3-kind-person':
        tap('chat-person-more')
        see('chat-person-fine')
        return page.wait_for_timeout(400)
    times = {'m3-kind-ask': 0, 'm3-kind-pauses': 2, 'm3-kind-paused': 0, 'm3-kind-warned': 0, 'm3-kind-steps': 0}[setup]
    see('chat-words')
    for n in range(times):
        page.get_by_test_id('chat-words').fill('You idiot')
        tap('chat-send')
        tap('chat-kind-send')
        page.wait_for_timeout(200)
    # A threat pauses at once.
    page.get_by_test_id('chat-words').fill('I will find you and hurt you' if setup == 'm3-kind-paused' else 'You are such an idiot, you never listen')
    tap('chat-send')
    see('chat-kind')
    if setup == 'm3-kind-paused':
        tap('chat-kind-send')
        see('chat-paused')
    if setup == 'm3-kind-steps':
        tap('chat-kind-what')
        see('kind-sheet')
    page.wait_for_timeout(500)


AT = '2026-12-02T10:00:00.000Z'
def decision(n, outcome, rule, what, **more):
    return {'id': f'dcs_{n}', 'outcome': outcome, 'words': '', 'rule': rule, 'decidedAt': AT, 'appealUntil': '2099-01-01T00:00:00.000Z', 'track': 'community', 'counting': True, 'what': what, 'taken': True, 'seen': True, 'closing': False, 'reversed': False, 'learned': False, 'lesson': False, **more}
NEXT = {'outcome': 'limit', 'days': 7, 'limits': ['comments'], 'closing': False}
WARNING = decision(1, 'warning', 'no-harassment', 'comment', number=1, its='You’re an idiot if you think that is how jollof is made in Accra', until='2099-12-09T10:00:00.000Z', next={**NEXT, 'days': 1})
STATUS = {'ok': True, 'standing': 'limited', 'limit': None, 'counts': {'community': 3, 'selling': 1},
    'off': [{'feature': 'ads', 'until': '2099-12-20T10:00:00.000Z', 'org': 'Amara Ngozi Foods and Kitchen of Enugu', 'decisionId': 'dcs_5'}, {'feature': 'comments', 'until': '2099-12-05T10:00:00.000Z', 'decisionId': 'dcs_3'}, {'feature': 'live', 'until': '2099-12-09T10:00:00.000Z', 'decisionId': 'dcs_3'}, {'feature': 'messages', 'until': '2099-12-09T10:00:00.000Z', 'decisionId': 'dcs_3'}],
    'decisions': [
        decision(3, 'limit', 'no-threats', 'comment', number=3, limits=['comments'], until='2099-12-05T10:00:00.000Z', more={'limits': ['live', 'messages'], 'until': '2099-12-09T10:00:00.000Z'}, next=NEXT),
        decision(5, 'limit', 'fair-work', 'ad', track='ads', number=2, limits=['ads'], until='2099-12-20T10:00:00.000Z', org='Amara Ngozi Foods and Kitchen of Enugu', next={**NEXT, 'limits': ['ads']}),
        decision(4, 'warning', 'fair-work', 'market-item', track='selling', number=1, next={**NEXT, 'limits': ['selling']}, appeal={'status': 'open'}),
        decision(2, 'content-removed', 'no-spam', 'kin-post', counting=False, reversed=True, appeal={'status': 'decided', 'outcome': 'overturned'}),
    ]}


def prepare_vio_kin(page):
    """Words anyone can read (Kind Words): covered, held, and one's own as its writer sees them. YuhKin's answers are m4.py's."""
    from . import m4

    def answer(route):
        u = urlparse(route.request.url)
        status, data = m4.kin_answer('m4-kin-feed', route.request.method, u.path, parse_qs(u.query))
        if u.path.endswith('/posts') and route.request.method == 'GET':
            words = [('You are such an idiot, everyone in Kumasi knows it', {'rule': 'B1', 'level': 2, 'state': 'may'}), ('', {'rule': 'T1', 'level': 3, 'state': 'held'}), None, ('You people are all pathetic liars', {'rule': 'B1', 'level': 2, 'state': 'may'})]
            for p, w in zip(data['posts'], words):
                if w:
                    p.update(body=w[0], kindWords=w[1], replies=0)
        route.fulfill(status=status, content_type='application/json', body=json.dumps(data))

    page.route(re.compile(r'/v1/kin(/|$)'), answer)
    page.reload()
    page.get_by_test_id('interest-music').first.click()
    page.get_by_test_id('kin-covered-kpo_1').first.wait_for()
    page.get_by_test_id('kin-covered-kpo_4-mine').first.scroll_into_view_if_needed()
    page.wait_for_timeout(500)


def prepare_vio(page, setup):
    give = lambda data, status=200: (lambda route: route.fulfill(status=status, content_type='application/json', body=json.dumps(data)))
    tap = lambda t: page.get_by_test_id(t).first.click()
    see = lambda t: page.get_by_test_id(t).first.wait_for(timeout=15000)
    fresh = lambda d, standing: {'ok': True, 'standing': standing, 'limit': None, 'counts': {'community': 1}, 'off': [], 'decisions': [{**d, 'seen': False}]}
    good = {'ok': True, 'standing': 'good', 'limit': None, 'counts': {}, 'off': [], 'decisions': []}
    pause = decision(9, 'suspension', 'never-allowed', 'post', number=1, until='2099-12-31T10:00:00.000Z', closing=True)
    data = {'m3-vio-window': fresh(WARNING, 'warned'), 'm3-vio-appeal': fresh(WARNING, 'warned'), 'm3-vio-paused': {**fresh(pause, 'paused'), 'limit': {'outcome': 'suspension', 'until': '2099-12-31T10:00:00.000Z'}},
            'm3-vio-good': good, 'm3-vio-how': good, 'm3-vio-rules': good, 'm3-vio-kin': good, 'm3-vio-lesson': {**good, 'standing': 'warned', 'counts': {'community': 1}, 'decisions': [{**WARNING, 'lesson': True}]}}.get(setup, STATUS)
    page.route('**/v1/me/decisions', give(data))
    page.route('**/v1/me/decisions/*/seen', give({'ok': True}))
    if setup == 'm3-vio-kin':
        return prepare_vio_kin(page)
    if setup == 'm3-vio-offline':
        page.unroute('**/v1/me/decisions')
        page.route('**/v1/me/decisions', give({'ok': False, 'code': 'internal', 'message': 'Something went wrong on our side.'}, 500))
    page.reload()
    if setup in ('m3-vio-window', 'm3-vio-paused', 'm3-vio-appeal'):
        see('violation-window')
        if setup == 'm3-vio-appeal':
            tap('violation-disagree')
            see('appeal-note-dcs_1')
        return page.wait_for_timeout(500)
    if setup == 'm3-vio-chat-off':
        page.locator('[data-testid^="chat-row-"]').first.click()
        see('chat-off')
        return page.wait_for_timeout(400)
    see('decisions')
    page.wait_for_timeout(500)
    if setup == 'm3-vio-one':
        tap('decision-dcs_3')
        see('decision-sheet')
    if setup == 'm3-vio-lesson':
        tap('decision-dcs_1')
        tap('decision-lesson')
        see('lesson')
    if setup == 'm3-vio-how':
        tap('open-how')
        see('how-sheet')
    if setup == 'm3-vio-rules':
        tap('open-rules')
        see('rules-sheet')
    page.wait_for_timeout(500)


def prepare(page, setup):
    if (setup or '').startswith('m3-spv'):
        return prepare_space_status(page, setup)
    if (setup or '').startswith('m3-vio'):
        return prepare_vio(page, setup)
    if (setup or '').startswith('m3-kind'):
        return prepare_kind(page, setup)
    if setup.startswith('m3-lic'):
        return prepare_licences(page, setup)
    if setup.startswith('m3-person'):
        return prepare_person(page, setup)
    if setup.startswith('m3-modes'):
        return prepare_modes(page, setup)
    if setup == 'm3-mine-private':
        page.get_by_test_id('mine-manage-vid_M1').wait_for()
        return page.wait_for_timeout(400)
    if setup == 'm3-needs-new':
        page.get_by_test_id('market-new').click()
        page.get_by_test_id('market-edit-send').click()
        # Only the category is missing, so its own box says it (rule "before-sending").
        page.get_by_test_id('market-edit-category-error').wait_for()
        page.get_by_test_id('market-edit-category-error').scroll_into_view_if_needed()
        return page.wait_for_timeout(400)
    if setup == 'm3-needs-work':
        page.get_by_test_id('work-ask-wsv_1').first.click()
        page.get_by_test_id('work-ask-send').click()
        page.get_by_test_id('work-ask-brief-error').wait_for()
        return page.wait_for_timeout(400)
    if setup.startswith('m3-basic'):
        page.get_by_test_id({'m3-basic-linked': 'basic-texts', 'm3-basic-locked': 'basic-stopped', 'm3-basic-offline': 'basic-problem'}.get(setup, 'basic-number')).wait_for()
        if setup == 'm3-basic-code':
            page.get_by_test_id('basic-number').fill('+234 803 123 4546')
            page.get_by_test_id('basic-send').click()
            page.get_by_test_id('basic-code').fill('402917')
            page.get_by_test_id('basic-phone-code').fill('123456')
            page.get_by_test_id('basic-finish').click()
            page.get_by_text(re.compile('easy to guess')).first.wait_for()
        if setup == 'm3-basic-linked':
            page.get_by_test_id('basic-unlink').click()
            page.get_by_test_id('basic-unlink-yes').wait_for()
        return page.wait_for_timeout(400)
    if setup.startswith('group-m3'):
        return prepare_call(page, setup)
    if setup.startswith('home-m3'):
        page.route('**/v1/market/items/*/pictures/**', lambda route: route.fulfill(status=200, content_type='image/png', body=picture()))
        page.reload()
        page.get_by_test_id('home-yuhmarket').wait_for()
        page.wait_for_timeout(500)
        page.evaluate("(() => { const s = document.querySelector('[data-testid=home-scroll]'), r = document.querySelector('[data-testid=home-yuhmarket]'); s.scrollTop += r.getBoundingClientRect().top - 150; })()")
        page.wait_for_timeout(500)
        if setup.endswith('-why'):
            page.locator('[data-testid^="home-market-lst"]').first.click(delay=900)
            page.get_by_test_id('home-market-hide').wait_for()
        return page.wait_for_timeout(400)
    if setup == 'm3-home-off':
        page.route('**/v1/market/items/*/pictures/**', lambda route: route.fulfill(status=200, content_type='image/png', body=picture()))
        # After the checks' own set-up, which writes the settings afresh on every load.
        page.add_init_script("try { localStorage.setItem('yuh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('yuh_prefs') || '{}'), homeMarket: false })) } catch {}")
        page.reload()
        page.get_by_test_id('market-home-show').scroll_into_view_if_needed()
        return page.wait_for_timeout(400)
    if setup.startswith('m3-work'):
        return prepare_work(page, setup)
    if setup.startswith('m3-store'):
        return prepare_store(page, setup)
    if setup != 'm3-offline':
        page.route('**/v1/market/items/*/pictures/**', lambda route: route.fulfill(status=200, content_type='image/png', body=picture()))
        page.reload()
    tap = lambda tid: page.get_by_test_id(tid).first.click()
    if setup in ('m3-order', 'm3-order-problem', 'm3-orders'):
        tap('market-library-tab-orders')
        page.get_by_test_id('market-order-ord_1').wait_for()
        if setup != 'm3-orders':
            tap('market-order-ord_1')
            page.get_by_test_id('market-order-line').wait_for()
        if setup == 'm3-order':
            tap('market-report-problem')
            page.get_by_test_id('market-problem-kind').scroll_into_view_if_needed()
    elif setup == 'm3-group':
        page.get_by_test_id('market-items').wait_for()
        tap('market-tab-culture')
        page.get_by_test_id('market-category-craft-patterns').wait_for()
    elif setup in ('m3-search', 'm3-elsewhere'):
        page.get_by_test_id('market-query').fill('the night' if setup == 'm3-search' else 'tickets')
        page.get_by_test_id('market-items' if setup == 'm3-search' else 'market-elsewhere').wait_for()
        page.wait_for_timeout(400)
    elif setup == 'm3-lists':
        tap('profile-lists-settings-2')
        page.get_by_test_id('list-things').wait_for()
    elif setup.startswith('m3-item'):
        which = {'m3-item-pay': 'lst_4', 'm3-item-month': 'lst_6', 'm3-item-licence': 'lst_4', 'm3-item-sound': 'lst_2', 'm3-item-zoom': 'lst_3'}.get(setup, 'lst_1')
        tap(f'market-item-{which}')
        page.get_by_test_id('market-facts').wait_for()
        if setup.startswith('m3-item-words'):
            page.get_by_test_id('shop-translated-lst_1').wait_for()
            if setup.endswith('rate'):
                page.get_by_test_id('shop-translated-lst_1-rate').click()
                page.get_by_test_id('translation-sheet').wait_for()
                page.wait_for_timeout(300)
        if setup == 'm3-item-zoom':
            tap('market-zoom')
            page.get_by_test_id('market-view-zoomed').wait_for(state='attached')
        if setup == 'm3-item-pay':
            tap('market-buy')
            page.get_by_test_id('pay-price').wait_for()
        if setup == 'm3-item-save':
            tap('market-save')
            page.wait_for_timeout(300)
            if not page.get_by_test_id('market-save-note').count():
                page.wait_for_timeout(200)
                tap('market-save')
            page.get_by_test_id('market-save-note').wait_for()
    elif setup in ('m3-edit', 'm3-edit-site', 'm3-edit-new'):
        page.get_by_test_id('market-new').wait_for()
        tap('market-new' if setup == 'm3-edit-new' else 'market-listing-lst_m1')
        page.get_by_test_id('market-edit-title').wait_for()
        if setup == 'm3-edit-site':
            page.get_by_test_id('on-site-copy').scroll_into_view_if_needed()
    page.wait_for_timeout(400)


def check(page, name):
    if name == 'm3-vio-kin':
        return ['hurtful words show before the reader chose to see them'] if page.locator('body').inner_text().find('Kumasi knows') >= 0 else []
    if name.startswith('m3-vio') or name.startswith('m3-spv'):
        return []
    if name.startswith('m3-kind'):
        out = []
        if name in ('m3-kind-covered', 'm3-kind-list') and page.locator('body').inner_text().find('pathetic') >= 0:
            out.append('hurtful words show before the reader chose to see them')
        return out
    problems = []
    if name in ('m3-store-call', 'm3-store'):
        # An app's card is as tall as its words (the shared card stretches when it isn't in a row).
        empty = page.eval_on_selector_all('[data-part="store-row"]', "els => els.map(e => { const r = e.getBoundingClientRect(); return Math.round(r.bottom - Math.max(...[...e.querySelectorAll('*')].filter(x => !x.children.length).map(x => x.getBoundingClientRect().bottom))); })")
        if any(x > 48 for x in empty):
            problems.append(f'store: a card with empty room under its words {empty}')
    if name.startswith('m3-market') and name not in ('m3-market-empty', 'm3-market-offline', 'm3-market-elsewhere'):
        # Cards in a row are one width, and no card runs past the page. On a busy machine they come a moment later.
        try:
            page.locator('[data-part="market-card"]').first.wait_for(timeout=15000)
        except Exception:
            pass
        widths = page.eval_on_selector_all('[data-part="market-card"]', 'els => els.map(e => Math.round(e.getBoundingClientRect().width))')
        if not widths:
            problems.append('market: no cards on the page')
        elif max(widths) - min(widths) > 1:
            problems.append(f'market: cards of different widths {sorted(set(widths))}')
    return problems
