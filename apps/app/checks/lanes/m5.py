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
]


def answer(api, method, path, req):
    st = getattr(api, 'setup', None) or ''
    if not st.startswith('m5-'):
        return None
    if path == '/v1/me/points':
        return 200, {'ok': True, 'plan': 'plus', 'giftChoice': 'points', 'cashOut': {'minimumPoints': None, 'pointsPer10Usd': None, 'open': False, 'thisMonth': None}, 'canEarn': True, 'spending': 5250, 'cashable': 0, 'pointsPerUsd': 1000, 'week': {'days': 2, 'needed': 3, 'earned': False}, 'schedule': [{'id': 'daily-visit', 'points': 10, 'per': 'day'}], 'history': [{'id': 'pts_1', 'amount': 500, 'source': 'bonus', 'rule': 'plan-bonus-plus', 'at': '2026-12-16T09:00:00.000Z', 'cashable': False}]}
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
