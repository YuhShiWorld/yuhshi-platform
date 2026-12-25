"""Time Capsule, sunrise and sunset, shared curiosity (registers/exchanges.v1.json). Used by m.py."""
P = 'capsule-'
FORM = ('make', 'curiosity', 'sky')
CARD = ('invited', 'first', 'theirs', 'mine', 'sealed', 'back', 'open')
STATES = [(P + n, '/yuhshi', True, P + n) for n in FORM + CARD]
WHO = {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA3', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'username': 'amara.ngozi.ada.okafor.eze', 'country': 'ZA'}
AT = '2026-12-24T08:00:00.000Z'


def answer(setup, method, path, req):
    n = setup[len(P):]
    if path == '/v1/friends':
        return 200, {'ok': True, 'friends': [WHO]}
    if path == '/v1/exchanges' and n in FORM:
        return 200, {'ok': True, 'exchanges': []}
    if path == '/v1/exchanges':
        mine = {'by': 'me', 'step': 'share', 'words': 'I hope the mango tree has fruit by now, and that we have met.', 'card': None, 'at': AT, 'sign': 'sent'}
        theirs = {'by': 'them', 'step': 'share', 'words': 'By now my bakery has a sign with your word on it.', 'card': None, 'at': AT}
        x = {'id': 'xch_1', 'status': {'invited': 'asked', 'sealed': 'sealed', 'back': 'sealed', 'open': 'completed'}.get(n, 'active'), 'role': 'invited' if n == 'invited' else 'asker', 'length': 'classic', 'matching': 'passport-friends', 'prompt': None,
             'dueAt': '2027-01-07T10:00:00.000Z', 'partner': WHO, 'turns': [mine, theirs] if n == 'open' else [mine] if n in ('mine', 'sealed', 'back') else [], 'next': 'share' if n in ('first', 'theirs') else None,
             'keepInTouch': {'mine': True, 'mutual': True}, 'games': [], 'videoStep': 'open', 'capsule': {'opensAt': '2027-12-24T08:00:00.000Z' if n in ('sealed', 'back', 'open') else None, 'theirsIn': n in ('theirs', 'sealed', 'back', 'open')}}
        return 200, {'ok': True, 'exchanges': [x]}
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n in FORM:
        tid('yuhshi-meet').wait_for()
        # Five or more ways to meet: one field that opens its list.
        if not tid('yuhshi-meet').get_by_role('radio').count():
            tid('yuhshi-meet').get_by_role('button').or_(tid('yuhshi-meet').get_by_role('combobox')).first.click()
        way = {'make': 'passport-friends', 'curiosity': 'shared-curiosity', 'sky': 'sunrise-sunset'}[n]
        tid(f'yuhshi-meet-{way}').click()
        shown = {'make': 'yuhshi-capsule', 'curiosity': 'yuhshi-topic', 'sky': 'yuhshi-sky'}[n]
        tid(shown).wait_for()
        if n == 'make':
            tid(shown).click()
        tid(shown).scroll_into_view_if_needed()
    else:
        tid('exchange-xch_1').wait_for()
        if n == 'back':
            tid('capsule-back-xch_1').click()
        tid({'back': 'capsule-back-yes-xch_1', 'sealed': 'capsule-back-xch_1', 'open': 'exchange-xch_1'}.get(n, 'capsule-xch_1')).scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    n = name[len(P):]
    if n in ('theirs', 'mine', 'sealed', 'back') and page.locator('[data-testid^=turn-xch_1-them]').count():
        return ['something of theirs shows before the Time Capsule opens']
    return []
