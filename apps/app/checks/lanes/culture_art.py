"""Culture gifts and patterns (registers/lenses.v1.json culture.kinds): one place at a time, in YuhGifts, the avatar maker and
the cover. The art and words here are made up for these checks and stand for no real culture. Used by m.py."""
P = 'culture-art-'
STATES = [(P + 'gifts', '/profile/gifts', True, P + 'gifts'), (P + 'gift', '/profile/gifts', True, P + 'gift'), (P + 'avatar', '/profile/avatar', True, P + 'avatar'), (P + 'cover', '/profile/cover', True, P + 'cover')]
ONE = {'origin': 'A sample people of the highlands', 'meaning': 'A sample meaning, in the words the people who draw it would choose for it.', 'artist': 'Mariana Quispe Mamani'}
lid = lambda n: f'lns_01JD3Z8K7Q2M4N5P6R7S8T9V{n:02d}'
GIFTS = [{**ONE, 'id': lid(1), 'name': 'Sample basket', 'places': ['NG']}, {**ONE, 'id': lid(2), 'name': 'Sample lantern of the long evening', 'places': ['NG']}, {**ONE, 'id': lid(3), 'name': 'Sample kite', 'places': ['BO']}]
PATTERNS = [{**ONE, 'id': lid(4), 'name': 'Sample weave', 'places': ['NG'], 'd': ''.join(f'M{x} {y}l10 10 -10 10 -10 -10zM{x} {y + 6}l-4 4 4 4 4 -4z' for x in (10, 36, 62, 88) for y in (2, 28))},
            {**ONE, 'id': lid(5), 'name': 'Sample ripples', 'places': ['NG', 'BO'], 'd': ''.join(f'M{x} 4h12v12h-12zM{x + 4} 8v4h4v-4z' for x in (2, 23, 44, 65, 86)) + 'M0 24h100v4h-100z'}]
ART = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="g" cx=".35" cy=".3"><stop offset="0" stop-color="#FFE9A8"/><stop offset="1" stop-color="#E08A1E"/></radialGradient></defs><path d="M30 44a20 22 0 0 1 40 0" fill="none" stroke="#7860E8" stroke-width="6"/><path d="M14 44h72l-10 40q-26 10-52 0z" fill="url(#g)"/><path d="M17 56h66M20 68h60" stroke="#20C6B2" stroke-width="5"/></svg>'
CENTS = {'wingspark': 10, 'gemspire': 200}


def answer(setup, method, path, req):
    if path == '/v1/gifts/culture':
        return 200, {'ok': True, 'gifts': GIFTS, 'had': []}
    if path == '/v1/patterns':
        return 200, {'ok': True, 'patterns': PATTERNS}
    if path == '/v1/gifts/shop':
        import json
        import os
        reg = json.load(open(os.path.join(os.path.dirname(__file__), '../../../../registers/gifts.v1.json')))
        cents = {**{g['id']: round(g['giftValueUsd'] * 100) for g in reg['gifts'] if g['giftValueUsd']}, **{g['id']: 100 for g in GIFTS}}
        return 200, {'ok': True, 'test': True, 'stop': None, 'roomMinor': 10000, 'prices': {k: {'eachCents': c, 'pack': max(1, -(-500 // c))} for k, c in cents.items()}, 'mine': [{'gift': lid(2), 'left': 4, 'refundable': 4, 'until': '2027-01-06T10:00:00.000Z'}], 'thinkFirst': False, 'waits': [], 'coming': []}
    if path == '/v1/me/giving':
        return 200, {'ok': True, 'receiving': True, 'monthlyLimitMinor': 5000, 'pendingLimit': None, 'coolingOff': False, 'pausedUntil': None, 'giftChoice': 'points', 'defaultMonthlyLimitMinor': None}
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    page.route('**/v1/lenses/*/art', lambda r: r.fulfill(status=200, content_type='image/svg+xml', headers={'access-control-allow-origin': '*'}, body=ART))
    page.reload()  # pictures asked for before the line above have failed
    if n in ('gifts', 'gift'):
        tid('gifts-culture').wait_for()
        assert tid(f'gift-mine-{lid(2)}').inner_text().count('Sample lantern'), 'a culture gift someone has goes without its name'
        # One place at a time, starting with the reader's own.
        assert not tid(f'gift-{lid(3)}').count(), 'gifts of another place show too'
        tid('gifts-culture').scroll_into_view_if_needed()
        if n == 'gift':
            tid(f'gift-{lid(1)}').click()
            tid('gift-sheet').wait_for()
    else:
        tid('culture-patterns').wait_for()
        tid(f'{n}-culture-{lid(4)}').click()
        tid('lens-about').wait_for()
        assert tid(f'{n}-culture-{lid(4)}').get_attribute('aria-checked') == 'true' and tid(f'{n}-pattern-none').get_attribute('aria-checked') == 'false', 'two patterns are chosen'
        tid('culture-patterns').scroll_into_view_if_needed()
    page.wait_for_timeout(500)


def check(page, name):
    return []
