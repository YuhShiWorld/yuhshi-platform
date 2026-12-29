"""Tutoring: the screen checks (session M5), read by m5.py: what the pretend server says and how each picture is reached."""
from datetime import datetime, timedelta, timezone
from . import m5_insights as ins

C = 'm5-tut'
AT = '/home/lessons/tutoring'
STATES = [(C + n, AT + p, True, C + n) for n, p in [('', ''), ('-filter', ''), ('-none', ''), ('-error', ''), ('-lessons', ''), ('-no-lessons', ''), ('-teach', ''), ('-teach-none', ''), ('-page', ''), ('-page-book', ''), ('-page-full', ''), ('-page-own', ''), ('-lesson', ''), ('-lesson-live', ''), ('-lesson-cancel', ''), ('-lesson-late', ''), ('-lesson-move', ''), ('-lesson-done', ''), ('-lesson-after', ''), ('-edit', ''), ('-edit-paid', ''), ('-week', '/week'), ('-week-day', '/week'), ('-room', '')]]
ZURI = {'userId': 'usr_go1', 'username': 'zuri.wanjiru.kamau', 'displayName': 'Zuri Wanjiru Kamau', 'country': 'KE'}
AMA = {'userId': 'usr_go2', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'}
ABOUT = 'I grew up in Mombasa and have taught my neighbours for ten years. We talk from the first minute, and you leave each lesson with ten words you can use the same day.\n\nBring the place you are going to, or the person you want to talk to.'


def when(days, hour=11, minute=0):
    d = datetime.now(timezone.utc).replace(hour=hour, minute=minute, second=0, microsecond=0) + timedelta(days=days)
    return d.isoformat().replace('+00:00', '.000Z')


TIMES = [when(d, h, m) for d in (2, 3, 7, 9, 10) for h, m in ((9, 0), (9, 30), (10, 0), (13, 30))]


def offer(n=1, **o):
    return {'id': f'tut_{n}', 'title': 'Everyday Swahili, from the first word', 'about': ABOUT, 'subject': 'languages', 'level': 'beginner', 'teaches': 'sw', 'speaks': ['en', 'sw'], 'minutes': 60, 'priceCents': 1500, 'firstFree': True, 'freeNow': True, 'audience': 'public', 'tutor': ZURI, 'yours': False, 'closed': False, 'next': TIMES[0], **o}


OFFERS = [offer(), offer(2, title='Maths for people who think they can’t do maths', about='', subject='maths', level='any', teaches=None, speaks=['en', 'fr', 'pt'], minutes=45, priceCents=None, firstFree=False, tutor={**AMA, 'displayName': 'Kwabena Osei Tutu Agyeman-Prempeh', 'username': 'kwabena.osei.tutu.agyeman'}, next=TIMES[4])]


def lesson(n=1, **o):
    return {'id': f'tls_{n}', 'offerId': 'tut_1', 'title': 'Everyday Swahili, from the first word', 'minutes': 60, 'startsAt': TIMES[1], 'youTeach': False, 'with': ZURI, 'wish': 'I’m going to Mombasa in May and want to talk with my partner’s grandmother.', 'after': None, 'live': False, 'canOpen': False, 'happened': False, 'ended': False, 'cancelled': None, 'changeable': True, 'paid': True, 'orderId': 'ord_1', 'backUntil': when(1, 9, 30), **o}


DONE = {'startsAt': when(-6), 'happened': True, 'ended': True, 'changeable': False}
AFTER = 'Say hello to three people: Habari za asubuhi. Then count your steps to 20.'
LESSONS = [lesson(), lesson(2, youTeach=True, orderId=None, **{'with': AMA}, title='Twi for beginners', startsAt=TIMES[6]), lesson(3, cancelled='tutor', changeable=False, startsAt=TIMES[9]), lesson(4, after=AFTER, **DONE)]


def said(st, method, path):
    k = st[len(C):]
    if path == '/v1/tutoring/offers' and method == 'GET':
        if k == '-error':
            return ins.DOWN
        if k in ('-teach', '-page-own', '-edit', '-edit-paid'):
            return 200, {'ok': True, 'offers': [offer(yours=True, freeNow=False, tutor=AMA, title='Twi for beginners, with songs')]}
        return 200, {'ok': True, 'offers': [] if k in ('-none', '-teach-none') else OFFERS}
    if path == '/v1/tutoring/lessons' and method == 'GET':
        one = {'-lesson-live': lesson(live=True, changeable=False), '-room': lesson(live=True, changeable=False), '-lesson-late': lesson(backUntil=when(-1)), '-lesson-done': lesson(after=AFTER, **DONE), '-lesson-after': lesson(youTeach=True, orderId=None, **{**DONE, 'with': AMA})}.get(k)
        return 200, {'ok': True, 'lessons': [] if k in ('-no-lessons', '-teach-none') else [one] if one else LESSONS}
    if path == '/v1/tutoring/week':
        return 200, {'ok': True, 'week': None if k == '-teach-none' else {'zone': 'Africa/Nairobi', 'paused': False, 'week': [{'day': 1, 'from': '09:00', 'to': '12:00'}, {'day': 1, 'from': '14:00', 'to': '17:30'}, {'day': 3, 'from': '18:00', 'to': '24:00'}]}}
    if path.startswith('/v1/tutoring/offers/') and method == 'GET':
        own = k in ('-page-own', '-edit', '-edit-paid')
        return 200, {'ok': True, 'offer': offer(yours=True, freeNow=False, tutor=AMA, title='Twi for beginners, with songs') if own else offer(freeNow=False), 'times': [] if k == '-page-full' else TIMES, 'paused': False, 'lessons': [] if k == '-page-full' else [lesson(2, youTeach=True, **{'with': ZURI})] if own else [lesson()]}
    if path.endswith('/times'):
        return 200, {'ok': True, 'times': TIMES[2:]}
    if path.endswith('/translate'):
        return 200, {'ok': True, 'said': []}
    if path.endswith('/here'):
        return 200, {'ok': True, 'here': False}
    if path.startswith('/v1/tutoring/lessons/'):
        me = {'userId': 'usr_me', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH', 'isHost': False, 'isYou': True}
        room = {'eventId': 'tls_1', 'title': 'Everyday Swahili, from the first word', 'live': True, 'youAreHost': False, 'youInRoom': True, 'youOnStage': True, 'yourHand': False, 'youInvited': False, 'stage': [{**ZURI, 'isHost': True, 'isYou': False}, me], 'hands': [], 'inRoom': None}
        if path.endswith(('/enter', '/room')):
            return 200, {'ok': True, 'room': room}
        if path.endswith('/pass'):
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Tutoring rooms are not open yet. Try again soon.'}
        if method == 'GET':
            return 200, {'ok': True, 'lesson': said(st, 'GET', '/v1/tutoring/lessons')[1]['lessons'][0]}
    return None


def prepare(page, setup):
    k = setup[len(C):]
    tid = page.get_by_test_id
    show = ins.show
    if k == '-week' or k == '-week-day':
        tid('week-zone').wait_for()
        if k == '-week-day':
            tid('week-day-1').click()
            tid('week-range-2').wait_for()
            # The hours of a day, all in view (rule "day-pick").
            tid('week-from-1-menu').click()
        return
    if k == '-error':
        return tid('tutor-problem').wait_for()
    if k == '-none':
        return tid('tutor-none').wait_for()
    tid('tutor-tut_1').or_(tid('tutor-none')).first.wait_for()
    if k in ('-lessons', '-no-lessons') or k.startswith('-lesson') or k == '-room':
        tid('tutor-tab-lessons').click()
        if k == '-no-lessons':
            return tid('tutor-none').wait_for()
        tid('lesson-tls_1').wait_for()
        if k == '-lessons':
            return
        tid('lesson-tls_1').click()
        tid('lesson-when').wait_for()
        if k == '-room':
            tid('lesson-go-in').click()
            tid('event-stage').wait_for()
        elif k == '-lesson-move':
            show(page, 'lesson-move')
            tid('lesson-move').click()
            tid('lesson-move-yes').wait_for()
        elif k in ('-lesson-cancel', '-lesson-late'):
            show(page, 'lesson-cancel')
            tid('lesson-cancel').click()
            tid('lesson-cancel-yes').wait_for()
        elif k == '-lesson-done':
            show(page, 'lesson-practise')
        elif k == '-lesson-after':
            show(page, 'lesson-after-save')
        return
    if k == '-filter':
        tid('tutor-filter').click()
        tid('tutor-filter-done').wait_for()
    elif k.startswith('-teach') or k in ('-page-own', '-edit', '-edit-paid'):
        tid('tutor-tab-teach').click()
        tid('tutor-week').wait_for()
        if k in ('-page-own', '-edit-paid'):
            show(page, 'tutor-open-tut_1')
            tid('tutor-open-tut_1').click()
            tid('tutor-title').wait_for()
        if k == '-edit-paid':
            show(page, 'tutor-edit')
            tid('tutor-edit').click()
            tid('teach-title').wait_for()
            show(page, 'teach-first-free')
        if k == '-edit':
            tid('tutor-add').click()
            tid('teach-title').wait_for()
    elif k.startswith('-page'):
        tid('tutor-open-tut_1').click()
        tid('tutor-title').wait_for()
        if k == '-page-book':
            show(page, 'tutor-take')
        if k == '-page-full':
            show(page, 'tutor-no-times')
