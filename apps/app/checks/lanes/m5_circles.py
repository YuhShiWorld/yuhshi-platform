"""Gift Circles and the album of thanks (session M5; registers/gift-circles.v1.json), read by m5.py."""
HOME, ONE, ALBUM = '/profile/gifts/circles', '/profile/gifts/circle?id=gsd_01JDX4Q2M8N5P6R7S8T9V0W1Y2', '/profile/gifts/album'
DOWN = (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'})
HOMES = ['m5-gc', 'm5-gc-empty', 'm5-gc-closed', 'm5-gc-error', 'm5-gc-who', 'm5-gc-nobody', 'm5-gc-what', 'm5-gc-ask']
ONES = ['m5-gc-one', 'm5-gc-one-asked', 'm5-gc-one-points', 'm5-gc-one-short', 'm5-gc-one-sure', 'm5-gc-one-given', 'm5-gc-one-ended', 'm5-gc-one-end', 'm5-gc-one-gone', 'm5-gc-one-pay']
ALBUMS = ['m5-ga', 'm5-ga-empty', 'm5-ga-say', 'm5-ga-more', 'm5-ga-out', 'm5-ga-thanks', 'm5-ga-no-thanks', 'm5-ga-error']
STATES = [(n, HOME, True, n) for n in HOMES] + [(n, ONE, True, n) for n in ONES] + [(n, ALBUM, True, n) for n in ALBUMS]


def who(n, username, name, country):
    return {'userId': f'usr_gc{n}', 'username': username, 'displayName': name, 'country': country}


KOFI, ADA, LENA = who(1, 'kofi.boateng', 'Kofi Boateng', 'GH'), who(2, 'amara.ngozi.ada.okafor.eze', 'Amara Ngozi Adaeze Okafor-Eze', 'NG'), who(3, 'lena.k', 'Lena Kowalska', 'PL')
SARA, NAMELESS = who(4, 'sara.alami', 'سارة العلمي', 'MA'), who(5, 'the_very_long_username_of_someone', None, 'VC')
FRIENDS = [KOFI, ADA, LENA, SARA, NAMELESS] + [who(10 + i, f'friend.{x.lower()}', f'{x} Mensah', 'GH') for i, x in enumerate(('Abena', 'Baraka', 'Chidi', 'Dalia', 'Efua', 'Farid', 'Grace', 'Hana'))]
ID = 'gsd_01JDX4Q2M8N5P6R7S8T9V0W1Y2'


def line(n, gift, to, starter, **more):
    return {'id': ID[:-1] + str(n), 'gift': gift, 'reason': 'live', 'state': 'open', 'receiver': to, 'starter': starter, 'yours': False, 'joined': True, 'endsAt': '2027-01-04T10:00:00.000Z', 'progress': 'half', **more}


def view(st):
    over = {'m5-gc-one-given': 'given', 'm5-gc-one-ended': 'ended'}.get(st, 'open')
    small = st in ('m5-gc-one-points', 'm5-gc-one-short')
    asked = st == 'm5-gc-one-asked'
    each = 100 if small else 500
    return {**line(2, 'kinstellation' if small else 'worldlet', ADA, LENA if asked else KOFI, state=over, joined=not asked, yours=not asked, progress='none' if asked else 'most' if over == 'open' else 'full' if over == 'given' else 'some'), 'id': ID, 'doneAt': None if over == 'open' else '2026-12-24T10:00:00.000Z',
            'people': [LENA] if asked else [KOFI, SARA, LENA, NAMELESS], **({} if asked else {'asked': [FRIENDS[5]] if over == 'open' else [], 'mayAsk': 15}), 'parts': 10, 'mine': 0 if asked else 2, 'currency': 'USD', 'balance': 400 if st == 'm5-gc-one-short' else 48210,
            'choices': [] if over != 'open' else [{'n': n, 'points': n * each * 10, 'amountMinor': None if small else n * each} for n in (1, 2, 3, 4)]}


def gift(n, g, givers, **more):
    return {'id': f'gsd_{n}', 'gift': g, 'circle': len(givers) > 1, 'reason': None, 'at': '2026-12-20T10:00:00.000Z', 'from': givers, 'thanked': None, **more}


GIFTS = [gift(1, 'worldlet', [KOFI, SARA, LENA, NAMELESS], reason='course'), gift(2, 'kinlean', [ADA]), gift(3, 'wingspark', [ADA], thanked='Thank you, Amara. I listened to your song while I was packing for the market.'), gift(4, 'heartripple', [NAMELESS]), gift(5, 'thanks', [SARA], thanked='شكرًا جزيلًا')]
THANKS = [{'id': 'grv_1', 'from': SARA, 'words': 'شكرًا جزيلًا، لقد أسعدتني هديتك كثيرًا!', 'gift': 'worldlet', 'at': '2026-12-21T10:00:00.000Z'}, {'id': 'grv_2', 'from': ADA, 'words': 'You were there from my very first video. Thank you!', 'gift': 'kinlean', 'at': '2026-12-12T10:00:00.000Z'}]


def answer(st, method, path, req):
    if not st.startswith(('m5-gc', 'm5-ga')):
        return None
    if path == '/v1/gift-circles/people':
        return 200, {'ok': True, 'receivers': [] if st == 'm5-gc-nobody' else [ADA, KOFI, SARA], 'friends': FRIENDS}
    if path == '/v1/gifts/shop':
        prices = {'kinstellation': 499, 'spectrawing': 499, 'orbiswave': 999, 'wingbloom': 999, 'ringburst': 499, 'orbitlift': 999, 'everhorizon': 1999, 'worldlet': 4999, 'wingalaxy': 9999}
        return 200, {'ok': True, 'prices': {k: {'eachCents': v, 'pack': 1} for k, v in prices.items()}}
    if path == '/v1/gift-circles':
        if st == 'm5-gc-error':
            return DOWN
        some = [line(0, 'worldlet', ADA, LENA, joined=False, progress='some'), line(1, 'kinstellation', SARA, KOFI, yours=True, progress='most'), line(3, 'orbiswave', NAMELESS, ADA, state='given', progress='full'), line(4, 'wingalaxy', KOFI, SARA, state='ended', progress='some')]
        return 200, {'ok': True, 'open': st != 'm5-gc-closed', 'circles': some if st == 'm5-gc' else []}
    if path.startswith('/v1/gift-circles/'):
        if st == 'm5-gc-one-gone':
            return 404, {'ok': False, 'code': 'notFound', 'message': 'This Gift Circle isn’t open any more.'}
        if path.endswith('/put'):
            return 200, {'ok': True, 'needsConfirm': True, 'points': 20000}
        return 200, {'ok': True, 'circle': view(st)}
    if path == '/v1/pay/price' and st == 'm5-gc-one-pay':
        return 200, {'ok': True, 'owned': False, 'kind': 'gift', 'id': f'circle:{ID}:1', 'title': 'Worldlet', 'option': 'Gift Circle · 1/10', 'amountMinor': 500, 'currency': 'USD', 'open': True, 'test': True, 'missing': []}
    if path == '/v1/gift-album/translate':
        return 200, {'ok': True, 'said': [{'id': 'grv_1', 'kind': 'messages', 'from': 'ar', 'texts': {'words': 'Thank you so much, your gift made me very happy!'}, 'improved': False}]}
    if path == '/v1/gift-album':
        if st == 'm5-ga-error':
            return DOWN
        if 'side=thanks' in req.url:
            return 200, {'ok': True, 'more': False, 'thanks': [] if st == 'm5-ga-no-thanks' else THANKS}
        return 200, {'ok': True, 'more': st == 'm5-ga', 'gifts': [] if st == 'm5-ga-empty' else GIFTS}
    if path.startswith('/v1/gift-album/'):
        return 200, {'ok': True}
    return None


def prepare(page, st):
    if st in ('m5-gc-who', 'm5-gc-nobody', 'm5-gc-what', 'm5-gc-ask'):
        page.get_by_test_id('circle-begin').click()
        page.get_by_test_id('circle-nobody' if st == 'm5-gc-nobody' else 'circle-to-usr_gc2').wait_for()
    if st in ('m5-gc-what', 'm5-gc-ask'):
        page.get_by_test_id('circle-to-usr_gc2').click()
        page.get_by_test_id('circle-gift-menu').click()
        page.get_by_test_id('circle-gift-worldlet').click()
        page.get_by_test_id('circle-reason-menu').click()
        page.get_by_test_id('circle-reason-course').click()
        page.get_by_test_id('circle-parts-10').click()
    if st == 'm5-gc-ask':
        page.get_by_test_id('circle-next').click()
        page.get_by_test_id('circle-ask-usr_gc1').click()
        page.get_by_test_id('circle-ask-usr_gc4').click()
    if st.startswith('m5-gc-one'):
        page.get_by_test_id('circle-problem' if st == 'm5-gc-one-gone' else 'circle-state').wait_for()
    if st == 'm5-gc-one-sure':
        page.get_by_test_id('circle-put').click()
        page.get_by_text('Yes, put in').or_(page.get_by_text('نعم، ضع')).first.wait_for()
    if st == 'm5-gc-one-end':
        page.get_by_test_id('circle-end').click()
        page.get_by_test_id('circle-sure').wait_for()
    if st == 'm5-gc-one-pay':
        page.get_by_test_id('circle-pay').click()
        page.get_by_test_id('pay-option').wait_for()
    if st == 'm5-ga-say':
        page.get_by_test_id('album-say-gsd_1').click()
        page.get_by_test_id('album-words').fill('Thank you all. The course opens tomorrow, and you are the reason.')
    if st in ('m5-ga-more', 'm5-ga-out'):
        page.get_by_test_id('album-more-gsd_3').click()
        page.get_by_test_id('album-take-out').wait_for()
    if st == 'm5-ga-out':
        page.get_by_test_id('album-take-out').click()
        page.get_by_test_id('album-out').wait_for()
    if st in ('m5-ga-thanks', 'm5-ga-no-thanks'):
        page.get_by_test_id('album-side-thanks').click()
        page.get_by_test_id('album-empty' if st == 'm5-ga-no-thanks' else 'album-thanks-grv_1').wait_for()
