"""Screen checks of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm3-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""
import re
from urllib.parse import parse_qs, urlparse

STATES = [
    ('m3-market', '/market', True, 'm3'),
    ('m3-market-group', '/market', True, 'm3-group'),
    ('m3-market-search', '/market', True, 'm3-search'),
    ('m3-market-elsewhere', '/market', True, 'm3-elsewhere'),
    ('m3-market-empty', '/market', True, 'm3-empty'),
    ('m3-market-offline', '/market', True, 'm3-offline'),
    ('m3-item', '/market', True, 'm3-item'),
    ('m3-item-zoom', '/market', True, 'm3-item-zoom'),
    ('m3-item-licence', '/market', True, 'm3-item-licence'),
    ('m3-item-sound', '/market', True, 'm3-item-sound'),
    ('m3-item-save', '/market', True, 'm3-item-save'),
    ('m3-library', '/market/library', True, 'm3'),
    ('m3-library-empty', '/market/library', True, 'm3-empty'),
    ('m3-orders', '/market/library', True, 'm3-orders'),
    ('m3-order', '/market/library', True, 'm3-order'),
    ('m3-order-problem', '/market/library', True, 'm3-order-problem'),
    ('m3-selling', '/market/selling', True, 'm3'),
    ('m3-selling-rules', '/market/selling', True, 'm3-rules'),
    ('m3-edit', '/market/selling', True, 'm3-edit'),
    ('m3-edit-new', '/market/selling', True, 'm3-edit-new'),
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
               'files': [{'id': 'fil_1', 'name': 'Jollof, 12 ways, the complete illustrated edition for home cooks.pdf', 'bytes': 8400000, 'ext': 'pdf', 'clip': None}], 'clip': None,
               'pictures': [{'id': 'pho_e1', 'status': 'shown', 'width': 900, 'height': 1200}, {'id': 'pho_e2', 'status': 'checking', 'width': 900, 'height': 1200}], 'keeps': {'once': 449}, 'missing': []}, **more}


def answer(api, method, path, req):
    setup = getattr(api, 'setup', None) or ''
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
        more = {'clip': {'kind': 'audio', 'seconds': 30, 'width': None, 'height': None}, 'pictures': []} if c['preview'] == 'audio' else {'sample': 'Aa Bb Cc 123 Ẹ káàárọ̀'} if c['preview'] == 'sample' else {}
        return 200, {'ok': True, 'item': item(c, **more)}
    if path == '/v1/market/library':
        return 200, {'ok': True, 'items': [] if setup == 'm3-empty' else [
            {**CARDS[2], 'way': 'once', 'gotAt': '2026-12-20T10:00:00.000Z', 'until': None, 'orderId': 'ord_1', 'files': [{'id': 'fil_9', 'name': 'The night market of Onitsha, parts one to six.epub', 'bytes': 24000000, 'ext': 'epub'}], 'whatsNew': {'note': 'Part six is here.', 'at': '2026-12-22T10:00:00.000Z'}},
            {**CARDS[5], 'way': 'monthly', 'gotAt': '2026-12-01T10:00:00.000Z', 'until': '2026-12-31T10:00:00.000Z', 'orderId': None, 'files': [{'id': 'fil_8', 'name': 'December.mp3', 'bytes': 9100000, 'ext': 'mp3'}], 'whatsNew': None}]}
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


def prepare(page, setup):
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
    elif setup.startswith('m3-item'):
        which = {'m3-item-licence': 'lst_4', 'm3-item-sound': 'lst_2', 'm3-item-zoom': 'lst_3'}.get(setup, 'lst_1')
        tap(f'market-item-{which}')
        page.get_by_test_id('market-facts').wait_for()
        if setup == 'm3-item-zoom':
            tap('market-zoom')
            page.get_by_test_id('market-view-zoomed').wait_for(state='attached')
        if setup == 'm3-item-save':
            tap('market-save')
            page.wait_for_timeout(300)
            if not page.get_by_test_id('market-save-note').count():
                page.wait_for_timeout(200)
                tap('market-save')
            page.get_by_test_id('market-save-note').wait_for()
    elif setup in ('m3-edit', 'm3-edit-new'):
        page.get_by_test_id('market-new').wait_for()
        tap('market-listing-lst_m1' if setup == 'm3-edit' else 'market-new')
        page.get_by_test_id('market-edit-title').wait_for()
    page.wait_for_timeout(400)


def check(page, name):
    problems = []
    if name.startswith('m3-market') and name not in ('m3-market-empty', 'm3-market-offline', 'm3-market-elsewhere'):
        # Cards in a row are one width, and no card runs past the page.
        widths = page.eval_on_selector_all('[data-part="market-card"]', 'els => els.map(e => Math.round(e.getBoundingClientRect().width))')
        if not widths:
            problems.append('market: no cards on the page')
        elif max(widths) - min(widths) > 1:
            problems.append(f'market: cards of different widths {sorted(set(widths))}')
    return problems
