"""Screen checks of build session M5 (plans, money and the Console). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm5-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""

PAY = 'm5-pay-'
# The checkout (registers/billing.v1.json): one state for each thing it can say.
STATES = [
    ('m5-wallet-extras', '/profile/wallet', True, 'm5-wallet-extras'),
    ('m5-pay-price', '/profile/wallet', True, 'm5-pay-price'),
    ('m5-pay-credit', '/profile/wallet', True, 'm5-pay-credit'),
    ('m5-pay-founders', '/profile/wallet', True, 'm5-pay-founders'),
    ('m5-pay-closed', '/profile/wallet', True, 'm5-pay-closed'),
    ('m5-pay-missing', '/profile/wallet', True, 'm5-pay-missing'),
    ('m5-pay-refused', '/profile/wallet', True, 'm5-pay-refused'),
    ('m5-pay-waiting', '/profile/wallet?order=ord_1', True, 'm5-pay-waiting'),
    ('m5-pay-test', '/profile/wallet?order=ord_1', True, 'm5-pay-test'),
    ('m5-pay-paid', '/profile/wallet?order=ord_1', True, 'm5-pay-paid'),
    ('m5-pay-failed', '/profile/wallet?order=ord_1', True, 'm5-pay-failed'),
    ('m5-pay-person', '/profile/wallet?order=ord_1', True, 'm5-pay-person'),
    # Plans, and YuhPass Fam.
    ('m5-plans-free', '/profile/plans', True, 'm5-plans-free'),
    ('m5-plans-yearly', '/profile/plans', True, 'm5-plans-yearly'),
    ('m5-plans-invited', '/profile/plans', True, 'm5-plans-invited'),
    ('m5-plans-fam', '/profile/plans', True, 'm5-plans-fam'),
    ('m5-plans-ask', '/profile/plans', True, 'm5-plans-ask'),
    ('m5-plans-out', '/profile/plans', True, 'm5-plans-out'),
    ('m5-plans-member', '/profile/plans', True, 'm5-plans-member'),
    ('m5-plans-life', '/profile/plans', True, 'm5-plans-life'),
    ('m5-plans-error', '/profile/plans', True, 'm5-plans-error'),
    # YuhCart, and paying for several things at once.
    ('m5-cart', '/profile/cart', True, 'm5-cart'),
    ('m5-cart-changed', '/profile/cart', True, 'm5-cart-changed'),
    ('m5-cart-empty', '/profile/cart', True, 'm5-cart-empty'),
    ('m5-cart-failed', '/profile/cart', True, 'm5-cart-failed'),
    ('m5-cart-offline', '/profile/cart', True, 'm5-cart-offline'),
    ('m5-cart-pay', '/profile/cart', True, 'm5-cart-pay'),
    ('m5-cart-age', '/profile/cart', True, 'm5-cart-age'),
    ('m5-cart-done', '/profile/wallet?order=pay_1', True, 'm5-cart-done'),
]

CART = [
    {'kind': 'listing', 'id': 'lst_1', 'qty': 1, 'state': 'in', 'at': '2026-12-23T10:00:00.000Z', 'title': 'Kente and kitenge cloth patterns, 48 seamless designs', 'option': 'Personal licence', 'picture': None, 'seller': {'username': 'kofi.b', 'displayName': 'Kofi Boateng'}, 'unitMinor': 1999, 'amountMinor': 1999, 'maxQty': 1},
    {'kind': 'ticket', 'id': 'evt_1', 'qty': 2, 'state': 'in', 'at': '2026-12-23T10:00:00.000Z', 'title': 'Drum night, live from Kigali', 'option': None, 'picture': None, 'seller': {'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze'}, 'unitMinor': 500, 'amountMinor': 1000, 'maxQty': 4},
    {'kind': 'course', 'id': 'crs_1', 'qty': 1, 'state': 'in', 'at': '2026-12-23T10:00:00.000Z', 'title': 'Kinyarwanda, step 1', 'problem': {'why': 'owned', 'message': 'You already have this.'}},
    {'kind': 'listing', 'id': 'lst_2', 'qty': 1, 'state': 'later', 'at': '2026-12-23T10:00:00.000Z', 'title': 'Rain on a tin roof, 20 field recordings', 'option': 'Commercial licence', 'picture': None, 'seller': {'username': 'lena.k', 'displayName': 'Lena Kowalska'}, 'unitMinor': 1250, 'amountMinor': 1250, 'maxQty': 1},
]


def cart(st, items=None):
    items = CART if items is None else items
    return {'ok': True, 'items': items, 'totalMinor': sum(i.get('amountMinor', 0) for i in items if i['state'] == 'in'), 'currency': 'USD', 'open': True, 'test': st != 'm5-cart-age', 'missing': ['age'] if st == 'm5-cart-age' else [], 'refused': []}

KOFI = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}
ADAEZE = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'country': 'NG'}
LENA = {'userId': 'usr_go3', 'username': 'lena.k', 'displayName': 'Lena Kowalska', 'country': 'PL'}


def plans(st):
    prices = {'plus:monthly': 999, 'plus:yearly': 7999, 'pro:monthly': 2499, 'pro:yearly': 19999, 'max:monthly': 3499, 'max:yearly': 27999, 'fam:monthly': 4999, 'fam:yearly': 39999, 'life': 49900}
    fam = st in ('m5-plans-fam', 'm5-plans-ask', 'm5-plans-out')
    items = []
    for i, c in prices.items():
        tier, _, period = i.partition(':')
        x = {'id': i, 'tier': tier, 'period': period or 'once', 'fullMinor': c, 'amountMinor': c, 'extend': fam and tier == 'fam', 'founders': i == 'life'}
        if (fam or st == 'm5-plans-member') and tier in ('plus', 'pro', 'max'):
            x.pop('amountMinor')
            x['note'] = 'Your plan already includes everything in YuhPass %s. You can move to it when your plan ends.' % tier.title()
        items.append(x)
    return {'ok': True, 'plan': 'fam' if fam or st == 'm5-plans-member' else 'life' if st == 'm5-plans-life' else 'free',
            'endsAt': '2027-01-17T10:00:00.000Z' if fam else None, 'familyOf': ADAEZE if st == 'm5-plans-member' else None,
            'family': {'seats': 5, 'people': [{**KOFI, 'state': 'in'}, {**ADAEZE, 'state': 'invited'}]} if fam else None,
            'invites': [ADAEZE] if st == 'm5-plans-invited' else [], 'currency': 'USD', 'items': items,
            'pubHours': {'plus': 10, 'pro': 30, 'max': 40, 'fam': 40, 'life': 10}, 'open': True, 'test': True}



def answer(api, method, path, req):
    st = getattr(api, 'setup', None) or ''
    if not st.startswith('m5-'):
        return None
    if path.startswith('/v1/me/cart'):
        if st == 'm5-cart-failed':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}
        if st == 'm5-cart-empty':
            return 200, cart(st, [])
        # A change made on the phone stays 'saved here' in the pictures: the server doesn't answer it.
        return (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}) if method == 'POST' else (200, cart(st))
    if path == '/v1/pay/price' and method == 'POST':
        return 200, cart(st, [i for i in CART if i['state'] == 'in'])
    if path == '/v1/pay/orders/pay_1':
        one = {'currency': 'USD', 'next': None, 'test': False, 'status': 'paid'}
        return 200, {'ok': True, 'orderId': 'pay_1', 'title': None, 'amountMinor': 2999, 'currency': 'USD', 'status': 'paid', 'next': None, 'test': False, 'asked': True, 'paidAt': '2026-12-23T10:05:00.000Z', 'items': [
            {**one, 'orderId': 'ord_1', 'kind': 'listing', 'id': 'lst_1', 'qty': 1, 'title': CART[0]['title'], 'amountMinor': 1999},
            {**one, 'orderId': 'ord_2', 'kind': 'ticket', 'id': 'evt_1', 'qty': 2, 'title': CART[1]['title'], 'amountMinor': 1000, 'status': 'refunded', 'note': 'The last ticket has just been sold.'}]}
    if path == '/v1/me/points':
        return 200, {'ok': True, 'plan': 'plus', 'giftChoice': 'points', 'cashOut': {'minimumPoints': None, 'pointsPer10Usd': None, 'open': False, 'thisMonth': None}, 'canEarn': True, 'spending': 5250, 'cashable': 0, 'pointsPerUsd': 1000, 'week': {'days': 2, 'needed': 3, 'earned': False}, 'schedule': [{'id': 'daily-visit', 'points': 10, 'per': 'day'}], 'history': [{'id': 'pts_1', 'amount': 500, 'source': 'bonus', 'rule': 'plan-bonus-plus', 'at': '2026-12-16T09:00:00.000Z', 'cashable': False}]}
    if path == '/v1/pay/plans':
        return (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}) if st == 'm5-plans-error' else (200, plans(st))
    if path == '/v1/me/orders':
        return 200, {'ok': True, 'items': [{'orderId': 'ord_9', 'kind': 'plan', 'id': 'fam:monthly', 'title': 'YuhPass Fam', 'amountMinor': 4999, 'currency': 'USD', 'status': 'paid', 'next': None, 'test': True, 'at': '2026-12-17T10:00:00.000Z', 'paidAt': '2026-12-17T10:02:00.000Z'}] if st == 'm5-plans-fam' else []}
    if path == '/v1/go/people':
        return 200, {'ok': True, 'people': [KOFI, ADAEZE, LENA]}
    if path == '/v1/pay/price':
        p = {'ok': True, 'owned': False, 'kind': 'hours', 'id': 'liveHours', 'title': 'YuhAddon YuhPub Hours', 'amountMinor': 899, 'currency': 'USD', 'open': True, 'test': True, 'missing': []}
        if st == 'm5-pay-credit':
            p.update(title='YuhPass Max', amountMinor=0, period='monthly', fullMinor=3499, creditMinor=3499, extraDays=146)
        if st == 'm5-pay-founders':
            p.update(title='YuhPass Life', amountMinor=49900, period='once', founders=True, test=False)
        if st == 'm5-pay-closed':
            p.update(open=False, test=False)
        if st == 'm5-pay-missing':
            p.update(missing=['email', 'phone'], test=False)
        return 200, p
    if path == '/v1/pay/orders' and method == 'POST':
        return 409, {'ok': False, 'code': 'conflict', 'field': 'price', 'message': 'The price has changed. Look at the new price, then decide.'}
    if path == '/v1/pay/orders/ord_1':
        o = {'ok': True, 'orderId': 'ord_1', 'kind': 'plan', 'id': 'pro:yearly', 'title': 'YuhPass Pro', 'amountMinor': 19999, 'currency': 'USD', 'status': 'waiting', 'next': 'https://checkout.example/1', 'test': False, 'asked': True}
        if st == 'm5-pay-test':
            o.update(next='https://pay.test/1', test=True)
        o['status'] = {'m5-pay-paid': 'paid', 'm5-pay-failed': 'failed', 'm5-pay-person': 'needs-attention'}.get(st, 'waiting')
        return 200, o
    return None


def prepare(page, setup):
    if setup == 'm5-wallet-extras':
        page.get_by_test_id('wallet-hours').scroll_into_view_if_needed()
        return
    if setup.startswith('m5-cart') and setup != 'm5-cart-done':
        page.get_by_test_id({'m5-cart-empty': 'cart-empty', 'm5-cart-failed': 'cart-problem'}.get(setup, 'cart-summary')).wait_for()
        if setup == 'm5-cart-changed':
            page.get_by_test_id('cart-item-ticket-evt_1-more').click()
            page.get_by_test_id('cart-item-listing-lst_1-remove').click()
            page.get_by_test_id('cart-last').wait_for()
        if setup == 'm5-cart-offline':
            page.context.set_offline(True)
            page.get_by_test_id('cart-offline').wait_for()
        if setup in ('m5-cart-pay', 'm5-cart-age'):
            page.get_by_test_id('cart-pay').click()
            page.get_by_test_id('pay-items').wait_for()
        page.wait_for_timeout(400)
        return
    if setup.startswith('m5-plans'):
        page.get_by_test_id('plans-problem' if setup == 'm5-plans-error' else 'plans-now').wait_for()
        if setup == 'm5-plans-yearly':
            page.get_by_test_id('plans-period-yearly').click()
        if setup == 'm5-plans-ask':
            page.get_by_test_id('plans-ask').click()
            page.get_by_test_id('plans-ask-usr_go3').wait_for()
        if setup == 'm5-plans-out':
            page.get_by_test_id('plans-member-usr_go2').click()
            page.get_by_test_id('plans-sure').wait_for()
        page.wait_for_timeout(400)
        return
    if '?' in dict((s[0], s[1]) for s in STATES)[setup]:
        page.get_by_test_id('checkout').wait_for()
    else:
        page.get_by_test_id('wallet-hours').click()
        page.get_by_test_id('pay-price').wait_for()
    page.wait_for_timeout(400)
    if setup == 'm5-pay-refused':
        page.get_by_test_id('pay-go').click()
        page.get_by_test_id('pay-problem').wait_for()
        page.wait_for_timeout(200)


# The button that says what happens next is always whole on the screen, however large the text.
FOOT = """() => {
  const b = [...document.querySelectorAll('[data-testid=checkout] [role=button]')].filter((x) => /^pay-/.test(x.dataset.testid || ''));
  if (!b.length) return ['the checkout has no button'];
  const r = b[b.length - 1].getBoundingClientRect();
  return r.top < 0 || r.bottom > innerHeight + 1 ? ['the checkout button is not whole on the screen'] : [];
}"""


def check(page, name):
    return page.evaluate(FOOT) if name.startswith(PAY) else []
