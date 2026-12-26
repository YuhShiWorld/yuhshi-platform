"""Welcome Circle (registers/welcome-circle.v1.json). Used by m.py."""
P = 'welcome-'
PAGE = ('none', 'needs', 'questions', 'wrong', 'asked', 'waiting', 'nobody', 'full', 'held', 'declined', 'leave', 'failed')
YUHSHI = ('form', 'theirs', 'yours', 'thanked')
STATES = [(P + n, '/world/welcome', True, P + n) for n in PAGE] + [(P + n, '/yuhshi', True, P + n) for n in YUHSHI]
WHO = {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA3', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'username': 'amara.ngozi.ada.okafor.eze', 'country': 'ZA'}
AT = '2026-12-24T08:00:00.000Z'
ON = ('waiting', 'nobody', 'full', 'held', 'leave')


def answer(setup, method, path, req):
    n = setup[len(P):]
    if path.startswith('/v1/welcome-circle'):
        if n == 'failed':
            return 500, {'ok': False, 'code': 'unavailable', 'message': 'Try again.'}
        if method == 'POST' and n == 'wrong':
            return 400, {'ok': False, 'code': 'invalid', 'message': 'Read the rules once more and answer again.', 'field': 'otherapp'}
        state = 'active' if n in ON else n if n in ('asked', 'declined') else 'none'
        waiting = [{'id': 'xch_1', 'country': 'KR', 'languages': ['ko', 'en']}, {'id': 'xch_2', 'country': 'CD', 'languages': ['fr', 'sw', 'ln', 'pt']}] if n in ('waiting', 'full', 'leave') else []
        return 200, {'ok': True, 'state': state, 'held': n == 'held', 'reason': 'Finish a few more YuhShis first.' if n == 'declined' else None, 'askAgainAt': '2027-01-24T08:00:00.000Z' if n == 'declined' else None,
                     'ageCheck': n == 'needs', 'needs': ['finished', 'days'] if n == 'needs' else [], 'full': n == 'full', 'waiting': waiting}
    if path == '/v1/exchanges':
        if n == 'form':
            return 200, {'ok': True, 'exchanges': [], 'newHere': True}
        mine = {'by': 'me', 'step': 'share', 'words': 'Hello! I just arrived. I bake bread on Sundays.', 'card': None, 'at': AT, 'sign': 'read'}
        theirs = {'by': 'them', 'step': 'share', 'words': 'Welcome! In my street we knock on the wall when the bread is ready.', 'card': None, 'at': AT}
        x = {'id': 'xch_1', 'status': 'active', 'role': 'invited' if n == 'yours' else 'asker', 'length': 'mini', 'matching': 'welcome-circle', 'prompt': None, 'dueAt': '2027-01-07T10:00:00.000Z', 'partner': WHO, 'turns': [mine, theirs],
             'next': 'try', 'keepInTouch': {'mine': False, 'mutual': False}, 'games': [], 'videoStep': 'new', 'welcome': {'mine': n == 'yours', 'thanked': n == 'thanked'}}
        return 200, {'ok': True, 'exchanges': [x]}
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n == 'form':
        tid('yuhshi-meet').wait_for()
        if not tid('yuhshi-meet').get_by_role('radio').count():
            tid('yuhshi-meet').get_by_role('button').or_(tid('yuhshi-meet').get_by_role('combobox')).first.click()
        tid('yuhshi-meet-welcome-circle').click()
        tid('yuhshi-meet').scroll_into_view_if_needed()
    elif n in YUHSHI:
        tid('welcome-xch_1').wait_for()
        tid('welcome-xch_1').scroll_into_view_if_needed()
    else:
        tid('welcome-circle').wait_for()
        if n in ('questions', 'wrong'):
            tid('welcome-join').click()
            tid('welcome-joining').wait_for()
        if n == 'wrong':
            for q, a in (('surname', 'no'), ('slow', 'yes'), ('otherapp', 'yes'), ('money', 'no'), ('report', 'yes')):
                tid(f'welcome-q-{q}-{a}').click()
            tid('welcome-agree').click()
            tid('welcome-send').click()
            tid('welcome-wrong').wait_for()
            tid('welcome-wrong').scroll_into_view_if_needed()
        elif n == 'leave':
            tid('welcome-leave').click()
            tid('welcome-leave-yes').scroll_into_view_if_needed()
        elif n != 'questions':
            shown = {'none': 'welcome-join', 'needs': 'welcome-needs', 'waiting': 'welcome-new-xch_1'}.get(n, f'welcome-{n}')
            tid(shown).wait_for()
            tid(shown).scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    return []
