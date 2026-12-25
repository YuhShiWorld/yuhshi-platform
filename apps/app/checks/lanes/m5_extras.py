"""Your storage and Gift Pass (session M5; registers/kept-files.v1.json, registers/gift-pass.v1.json), read by m5.py."""
KEPT = '/profile/storage'
PASS = '/profile/gift-pass'
DOWN = (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'})
KEPTS = ['m5-kept', 'm5-kept-foot', 'm5-kept-full', 'm5-kept-family', 'm5-kept-closed', 'm5-kept-error']
PASSES = ['m5-gp', 'm5-gp-empty', 'm5-gp-people', 'm5-gp-nobody', 'm5-gp-choose', 'm5-gp-closed', 'm5-gp-no', 'm5-gp-back', 'm5-gp-pay', 'm5-gp-error']
STATES = [(n, KEPT, True, n) for n in KEPTS] + [(n, PASS, True, n) for n in PASSES]
GB = 1_000_000_000
KOFI = {'userId': 'usr_go1', 'username': 'kofi.boateng', 'displayName': 'Kofi Boateng', 'country': 'GH'}
ADA = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'country': 'NG'}
LENA = {'userId': 'usr_go3', 'username': 'lena.k', 'displayName': 'Lena Kowalska', 'country': 'PL'}


def kept(st):
    if st == 'm5-kept-family':
        mine, used, plan, added = {'videos': 212.4, 'market': 3.1, 'recordings': 18.0}, 1874.2, 2000, 0
    elif st == 'm5-kept-full':
        mine, used, plan, added = {'videos': 4.62, 'market': 0.38, 'recordings': 0}, 5.0, 5, 0
    else:
        mine, used, plan, added = {'videos': 41.7, 'market': 0.64, 'recordings': 6.3}, 48.64, 50, 200
    sizes = [{'id': f'storage:{g}', 'gb': g, 'amountMinor': 199 * g // 100, 'until': '2027-01-19T10:00:00.000Z' if added == g else None, 'renews': st == 'm5-kept-foot' and added == g} for g in (100, 200, 500, 1000)]
    large = [('videos', 'A week with the weavers of Kumasi, from the first thread to the market', 1.84), ('recordings', 'Friday questions with Kofi', 1.2), ('market', 'adire-patterns-complete-collection-with-instructions.zip', 0.19), ('videos', 'كيف نخبز الخبز في فاس', 0.16), ('videos', None, 0.044)]
    return {'ok': True, 'mine': {k: round(v * GB) for k, v in mine.items()}, 'used': round(used * GB), 'planGb': plan, 'addedGb': added, 'limit': (plan + added) * GB, 'shared': st == 'm5-kept-family', 'currency': 'USD', 'open': st != 'm5-kept-closed', 'sizes': sizes,
            'largest': [{'kind': k, 'id': f'x{n}', 'title': t, 'bytes': round(b * GB)} for n, (k, t, b) in enumerate(large)]}


def one(n, person, tier, period, **more):
    return {'id': f'ord_{n}', 'person': person, 'tier': tier, 'period': period, 'at': '2026-12-20T10:00:00.000Z', 'openUntil': '2027-03-20T10:00:00.000Z', **more}


def answer(st, method, path, req):
    if path == '/v1/me/storage':
        return DOWN if st == 'm5-kept-error' else (200, kept(st))
    if path == '/v1/me/gift-passes/choices':
        items = [{'id': f'{t}:{p}:usr_go2', 'tier': t, 'period': p, 'amountMinor': a, **({'note': 'This one can’t be given to them right now. You can choose another.'} if t == 'plus' else {})} for t, m, y in (('plus', 350, 2800), ('pro', 875, 7000), ('max', 1225, 9800)) for p, a in (('monthly', m), ('yearly', y))]
        return 200, {'ok': True, 'currency': 'USD', 'open': st != 'm5-gp-closed', 'items': items}
    if path == '/v1/me/gift-passes':
        if st == 'm5-gp-error':
            return DOWN
        if st in ('m5-gp-empty', 'm5-gp-nobody'):
            return 200, {'ok': True, 'got': [], 'given': []}
        return 200, {'ok': True, 'got': [one(1, ADA, 'pro', 'yearly')], 'given': [one(2, KOFI, 'plus', 'monthly', state='waiting', moneyBack=False), one(3, LENA, 'max', 'yearly', state='used', moneyBack=False), one(4, ADA, 'plus', 'monthly', state='back', moneyBack=False), one(5, LENA, 'plus', 'monthly', state='back', moneyBack=True)]}
    if path == '/v1/go/people' and st.startswith('m5-gp'):
        return 200, {'ok': True, 'people': [] if st == 'm5-gp-nobody' else [KOFI, ADA, LENA]}
    if path == '/v1/pay/price' and st == 'm5-gp-pay':
        return 200, {'ok': True, 'owned': False, 'kind': 'gift-pass', 'id': 'pro:monthly:usr_go2', 'title': 'YuhAddon Gift Pass', 'option': 'YuhPass Pro · @amara.ngozi.ada.okafor.eze', 'amountMinor': 875, 'currency': 'USD', 'open': True, 'test': True, 'missing': []}
    return None


def prepare(page, st):
    if st == 'm5-kept-foot':
        page.get_by_test_id('kept-size-1000').scroll_into_view_if_needed()
    if st in ('m5-gp-people', 'm5-gp-nobody', 'm5-gp-choose', 'm5-gp-closed', 'm5-gp-pay'):
        page.get_by_test_id('gift-pass-person').click()
        page.get_by_test_id('gift-pass-nobody' if st == 'm5-gp-nobody' else 'gift-pass-to-usr_go2').wait_for()
    if st in ('m5-gp-choose', 'm5-gp-closed', 'm5-gp-pay'):
        page.get_by_test_id('gift-pass-to-usr_go2').click()
        page.get_by_test_id('gift-pass-item-pro').wait_for()
    if st == 'm5-gp-pay':
        page.get_by_test_id('gift-pass-buy-pro').click()
        page.get_by_test_id('pay-option').wait_for()
    if st == 'm5-gp-no':
        page.get_by_test_id('gift-pass-no-ord_1').click()
        page.get_by_test_id('gift-pass-sure').wait_for()
    if st == 'm5-gp-back':
        page.get_by_test_id('gift-pass-given-ord_2').click()
        page.get_by_test_id('gift-pass-sure').wait_for()
