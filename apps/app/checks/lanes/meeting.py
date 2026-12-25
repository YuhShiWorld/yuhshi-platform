"""First meetings (registers/meeting.v1.json): video by mutual yes, covered photos and videos, and the comfort choices. Used by m.py."""
P = 'meeting-'
STATES = [(P + n, '/yuhshi', True, P + n) for n in ('new', 'asked', 'waiting', 'open')] + [(P + n, '/settings/safety', True, P + n) for n in ('comfort', 'comfort-skip', 'comfort-failed')]
WHO = {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA3', 'displayName': 'Priya Raghunathan', 'username': 'priya.r', 'country': 'IN'}
AT = '2026-12-24T08:00:00.000Z'


def answer(setup, method, path, req):
    n = setup[len(P):]
    if path == '/v1/exchanges':
        theirs = {'by': 'them', 'step': 'share', 'words': 'This is how we say hello at home.', 'card': None, 'at': AT, 'photo': {'id': 'pho_2', 'status': 'shown'}, 'video': {'id': 'med_4', 'status': 'shown', 'seconds': 9, 'aspect': 0.563, 'signed': True}}
        return 200, {'ok': True, 'exchanges': [{'id': 'xch_1', 'status': 'active', 'role': 'partner', 'length': 'quick', 'matching': 'surprise-me', 'prompt': None, 'dueAt': '2026-12-28T10:00:00.000Z', 'turns': [theirs], 'next': 'try', 'keepInTouch': {'mine': False, 'mutual': False}, 'partner': WHO, 'videoStep': n, 'firstMeeting': n == 'new', 'covered': True}]}
    if path == '/v1/me/comfort':
        if n == 'comfort-failed':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}
        return 200, {'ok': True, 'comfort': {'cover': True, 'modest': True, 'sameGender': True, 'skip': ['food', 'gesture', 'insight']}, 'gender': 'woman', 'genderOpen': True}
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n.startswith('comfort'):
        shown = tid('comfort-failed' if n == 'comfort-failed' else 'comfort')
        shown.wait_for()
        if n == 'comfort-skip':
            tid('comfort-skip').click()
            shown = tid('comfort-skip-food')
        shown.scroll_into_view_if_needed()
    else:
        tid('covered-pho_2').wait_for()
        if n in ('asked', 'waiting'):
            tid(f'video-{n}').scroll_into_view_if_needed()
        if n == 'open':
            tid('covered-pho_2-show').click()
            tid('covered-pho_2-cover').scroll_into_view_if_needed()
    page.wait_for_timeout(200)


def check(page, name):
    n = name[len(P):]
    out = []
    if n in ('new', 'asked', 'waiting') and page.locator('[data-testid^=video-player-]').count():
        out.append('a covered video shows before a tap')
    if n == 'new' and not page.get_by_test_id('first-meeting-xch_1').count():
        out.append('nobody is told that the safety team reads this YuhShi')
    return out
