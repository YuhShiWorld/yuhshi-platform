"""Screen checks of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm4-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, '../../../../registers/places.v1.json'), encoding='utf-8') as listed:
    PLACES = [p['code'] for p in json.load(listed)['places']]
LEARN = '/home/lessons'
EXPLORE = '/world/explore'
EXPLORE_EDIT = '/world/explore/details'
DAY = '/world/yuhshi-day'
INVITE = '/profile/invite'
GAMES = '/discover/exchanges'

STATES = [
    ('m4-learn-home', LEARN, True, 'm4-learn-home'),
    ('m4-learn-empty', LEARN, True, 'm4-learn-empty'),
    ('m4-learn-error', LEARN, True, 'm4-learn-error'),
    ('m4-learn-filter', LEARN, True, 'm4-learn-filter'),
    ('m4-learn-courses', LEARN, True, 'm4-learn-courses'),
    ('m4-learn-started', LEARN, True, 'm4-learn-started'),
    ('m4-learn-teaching', LEARN, True, 'm4-learn-teaching'),
    ('m4-lesson', LEARN, True, 'm4-lesson'),
    ('m4-lesson-lower', LEARN, True, 'm4-lesson-lower'),
    ('m4-lesson-controls', LEARN, True, 'm4-lesson-controls'),
    ('m4-lesson-questions', LEARN, True, 'm4-lesson-questions'),
    ('m4-lesson-asking', LEARN, True, 'm4-lesson-asking'),
    ('m4-lesson-ratings', LEARN, True, 'm4-lesson-ratings'),
    ('m4-lesson-details', LEARN, True, 'm4-lesson-details'),
    ('m4-lesson-public', LEARN, True, 'm4-lesson-public'),
    ('m4-course', LEARN, True, 'm4-course'),
    ('m4-course-paid', LEARN, True, 'm4-course-paid'),
    ('m4-course-checkout', LEARN, True, 'm4-course-checkout'),
    ('m4-course-bought', LEARN, True, 'm4-course-bought'),
    ('m4-course-mine', LEARN, True, 'm4-course-mine'),
    ('m4-course-details', LEARN, True, 'm4-course-details'),
    ('m4-course-public', LEARN, True, 'm4-course-public'),
] + [(f'm4-class-{x}', LEARN, True, f'm4-class-{x}') for x in ('next', 'coming', 'sheet', 'first', 'live', 'mine', 'mine-sheet', 'plan', 'cancel')] + [(f'm4-days-{x}', '/world/roots' if x.startswith('around') else '/world/countries', True, f'm4-days-{x}') for x in ('place', 'all', 'sheet', 'moves', 'around', 'around-sheet')
] + [(f'm4-explore-{x}', EXPLORE_EDIT if x in ('offer', 'offer-paid') else EXPLORE, True, f'm4-explore-{x}') for x in (
    'home', 'empty', 'error', 'filter', 'booked', 'hosting', 'page', 'page-lower', 'booked-page', 'place', 'move', 'join', 'paid', 'paid-place', 'paid-late', 'cancelled', 'hosted', 'hosted-sheet', 'time', 'cancel', 'report', 'offer', 'offer-paid')] + [(f'm4-day-{x}', {'card-world': '/world'}.get(x, DAY), True, f'm4-day-{x}') for x in ('card-world', 'far', 'soon', 'soon-reminding', 'on', 'on-lower', 'on-stamped', 'paused', 'offline', 'stamp', 'recap', 'recap-empty')]
STATES += [(f'm4-invite-{x}', INVITE, True, f'm4-invite-{x}') for x in ('new', 'covers', 'age', 'note', 'error')]

STATES += [(f'm4-spin-{x}', '/world/spin', True, f'm4-spin-{x}') for x in ('start', 'landed', 'plain')] + [(f'm4-quiz-{x}', '/world/quiz', True, f'm4-quiz-{x}') for x in ('start', 'flag', 'phone', 'greeting', 'time', 'said', 'end')]
STATES += [(f'm4-group-{x}', '/world/group', True, f'm4-group-{x}') for x in ('ask', 'age', 'waiting', 'clue', 'written', 'guess', 'done', 'wings', 'wing-pick', 'ended', 'error', 'report', 'leave')]

# Every door (thing-address.ts, shared-link.ts): what couldn't be loaded says so, and a shared address opens over YuhHome.
DOORS = {'events': ('/world/events', '/v1/events', 'events-problem'), 'spaces': ('/world/spaces', '/v1/spaces', 'spaces-problem'), 'live': ('/home/live', ('/v1/pub/live', '/v1/events'), 'live-problem'), 'passport': ('/world/passport', '/v1/passport', 'passport-problem'), 'phrases': ('/phrasebook', '/v1/me/phrases', 'my-phrases-problem'), 'world': ('/world', '/v1/passport', 'home-passport-problem'), 'changed': ('/home/lessons/course/details?id=crs_1', '/v1/learn/courses', 'being-changed-problem'), 'gone': ('/glint/abcd2345', '/v1/shared/', 'shared-gone'), 'failed': ('/yarn/abcd2345', '/v1/shared/', 'shared-failed'), 'person': ('/@kofi.boateng', '/v1/people/by-username/', 'person-keep-up')}
STATES += [(f'm4-door-{x}', d[0], True, f'm4-door-{x}') for x, d in DOORS.items()]
STATES += [(f'm4-kin-{x}', '/discover/interests', True, f'm4-kin-{x}') for x in ('feed', 'thread', 'answering', 'kind', 'reader', 'report', 'error', 'arrived')]


def mounted(screen, part):
    return part in open(os.path.join(HERE, '..', '..', 'src', 'screens', screen), encoding='utf-8').read()


# These are looked at once M's own screens show them (claude/patches/m4-invite-doors.patch and m4-games-doors.patch).
if mounted('Yuhshi.tsx', '<SwapGame'):
    STATES += [(f'm4-game-{x}', GAMES, True, f'm4-game-{x}') for x in ('offer', 'choose', 'act', 'draw', 'drawn', 'sound', 'lines', 'dish', 'move', 'guess', 'guess-line', 'guess-dish', 'said', 'card')]
if mounted('Yuhshi.tsx', '<TurnWing'):
    STATES += [(f'm4-wing-{x}', GAMES, True, f'm4-wing-{x}') for x in ('offer', 'choose', 'given', 'back', 'theirs')]
# Lenses and backgrounds in calls and lives: each stage is reached by its own state, then `call_lens` goes on.
STATES += [('m4-ask-space', '/world/spaces', True, 'space-room-listener')]
CALLS = {'now-call-ready': 'sheet', 'now-call': 'on', 'group-call': 'sheet', 'group-ten': 'on', 'pub-host': 'on', 'pub-people': 'sheet', 'event-room-host': 'on', 'space-room-host': 'sheet'}
if mounted('Now.tsx', '<LensSheet'):
    STATES += [(f'm4-call-lens-{x}', at, True, x) for x, at in {'now-call-ready': '/now', 'now-call': '/now', 'group-call': '/discover', 'group-ten': '/discover', 'pub-host': '/keepups', 'pub-people': '/keepups', 'event-room-host': '/world/events', 'space-room-host': '/world/spaces'}.items()]
if mounted('../create/video/VideoEditor.tsx', '<LensPanel'):
    STATES += [(f'm4-lens-{x}', '/discover' if x.startswith('camera') else '/yuhshi', True, f'm4-lens-{x}') for x in ('camera', 'camera-on', 'camera-rail', 'video', 'video-hello', 'video-none', 'quick', 'photo', 'culture', 'tell', 'camera-back', 'video-back', 'photo-back')]
if mounted('Shell.tsx', '<InviteHost'):
    STATES += [(f'm4-invite-{x}', '/world', True, f'm4-invite-{x}') for x in ('from', 'told')]

ASKS = ('poll', 'poll-sheet', 'outcome', 'shown', 'word', 'word-sheet', 'report', 'host', 'host-poll', 'host-new', 'host-say', 'game', 'game-guess', 'game-sheet', 'game-answer', 'game-pair', 'host-game', 'host-game-end', 'host-game-new')
PARTIES = ('watch', 'cannot', 'host', 'choose', 'asked')
with open(os.path.join(HERE, '..', '..', 'src', 'calls', 'EventStage.tsx'), encoding='utf-8') as stage:
    if '<WatchTogether' in stage.read():
        STATES += [(f'm4-ask-{x}', '/world/events' if x in ('word', 'word-sheet', 'host-say', 'game-guess', 'host-game', 'host-game-end') else '/keepups', True, f'm4-ask-{x}') for x in ASKS] + [(f'm4-party-{x}', '/world/events', True, f'm4-party-{x}') for x in PARTIES]

# YuhDuet (registers/duets.v1.json; claude/patches/m4-duet-doors.patch puts its doors in M's and M2's screens).
DUETS = ('list', 'empty', 'error', 'play', 'no')
DUET_TAKES = ('ready', 'stacked', 'wide', 'count', 'recording', 'camera-off', 'refused', 'more', 'seen', 'allow', 'post')
STATES += [(f'm4-duet-{x}', '/discover/duets', True, f'm4-duet-{x}') for x in DUETS]
if mounted('Shell.tsx', '<DuetHost'):
    STATES += [(f'm4-duet-{x}', '/discover/mine' if x == 'allow' else '/discover', True, f'm4-duet-{x}') for x in DUET_TAKES]

KOFI = {'userId': 'usr_k', 'username': 'kofi.boateng', 'displayName': 'Kofi Boateng', 'country': 'GH'}
AMARA = {'userId': 'usr_o', 'username': 'amara.okafor', 'displayName': 'Amara Okafor', 'country': 'NG'}


def lesson(i, title, seconds, steps=1, subject='languages', level='beginner', teacher=KOFI, rating=None, progress=None, mine=False, status=None, lang='en'):
    return {'id': f'vid_l{i}', 'title': title, 'language': lang, 'seconds': seconds, 'steps': steps, 'subject': subject, 'level': level, 'aspect': 16 / 9, 'still': True, 'tint': '#5141D7', 'captions': ['en'], 'signed': False,
            'teacher': teacher, 'rating': rating, 'youTeach': mine, 'status': status, 'progress': progress}


def lessons(mine=False):
    return [
        lesson(1, 'Greetings in Twi: morning, evening and meeting an elder', 720, 2, rating=4.7, progress={'at': 380, 'finishedSteps': [0], 'finished': False}, mine=mine),
        lesson(2, 'Jollof rice, step by step', 540, 1, 'cooking', 'any', AMARA, 4.9, {'at': 540, 'finishedSteps': [0], 'finished': True}, mine),
        lesson(3, 'Numbers at the market', 360, 1, 'languages', 'intermediate', KOFI, None, None, mine, 'checking' if mine else None),
        lesson(4, 'Your first kente pattern', 1240, 4, 'crafts', 'beginner', KOFI, None, None, mine),
    ]


def course(paid=False, mine=False, joined=False):
    ls = [{**x, 'open': not paid or joined or k == 0, 'preview': k == 0} for k, x in enumerate(lessons(mine))]
    return {'id': 'crs_1', 'title': 'Everyday Twi for visitors', 'about': 'A calm first week of Twi: greet people the right way, buy fruit at the market and say thank you.', 'subject': 'languages', 'level': 'beginner', 'language': 'en',
            'outcomes': ['Greet an elder with respect', 'Count and bargain at the market', 'Say thank you in three ways'], 'audience': 'everyone', 'priceCents': 1200 if paid else None, 'link': 'https://yuhshi.com/courses/everyday-twi-k7fq2m9x',
            'teacher': KOFI, 'youTeach': mine, 'status': 'refused' if mine and paid else 'draft' if mine else 'open', 'reason': 'The sound is very quiet in “Numbers at the market”.' if mine else None, 'previewId': 'vid_l1' if paid else None, 'lessonCount': 4, 'seconds': 2860,
            'still': 'vid_l1', 'joined': joined, 'bought': paid and joined, 'orderId': 'ord_1' if paid and joined else None, 'finished': False, 'share': 0.25 if joined else 0, 'rating': 4.8, 'learners': None, 'lessons': ls, 'ratings': {'average': 4.8, 'yours': None}, 'next': 'vid_l1'}


def live_classes(st):
    """A YuhShi Course's live classes: the next one, one that is on, one that was cancelled, with a long title among them."""
    def one(i, title, day, **more):
        return {'id': f'lcl_{i}', 'title': title, 'about': 'Bring three prices from a market near you, and we bargain together.', 'minutes': 60, 'startsAt': f'2027-01-{day:02d}T18:00:00.000Z', 'live': False, 'canOpen': False, 'cancelled': False, 'removed': False, **more}
    mine = st in ('m4-class-mine', 'm4-class-mine-sheet', 'm4-class-plan', 'm4-class-cancel')
    return [one(1, 'Bargaining at the market', 9, live=st == 'm4-class-live', canOpen=mine and st == 'm4-class-mine'), one(2, 'Greeting elders, neighbours and people you meet for the first time', 16), one(3, 'Songs for the evening', 23, cancelled=True)]


def whole(mine=False):
    return {**lessons(mine)[0], 'about': 'How people in Ghana greet each other through the day, and what to say when you meet someone older.', 'outcomes': ['Say good morning and good evening', 'Greet an elder with respect'],
            'chapters': [{'title': 'Good morning', 'at': 20}, {'title': 'Good evening', 'at': 190}, {'title': 'Meeting an elder', 'at': 372}], 'stepList': [{'title': 'Morning and evening', 'from': 0, 'to': 360}, {'title': 'Meeting an elder', 'from': 360, 'to': 720}],
            'access': 'teacher' if mine else 'free', 'copies': {'main': {'bytes': 9_400_000, 'height': 720}, 'small': None}, 'captionTracks': {'original': 'en', 'tracks': [{'lang': 'en', 'cues': [{'s': 0, 'e': 720, 't': 'Maakye. Good morning.'}]}]}, 'loudness': None,
            'visibility': 'everyone' if mine else None, 'link': 'https://yuhshi.com/lessons/greetings-in-twi-k7fq2m9x', 'keepingUp': False, 'listed': False, 'ratings': {'average': 4.7, 'yours': None}, 'courses': [{'id': 'crs_1', 'title': 'Everyday Twi for visitors', 'next': 'vid_l3'}], 'finishedBy': 37 if mine else None}


QUESTIONS = [
    {'id': 'lqn_1', 'step': 1, 'words': 'Do I greet an elder first, or wait for them to speak?', 'at': '2026-12-20T09:00:00.000Z', 'edited': False, 'by': {'userId': 'usr_a', 'name': 'Ana Souza', 'username': 'ana.souza'}, 'isYou': False, 'canEdit': False,
     'answer': {'words': 'You greet first. A small bow and your right hand are enough.', 'at': '2026-12-20T10:00:00.000Z', 'by': {'userId': 'usr_k', 'name': 'Kofi Boateng', 'username': 'kofi.boateng'}}},
    {'id': 'lqn_2', 'step': 0, 'words': 'Is “maakye” used after midday too?', 'at': '2026-12-22T09:00:00.000Z', 'edited': True, 'by': {'userId': 'usr_1', 'name': 'Ama Mensah', 'username': 'ama.mensah'}, 'isYou': True, 'canEdit': True, 'answer': None},
]


def time(i, day, **more):
    return {'id': f'exs_{i}', 'startsAt': f'2027-01-{day:02d}T18:00:00.000Z', 'live': False, 'canOpen': False, 'cancelled': False, 'ended': False, 'booked': False, 'removed': False, 'full': False, 'guests': None, **more}


def experience(i=1, **more):
    return {'id': f'exp_{i}', 'title': 'Jollof rice from my kitchen in Accra, start to finish', 'about': 'Cook along with me. I show every step from the market bag to the plate, and we eat together at the end.', 'kind': 'cook-along', 'place': 'GH', 'language': 'en', 'minutes': 90, 'groupSize': 6,
            'ready': ['2 cups of long-grain rice', '4 tomatoes and 1 red pepper', 'A pot with a lid'], 'priceCents': None, 'audience': 'public', 'host': {**KOFI, 'displayName': 'Ama Mensah', 'username': 'ama.mensah'}, 'youHost': False, 'closed': False, 'cover': True, 'reminds': False,
            'sessions': [time(1, 9), time(2, 10, full=True), time(3, 16)], **more}


def experiences(st):
    if st == 'm4-explore-hosting' or st in HOSTED:
        guests = [{**AMARA}, {'userId': 'usr_a', 'username': 'ana.souza', 'displayName': 'Ana Souza', 'country': 'BR'}]
        return [experience(youHost=True, sessions=[time(1, 9, guests=guests, live=True), time(2, 10, guests=[]), time(3, 16, guests=guests)])]
    if st in ('m4-explore-booked', 'm4-explore-booked-page', 'm4-explore-place', 'm4-explore-move'):
        return [experience(sessions=[time(1, 9, booked=True), time(2, 10, full=True), time(3, 16)])]
    if st == 'm4-explore-join':
        return [experience(sessions=[time(1, 9, booked=True, live=True), time(3, 16)])]
    if st == 'm4-explore-paid':
        return [experience(priceCents=1200)]
    if st in ('m4-explore-paid-place', 'm4-explore-paid-late'):
        return [experience(priceCents=1200, sessions=[time(1, 9, booked=True, orderId='ord_1', backUntil='2027-01-08T18:00:00.000Z' if st == 'm4-explore-paid-place' else '2026-01-08T18:00:00.000Z', moneyBack=False), time(3, 16)])]
    if st == 'm4-explore-cancelled':
        return [experience(closed=True, priceCents=1200, sessions=[time(1, 9, booked=True, cancelled=True, orderId='ord_1', backUntil=None, moneyBack=True)])]
    return [experience(), experience(2, title='A walk through the old town of Oaxaca at sunset', kind='virtual-tour', place='MX', language='es', minutes=45, host={'userId': 'usr_s', 'username': 'sofia.ramirez', 'displayName': 'Sofía Ramírez', 'country': 'MX'}, sessions=[time(4, 11, live=True)]),
            experience(3, title='Learn three songs on the mbira', kind='workshop', place='ZW', priceCents=1500, cover=False, host={'userId': 'usr_t', 'username': 'tendai.moyo', 'displayName': 'Tendai Moyo', 'country': 'ZW'}, sessions=[time(5, 12)])]



NOTE = 'Come and meet the world with me. The first person I met taught me to say good morning in Portuguese.'


def invite(i, note, cover='plain'):
    return {'id': f'inv_{i}', 'code': f'k7m2p9q{i}', 'note': note, 'cover': cover, 'link': f'https://yuhshi.com/invite/k7m2p9q{i}', 'at': '2026-12-20T10:00:00.000Z', 'endsAt': '2027-03-20T10:00:00.000Z'}


def invite_answer(st, method, path):
    x = st[len('m4-invite-'):]
    if x == 'error':
        return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t answer just now. Try again in a minute.'}
    if path.startswith('/v1/invites/from/'):
        return 200, {'ok': True, 'invite': {'name': 'Kofi Boateng', 'country': 'GH', 'note': NOTE, 'cover': 'waves'}, 'person': KOFI}
    if x == 'note' and method == 'POST':
        return 422, {'ok': False, 'code': 'invalid', 'field': 'note', 'message': 'A note can’t share phone numbers, addresses, other apps or payment details.'}
    has = x == 'covers'
    return 200, {'ok': True, 'covers': ['plain', 'dawn', 'sky', 'waves', 'weave'] if has else ['plain'], 'invites': [invite(2, NOTE, 'weave'), invite(3, None)] if has else [], 'joined': [KOFI, {**AMARA, 'displayName': 'Fatoumata Diallo-Christensen', 'username': 'fatou.diallo', 'country': 'SN'}] if has else []}


def invites(page, tid, x):
    if x in ('from', 'told'):
        tid('invite-tell').wait_for()
        if x == 'told':
            tid('invite-tell').click()
            tid('invite-told').wait_for()
        return
    if x == 'error':
        return tid('invite-problem').wait_for()
    tid('invite-make').wait_for()
    if x == 'covers':
        tid('invite-cover-sky').click()
        tid('invite-inv_2').wait_for()
    elif x == 'age':
        tid('invite-age').wait_for()
    elif x == 'note':
        # As a person does it: tap and type on a touch screen, click with a mouse.
        press = (lambda t: t.tap()) if page.evaluate("() => 'ontouchstart' in window") else (lambda t: t.click())
        press(tid('invite-note'))
        page.keyboard.type('Write to me on +233 24 123 4567')
        press(tid('invite-make'))
        page.get_by_text('A note can’t share').first.wait_for()


# YuhShi Day: the clock is set to the moment each picture is about.
DAY_AT = {'far': '2026-12-24T18:00:00Z', 'soon': '2027-10-02T12:18:00Z', 'soon-reminding': '2027-10-02T12:18:00Z', 'recap': '2027-10-10T08:00:00Z', 'recap-empty': '2027-10-10T08:00:00Z'}
STAMP = {'year': 2027, 'yours': 'GH', 'theirs': 'BR', 'at': '2027-10-09T09:20:00.000Z', 'with': 'Lucas'}


def day_answer(st, path):
    x = st[len('m4-day-'):]
    if x == 'offline':
        return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t answer just now.'}
    has = x in ('on-stamped', 'stamp', 'recap')
    if path == '/v1/day/recap':
        people = [{'userId': 'usr_l', 'name': 'Lucas Almeida', 'username': 'lucas.almeida', 'country': 'BR', 'minutes': 18, 'keepingUp': False}, {'userId': 'usr_y', 'name': 'Yuki Tanaka', 'username': 'yuki.tanaka', 'country': 'JP', 'minutes': 9, 'keepingUp': True}, {'userId': 'usr_f', 'name': 'Fatoumata Diallo-Christensen', 'username': 'fatou.diallo', 'country': 'SN', 'minutes': None, 'keepingUp': False}] if has else []
        return 200, {'ok': True, 'year': 2027, 'date': '2027-10-09', 'exchanges': 4 if has else 0, 'countries': ['BR', 'JP', 'SN'] if has else [], 'phrases': 7 if has else 0, 'stamp': STAMP if has else None, 'people': people, 'next': '2028-10-14'}
    if path == '/v1/day/shelf':
        return 200, {'ok': True, 'items': ['lst_1', 'lst_2'], 'lessons': ['vid_l1']}
    if path == '/v1/day/remind':
        return 200, {'ok': True, 'remind': True}
    phase = 'soon' if x.startswith('soon') else 'far' if x == 'far' else 'after' if x.startswith('recap') else 'on'
    return 200, {'ok': True, 'year': 2027, 'date': '2027-10-09', 'timeZone': 'Africa/Accra', 'phase': phase, 'remind': x == 'soon-reminding', 'paused': ['live', 'exchange'] if x == 'paused' else [], 'stamp': STAMP if has else None, 'todo': {'exchange': has, 'phrase': True, 'mission': False} if phase == 'on' else None}


def day(page, tid, x):
    if x.startswith('card-'):
        tid('day-card').first.wait_for()
        return tid('day-card').first.scroll_into_view_if_needed()
    if x in ('far', 'soon', 'soon-reminding'):
        tid('day-count').wait_for()
        if x == 'soon-reminding':
            tid('day-reminding').wait_for()
        # The picture shows the countdown, which is what these states are about.
        return tid('day-count').scroll_into_view_if_needed()
    if x.startswith('recap'):
        if x == 'recap':
            tid('day-keep-going').click()
        return tid('day-numbers' if x == 'recap' else 'day-recap').wait_for()
    if x in ('stamp', 'on-stamped'):
        # The stamp opens by itself the first time it is seen.
        tid('day-stamped').wait_for()
        if x == 'on-stamped':
            tid('day-keep-going').click()
            tid('day-stamp-open').first.wait_for()
        return
    tid('day-yours').wait_for()
    if x == 'paused':
        tid('day-paused').wait_for()
    if x == 'offline':
        tid('day-offline').wait_for()
    if page.locator('[data-testid^=day-stamp-] svg, [data-testid=day-stamped] svg polygon').count() == 0 and x != 'paused':
        raise AssertionError('the stamp is not drawn')
    if x == 'on-lower':
        tid('day-shelf').wait_for()
        tid('day-shelf').scroll_into_view_if_needed()


def game_answer(st, method, path):
    x = st[len('m4-game-'):]
    if path.endswith('/photos'):
        return 201, {'ok': True, 'id': 'pho_9', 'status': 'shown'}
    if path != '/v1/exchanges' or method != 'GET':
        return None
    one = {'id': 'xch_1', 'status': 'active', 'role': 'asker', 'length': 'mini', 'matching': 'explore-unknown', 'prompt': None, 'dueAt': '2027-01-05T10:00:00.000Z', 'turns': [], 'next': 'share', 'games': [], 'keepInTouch': {'mine': False, 'mutual': False}, 'partner': {'userId': 'usr_a', 'displayName': 'Ana Souza', 'username': 'ana.souza', 'country': 'BR'}}
    turn = lambda by, step, words=None: {'by': by, 'step': step, 'words': words, 'card': None, 'at': '2027-01-02T08:00:00.000Z', **({'opened': True, 'editSeconds': 0, 'editsLeft': 5, 'removable': False} if by == 'me' else {})}
    lines = '1. I learned to swim in the river behind our house\n2. We throw white flowers into the sea at New Year\n3. I have never tasted snow'
    game = lambda by, name, choices, answer=None, guess=None: {'by': by, 'game': name, 'choices': choices, 'answer': answer, 'guess': guess, 'tried': answer is not None and (by == 'them' or guess is not None)}
    if x == 'guess':
        one.update(role='partner', next='try', turns=[{**turn('them', 'share'), 'video': {'id': 'med_3', 'status': 'checking', 'seconds': 9, 'aspect': 0.563, 'signed': False}}], games=[game('them', 'guess-word', ['swimming', 'rain', 'elephant', 'drumming'])])
    elif x == 'guess-line':
        one.update(role='partner', next='try', turns=[turn('them', 'share', lines)], games=[game('them', 'two-truths', ['1', '2', '3'])])
    elif x == 'guess-dish':
        one.update(role='partner', next='try', turns=[turn('them', 'share', 'Black beans cooked slowly with smoked meat, served on Saturdays with rice, greens and slices of orange.')], games=[game('them', 'taste-tell', None)])
    elif x == 'said':
        one.update(role='partner', next='share', turns=[turn('them', 'share', lines), turn('me', 'try')], games=[game('them', 'two-truths', ['1', '2', '3'], '2', '2')])
    elif x == 'card':
        one.update(status='completed', next=None, turns=[turn('me', 'share', 'Red rice with a smoky taste, at every wedding'), turn('them', 'try'), turn('them', 'share', lines), turn('me', 'try')], games=[game('me', 'taste-tell', None, 'Jollof rice', 'Paella'), game('them', 'two-truths', ['1', '2', '3'], '2', '1')])
    return 200, {'ok': True, 'exchanges': [one]}


def wing_answer(st, method, path):
    """Wings in a YuhShi: Ana's turns can be answered; `theirs` shows hers on yours, in Portuguese and Yoruba."""
    if path == '/v1/me' and method == 'GET':
        return 200, {'ok': True, 'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'namesSet': True, 'ageChecked': True, 'country': 'NG', 'languages': ['yo', 'pt'], 'signupComplete': True}
    if path != '/v1/exchanges' or method != 'GET':
        return None
    x = st[len('m4-wing-'):]
    status, data = game_answer('m4-game-offer', method, path)
    one = data['exchanges'][0]
    turn = lambda by, step, words, wing=None: {'by': by, 'step': step, 'words': words, 'card': None, 'wing': wing, 'at': '2027-01-02T08:00:00.000Z', **({'opened': True, 'editSeconds': 0, 'editsLeft': 5, 'removable': False} if by == 'me' else {})}
    given = {'kind': 'more', 'lang': 'en', 'form': 0} if x in ('given', 'back') else None
    if x == 'theirs':
        one.update(status='completed', next=None, turns=[turn('me', 'share', 'Ẹ káàárọ̀ means good morning.', {'kind': 'thanks', 'lang': 'pt', 'form': 1}), turn('them', 'try', 'Ẹ káàárọ̀!'), turn('them', 'share', 'Bom dia is ours.', {'kind': 'beautiful', 'lang': 'yo', 'form': 0}), turn('me', 'try', 'Bom dia!', {'kind': 'well-done', 'lang': 'en', 'form': 0})])
    else:
        one.update(role='partner', next='try', turns=[turn('them', 'share', 'We throw white flowers into the sea at New Year.', given)])
    return status, data


def wings(page, tid, x):
    tid('exchange-xch_1').wait_for()
    if x == 'theirs':
        return tid('wing-theirs-xch_1-share').scroll_into_view_if_needed()
    if x == 'given':
        return tid('wing-given-xch_1-share').scroll_into_view_if_needed()
    tid('wing-given-xch_1-share' if x == 'back' else 'wing-open-xch_1-share').click()
    choices = tid('wing-choices-xch_1-share')
    choices.wait_for()
    if x == 'offer':
        tid('wing-beautiful-0').click()
        choices.wait_for(state='hidden')
        return tid('wing-given-xch_1-share').scroll_into_view_if_needed()
    if x == 'back':
        return tid('wing-back-xch_1-share').scroll_into_view_if_needed()
    choices.scroll_into_view_if_needed()


# A made-up picture and words: real culture lenses come only from YuhShi's advisors.
LENS = {'id': 'lns_1', 'name': 'Sample weave of the northern highlands', 'origin': 'A sample people of the highlands', 'meaning': 'A sample meaning, in the words the people who draw it would choose for it.', 'artist': 'A sample artist', 'places': ['CM'], 'way': 'corners', 'aspect': 1.33}
LENS_ART = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><path d="M0 0H400L0 300Z" fill="#F5B942"/><path d="M0 0H300L0 225Z" fill="#5141D7"/><circle cx="70" cy="60" r="36" fill="#20C6B2"/></svg>'


def call_lens(page, setup):
    tid = page.get_by_test_id
    if setup == 'pub-people':
        page.keyboard.press('Escape')
        page.wait_for_timeout(500)
    if not tid('call-lens').count():
        tid('group-more' if setup.startswith('group') else 'now-more' if setup.startswith('now') else 'event-more').click()
        page.wait_for_timeout(500)
    tid('call-lens').click()
    tid('call-lens-sheet').wait_for()
    tid('call-lenses-sparks').click()
    tid('call-backs-' + ('strong' if CALLS[setup] == 'sheet' else 'hills')).click()
    page.wait_for_function("() => !document.querySelector('[data-testid=lens-back-note]')", timeout=20000)
    page.wait_for_timeout(700)
    if CALLS[setup] == 'on':
        page.keyboard.press('Escape')
        page.wait_for_timeout(1200)


def lens_screens(page, tid, x):
    page.route('**/v1/lenses/*/art', lambda route: route.fulfill(status=200, content_type='image/svg+xml', headers={'access-control-allow-origin': '*'}, body=LENS_ART))
    if x.startswith('camera'):
        tid('tab-create').click()
        tid('create').wait_for()
        page.wait_for_timeout(600)
        page.keyboard.press('1')
        page.wait_for_timeout(2900)
        if tid('create-lens').count():
            tid('create-lens').click()
        else:
            tid('create-more').click()
            page.wait_for_timeout(400)
            tid('create-more-lens').click()
        tid('create-lenses').wait_for()
        if x == 'camera':
            return
        if x == 'camera-back':
            tid('create-backs-waves').click()
            page.wait_for_timeout(4000)
        tid('create-lenses-orbit' if x == 'camera-on' else 'create-lenses-evening-lights').click()
        if x == 'camera-rail':
            page.keyboard.press('Escape')
            page.wait_for_timeout(400)
        return
    tid('yuhshi').first.wait_for()
    page.wait_for_function("() => window.yuhshiEditVideo && window.yuhshiEditPhoto")
    if x.startswith('photo'):
        page.evaluate("""() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d'); x.fillStyle = '#7d6a58'; x.fillRect(0, 0, 1200, 900);
          x.fillStyle = '#f6ede4'; x.beginPath(); x.arc(600, 420, 220, 0, 7); x.fill(); void window.yuhshiEditPhoto(c.toDataURL('image/jpeg'), 'exchange'); }""")
        tid('editor-tools').wait_for()
        page.wait_for_timeout(500)
        tid('editor-tools-lens').click()
        if x == 'photo-back':
            tid('editor-backs-night').click()
            return page.wait_for_timeout(4000)
        return tid('editor-lenses-planet').click()
    page.route('**/l20-video.mp4', lambda route: route.fulfill(status=200, content_type='video/mp4', body=open(os.path.join(HERE, '..', 'fixtures', 'portrait-vp9.mp4'), 'rb').read()))
    page.evaluate("(quick) => fetch('/l20-video.mp4').then((r) => r.blob()).then((b) => { void window.yuhshiEditVideo(b, { quick }); })", x == 'quick')
    tid('video-editor-tools').wait_for()
    page.wait_for_timeout(600)
    tid('video-editor-tools-lens').click()
    tid('video-lenses').wait_for()
    if x in ('video', 'quick'):
        tid('video-lenses-' + ('sparks' if x == 'quick' else 'evening-lights')).click()
    if x == 'video-back':
        tid('video-backs-leaves').click()
        page.wait_for_timeout(4000)
    if x == 'video-hello':
        tid('video-lenses-hello').click()
    if x in ('culture', 'tell'):
        tid('video-culture-lenses-lns_1').click()
        tid('lens-about').wait_for()
    if x == 'tell':
        tid('lens-tell').click()
        tid('lens-tell-words').fill('The pattern is the wrong way up')
        tid('lens-tell-send').scroll_into_view_if_needed()


def games(page, tid, x):
    tid('exchange-xch_1').wait_for()
    if x == 'card':
        tid('moment-xch_1').scroll_into_view_if_needed()
        return
    if x.startswith('guess') or x == 'said':
        if x == 'guess':
            tid('game-choices-xch_1').get_by_text('سباحة' if page.evaluate("() => document.documentElement.lang") == 'ar' else 'Swimming').click()
        return tid('game-back-xch_1' if x == 'said' else 'game-guess-xch_1').scroll_into_view_if_needed()
    tid('game-play-xch_1').wait_for()
    if x == 'offer':
        return tid('game-play-xch_1').scroll_into_view_if_needed()
    tid('game-play-xch_1').click()
    tid('game-guess-word').wait_for()
    if x == 'choose':
        return
    tid('game-' + {'act': 'guess-word', 'draw': 'draw-word', 'drawn': 'draw-word', 'sound': 'street-sound', 'lines': 'two-truths', 'dish': 'taste-tell', 'move': 'teach-move'}[x]).click()
    tid('game-clue-xch_1').wait_for()
    page.wait_for_timeout(400)
    if x == 'drawn':
        tid('draw-pulse').click()
        tid('draw-paper').scroll_into_view_if_needed()
        b = tid('draw-paper').bounding_box()
        page.mouse.move(b['x'] + b['width'] * 0.3, b['y'] + b['height'] * 0.3)
        page.mouse.down()
        for i in range(12):
            page.mouse.move(b['x'] + b['width'] * (0.3 + i * 0.035), b['y'] + b['height'] * (0.3 + (i % 4) * 0.1))
        page.mouse.up()
        page.wait_for_timeout(150)
    if x == 'lines':
        for i, t in enumerate(('I have four sisters', 'I walk to work', 'We share the first yam together')):
            tid(f'game-line-{i + 1}').fill(t)
    if x == 'dish':
        tid('game-dish').fill('Jollof rice')
        tid('game-tell').fill('Red rice with a smoky taste, at every wedding')


def group_answer(st, method, path):
    x = st[len('m4-group-'):]
    if x == 'error':
        return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t answer just now. Try again in a minute.'}
    if '/photos/' in path or method != 'GET':
        return 200, {'ok': True, 'waitingSince': None, 'groups': []}
    if x in ('ask', 'age'):
        return 200, {'ok': True, 'waitingSince': None, 'groups': []}
    if x == 'waiting':
        return 200, {'ok': True, 'waitingSince': '2027-01-04T10:00:00.000Z', 'groups': []}
    ready = lambda u: x in ('done', 'wings', 'wing-pick', 'ended') or u in ('usr_k', 'usr_1' if x == 'written' else '')
    who = [('usr_1', 'Ama Mensah', 'ama.mensah', 'NG'), ('usr_a', 'Ana Souza', 'ana.souza', 'BR'), ('usr_f', 'Fatoumata Diallo-Christensen', 'fatou.diallo', 'SN'), ('usr_k', 'Kofi Boateng', 'kofi.boateng', 'GH')]
    lines = '1. I learned to swim in the river behind our house\n2. We throw white flowers into the sea at New Year\n3. I have never tasted snow'
    mine = {'of': 'usr_1', 'words': '1. We share the first yam together\n2. I have four sisters\n3. I walk to work', 'photo': None, 'choices': ['1', '2', '3'], 'guess': None, 'answer': '1', 'guesses': [], 'wing': None, 'wings': []}
    game, clues = 'two-truths', []
    if x == 'clue':
        game = 'taste-tell'
    elif x == 'written':
        clues = [mine]
    elif x in ('guess', 'report', 'leave'):
        clues = [mine, {'of': 'usr_a', 'words': lines, 'photo': None, 'choices': ['1', '2', '3'], 'guess': None, 'answer': None, 'guesses': [], 'wing': None, 'wings': []}, {'of': 'usr_k', 'words': lines, 'photo': None, 'choices': ['1', '2', '3'], 'guess': '3', 'answer': '2', 'guesses': [], 'wing': {'kind': 'well-done', 'lang': 'sw', 'form': 0}, 'wings': []}]
    elif x in ('done', 'wings', 'wing-pick'):
        clues = [{**mine, 'wings': [{'by': 'usr_a', 'wing': {'kind': 'thanks', 'lang': 'pt', 'form': 1}}, {'by': 'usr_f', 'wing': {'kind': 'beautiful', 'lang': 'fr', 'form': 0}}], 'guesses': [{'by': 'usr_a', 'guess': '1'}, {'by': 'usr_f', 'guess': '3'}]}, {'of': 'usr_a', 'words': lines, 'photo': None, 'choices': ['1', '2', '3'], 'guess': '2', 'answer': '2', 'guesses': [{'by': 'usr_k', 'guess': '1'}], 'wing': None, 'wings': []}]
    status = {'clue': 'clues', 'written': 'clues', 'done': 'done', 'wings': 'done', 'wing-pick': 'done', 'ended': 'ended'}.get(x, 'guesses')
    return 200, {'ok': True, 'waitingSince': None, 'groups': [{'id': 'grp_1', 'game': game, 'status': status, 'dueAt': '2027-01-05T10:00:00.000Z', 'clues': clues, 'people': [{'userId': u, 'displayName': n, 'username': h, 'country': c, 'isYou': u == 'usr_1', 'ready': ready(u)} for u, n, h, c in who]}]}


def group_round(page, tid, x):
    first = {'ask': 'group-join', 'age': 'group-age', 'waiting': 'group-waiting', 'error': 'group-problem'}.get(x, 'group-host')
    tid(first).wait_for()
    if x == 'guess':
        tid('group-guess-usr_a').scroll_into_view_if_needed()
    if x == 'wings':
        tid('wing-theirs-usr_a').wait_for()
        tid('group-mine').scroll_into_view_if_needed()
    if x == 'wing-pick':
        tid('wing-open-usr_a').click()
        tid('wing-choices-usr_a').scroll_into_view_if_needed()
    if x == 'report':
        tid('group-report-usr_a').click()
        tid('group-report-send').wait_for()
    if x == 'leave':
        tid('group-leave').click()
        tid('group-leave-yes').wait_for()


QUIZ_KIND = {'flag': ('Whose flag', 'لمن هذا'), 'phone': ('phone numbers', 'أرقام هواتف'), 'greeting': ('In which language', 'بأي لغة'), 'time': ('right now', 'أين الساعة')}


def world_games(page, tid, setup):
    if setup.startswith('m4-spin-'):
        tid('spin-go').wait_for()
        if setup == 'm4-spin-start':
            return
        # A place with a greeting, and one without: both have to look whole.
        for _ in range(60):
            tid('spin-go').click()
            tid('spin-landed').wait_for()
            if (tid('spin-hear').count() > 0) == (setup == 'm4-spin-landed'):
                return
        raise AssertionError('no such place in 60 spins')
    tid('quiz-start').click() if setup != 'm4-quiz-start' else tid('quiz-start').wait_for()
    x = setup[len('m4-quiz-'):]
    if x == 'start':
        return
    for _ in range(12):
        ask = tid('quiz-ask').inner_text()
        if x in QUIZ_KIND and any(k in ask for k in QUIZ_KIND[x]):
            return
        page.locator('[data-testid^=quiz-choice-]').first.click()
        tid('quiz-said').wait_for()
        if x == 'said':
            return tid('quiz-next').scroll_into_view_if_needed()
        tid('quiz-next').click()
        if tid('quiz-again').count():
            if x == 'end':
                return
            tid('quiz-again').click()
    raise AssertionError('that question never came')


# Spin and the quiz pick a place at random, so one picture proves little: every place's name is put where a place's name
# shows, in the page's language, and none may break inside a word (CI met Turkmenistan at 360 px and 200% text).
EVERY_NAME = '''(codes) => {
  const names = new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'region' });
  const all = codes.map((c) => { try { return names.of(c); } catch { return null; } }).filter(Boolean).sort((a, b) => b.length - a.length);
  const longest = (n) => Math.max(...n.split(/[\\s\\-]+/).map((x) => x.length));
  const tried = [...all].sort((a, b) => longest(b) - longest(a)).slice(0, 25);
  const nodes = [], bad = new Set();
  const walk = document.createTreeWalker(document.querySelector('#root'), NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) if (n.parentElement.getClientRects().length && !n.parentElement.closest('[aria-hidden="true"]')) nodes.push(n);
  let places = 0;
  for (const n of nodes) {
    const was = n.data, here = all.find((x) => was.includes(x));
    if (!here) continue;
    places++;
    for (const x of tried) {
      n.data = was.replace(here, x);
      // A name too wide for its line runs off the screen without breaking (CI met Bosnia & Herzegovina as Spin's heading).
      const box = n.parentElement.getBoundingClientRect();
      if (n.parentElement.scrollWidth > n.parentElement.clientWidth + 1 || box.right > innerWidth + 1 || box.left < -1) bad.add(x + ' runs off in ' + (n.parentElement.closest('[data-testid]')?.dataset.testid ?? '?').replace(/-[A-Z]{2}$/, ''));
      for (const m of n.data.matchAll(/[\\p{L}\\p{M}]{4,}/gu)) {
        const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        if (new Set([...r.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size > 1) bad.add(m[0] + ' in ' + (n.parentElement.closest('[data-testid]')?.dataset.testid ?? '?').replace(/-[A-Z]{2}$/, ''));
      }
    }
    n.data = was;
  }
  return { places, bad: [...bad] };
}'''


PAID = ('m4-course-paid', 'm4-course-checkout', 'm4-course-bought')
HOSTED = ('m4-explore-hosted', 'm4-explore-hosted-sheet', 'm4-explore-time', 'm4-explore-cancel')


LONG = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR'}
PRIYA = {'userId': 'usr_go3', 'username': 'priya.r', 'displayName': 'Priya Raman', 'country': 'IN'}
AMA = {'userId': 'usr_1', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'}


def moments(st):
    host = 'host' in st or st == 'm4-party-choose'
    x = st.split('-', 2)[2]
    said = lambda i, who, words, meaning=None, lang=None: {'id': f'ans_{i}', 'words': words, 'meaning': meaning, 'lang': lang, 'by': {'userId': who['userId'], 'name': who['displayName'], 'country': who['country']}}
    ask = None
    if st in ('m4-ask-poll', 'm4-ask-poll-sheet', 'm4-ask-outcome', 'm4-ask-host-poll'):
        ask = {'kind': 'poll', 'words': 'Which festival should we weave a cloth for next?', 'options': ['Akwasidae', 'Homowo in Accra', 'Hogbetsotso', 'All of them, one after another'], 'outcome': {'kind': 'most', 'option': 3} if x == 'outcome' else None, 'shown': None, 'answers': [] if host else None, 'ready': True if host else None}
    elif st in ('m4-ask-shown', 'm4-ask-report', 'm4-ask-host'):
        q = said(1, LONG, 'How long does it take to weave one cloth, and who decides which colours go together?')
        ask = {'kind': 'question', 'words': 'Anything about weaving', 'options': [], 'outcome': None, 'shown': q, 'answers': [q, said(2, PRIYA, 'Did you learn from your parents?')] if host else None, 'ready': None}
    elif st in ('m4-ask-word', 'm4-ask-word-sheet', 'm4-ask-host-say', 'm4-party-asked'):
        q = said(1, LONG, 'Saudade', 'Missing someone or something you love, with a little joy in it', 'pt')
        ask = {'kind': 'word', 'words': None, 'options': [], 'outcome': None, 'shown': None if x == 'word-sheet' else q, 'answers': [q, said(2, PRIYA, 'வணக்கம்', 'Hello', 'ta')] if host else None, 'ready': None}
    elif 'game' in x and x != 'host-game-new':
        # Long names on purpose; the flag is Brunei's, whose colours are none of the others'.
        four = ['BA', 'VC', 'BN', 'CF']
        guess = x in ('game-guess', 'host-game', 'host-game-end')
        clues = [{'kind': 'time', 'offset': 480}, {'kind': 'phone', 'is': '673'}, {'kind': 'flag', 'is': 'BN'}]
        game = {'game': 'choice', 'about': 'marketGarden', 'clues': [], 'words': None, 'more': False} if x == 'game-pair' else {'game': 'guess', 'about': 'place', 'clues': clues[:2] if x == 'host-game' else clues, 'words': None, 'more': x == 'host-game'} if guess else {'game': 'quiz', 'about': 'flag', 'clues': clues[2:], 'words': None, 'more': False}
        ask = {'kind': 'game', 'words': None, 'options': ['a', 'b'] if x == 'game-pair' else four, 'game': game, 'outcome': {'kind': 'answer', 'option': 2} if x in ('game-answer', 'host-game-end') else None, 'mine': {'choice': 0, 'words': None, 'meaning': None, 'lang': None} if x == 'game-answer' else None, 'shown': None, 'answers': [] if host else None, 'ready': True if host else None}
    if ask:
        ask = {'id': 'ask_1', 'mine': None, 'game': None, **ask}
    party = None
    if st.startswith('m4-party-') and x != 'choose':
        party = {'id': 'vid_p1', 'title': 'Kente from thread to cloth: a morning with the weavers of Bonwire', 'seconds': 540, 'wide': True, 'by': 'Kofi Boateng', 'may': x != 'cannot', 'aspect': 16 / 9, 'copies': {'main': {'bytes': 42_000_000, 'height': 720}, 'small': None}, 'captions': None, 'loudness': None, 'playing': False, 'at': 1.5}
    return {'ok': True, 'youAreHost': host, 'ask': ask, 'party': party, 'reactions': {'on': True, 'list': []}}


def live_answer(st, path):
    host = 'host' in st or st == 'm4-party-choose'
    me, them = (AMA, PRIYA) if host else ({**KOFI, 'userId': 'usr_go1'}, LONG)
    if path.startswith('/v1/live/'):
        if path.endswith('/choices'):
            return 200, {'ok': True, 'videos': [{'id': 'vid_p1', 'title': 'Kente from thread to cloth: a morning with the weavers of Bonwire', 'seconds': 540, 'wide': True, 'by': 'Kofi Boateng'}, {'id': 'vid_p2', 'title': None, 'seconds': 40, 'wide': False, 'by': 'Ama Mensah'}]}
        return 200, moments(st)
    if path == '/v1/pub/live':
        return 200, {'ok': True, 'live': [{'id': 'pub_1', 'title': 'Kente weaving live from Bonwire', 'startedAt': '2026-12-18T10:00:00.000Z', 'keepingUp': True, 'host': {**KOFI, 'userId': 'usr_go1'}}]}
    if path.startswith('/v1/pub/') and path.endswith('/chat'):
        return 200, {'ok': True, 'lines': [{'id': 'pch_1', 'userId': 'usr_go3', 'name': 'Priya Raman', 'isHost': False, 'words': 'Watching from Chennai!', 'at': '2026-12-18T10:01:00.000Z'}]}
    if path.startswith('/v1/pub/') and path.endswith('/pub_1'):
        return 200, {'ok': True, 'pub': {'id': 'pub_1', 'title': 'Kente weaving live from Bonwire', 'host': me, 'youAreHost': host, 'startedAt': '2026-12-18T10:00:00.000Z', 'live': True, 'ended': None, 'onScreen': [me], 'youOnScreen': host, 'youInvited': False, 'watchers': [dict(PRIYA, invited=False)] if host else None, 'counts': {'watching': 37, 'minutesLeft': 90, 'warn': False} if host else None}}
    if path.startswith('/v1/events'):
        import datetime
        at = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:00.000Z')
        e = {'id': 'yev_1', 'title': 'Kente weaving night', 'about': 'Watch the weavers of Bonwire together, then ask them anything.', 'topic': 'watch-party', 'place': 'GH', 'language': 'en', 'startsAt': at, 'minutes': 90, 'audience': 'public', 'host': me, 'youAreHost': host, 'youAreGoing': not host, 'full': False, 'live': True, 'canOpen': host, 'cancelled': False, 'ended': False, 'removed': False, 'counts': {'going': 37, 'attended': 0, 'capacity': 100} if host else None}
        if path == '/v1/events':
            return 200, {'ok': True, 'events': [e]}
        stage = [dict(p, isHost=p is me, isYou=p is AMA) for p in (me, them)]
        return 200, {'ok': True, 'event': e, 'room': {'eventId': 'yev_1', 'title': e['title'], 'live': True, 'youAreHost': host, 'youInRoom': True, 'youOnStage': host, 'yourHand': False, 'youInvited': False, 'stage': stage, 'hands': [], 'inRoom': 41 if host else None}} if not path.endswith('/pass') else {'ok': True}
    return None


def live_room(page, tid, st):
    if tid('event-yev_1').count() or '/world/events' in page.url:
        tid('event-yev_1').click()
        tid('event-open' if 'host' in st or st == 'm4-party-choose' else 'event-join').click()
        tid('event-stage').wait_for(state='attached')
    else:
        tid('keepups-pub-pub_1').click()
        tid('pub-room').wait_for()
    x = st.split('-', 2)[2]
    if st == 'm4-party-cannot':
        return tid('party-cannot').wait_for()
    if st.startswith('m4-party-') and x != 'choose':
        tid('party-video').wait_for()
    if st == 'm4-party-choose' or st in ('m4-ask-host-new', 'm4-ask-host-game-new'):
        tid('live-ask').click()
        tid('host-new').wait_for()
        if x == 'host-game-new':
            page.get_by_test_id('host-kind').get_by_text(re.compile('YuhAssist')).first.click()
            tid('host-game-which').scroll_into_view_if_needed()
        if x == 'choose':
            tid('party-choose').click()
            tid('party-video-vid_p1').scroll_into_view_if_needed()
        return
    if st.startswith('m4-ask-'):
        tid('ask-card').wait_for()
        if x.startswith('host'):
            (tid('live-ask') if tid('live-ask').count() else tid('ask-open')).click()
            tid('host-asking').wait_for()
        if x.endswith('-sheet') or x == 'game-pair' or (x == 'game-answer' and tid('ask-open').count()):
            tid('ask-open').click()
            tid('ask-sheet-outcome' if x == 'game-answer' else 'ask-send').wait_for()
        if x == 'report':
            (tid('ask-report') if tid('ask-report').count() else tid('ask-open')).click()
            tid('ask-report-ans_1').click()
            tid('ask-report-send').scroll_into_view_if_needed()


def glint(i, who, title, **more):
    return {'id': f'vid_{i}', 'format': 'glints', 'seconds': 41, 'aspect': 0.563, 'title': title, 'description': None, 'language': 'en', 'country': who['country'], 'creator': who, 'copies': {'main': {'bytes': 4200000, 'height': 720}, 'small': None},
            'comments': 'everyone', 'engagement': None, 'captions': None, 'loudness': None, 'still': None, 'topic': None, 'hashtags': [], 'openToRequests': False, 'card': None, 'source': None, 'saveable': False, 'mine': {'reaction': None, 'keepingUp': False, 'listed': False}, **more}


# The longest names on purpose: they wrap only at full stops or underscores.
DUET_LONG = {'userId': 'usr_d1', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'NG'}


def duet_answer(st, path):
    x = st[len('m4-duet-'):]
    if path == '/v1/duets':
        if x == 'error':
            return 500, {'ok': False, 'code': 'server'}
        shown = {'seconds': 41, 'aspect': 1.125, 'copies': {'main': {'bytes': 5200000, 'height': 960}, 'small': None}, 'still': True, 'captionTracks': None, 'loudness': None}
        row = lambda i, yours, state, who, title, first: {'id': f'vid_d{i}', 'yours': yours, 'title': title, 'firstTitle': first, 'with': who, 'at': '2026-12-24T09:00:00.000Z', 'state': state, 'video': shown if state in ('waiting', 'yes') else None}
        return 200, {'ok': True, 'duets': [] if x == 'empty' else [
            row(1, False, 'waiting', DUET_LONG, 'My harmony on your harvest song, recorded on the balcony at sunrise', 'The harvest song my grandmother taught me'),
            row(2, False, 'yes', KOFI, None, 'Jollof at home'),
            row(3, True, 'checking', AMARA, 'Drumming along', None),
            row(4, True, 'waiting', DUET_LONG, 'A second voice for your lullaby', None),
            row(5, True, 'yes', KOFI, 'Kpanlogo steps, side by side', None),
            row(6, True, 'no', AMARA, None, None)]}
    if path.endswith('/duet'):
        if x == 'refused':
            return 403, {'ok': False, 'code': 'forbidden', 'message': 'Its creator isn’t open to YuhDuets with this video.'}
        return 200, {'ok': True, 'video': {'id': 'vid_01JD3Z8K7Q2M4N5P6R7S8T9V01', 'title': 'The harvest song my grandmother taught me', 'seconds': 8, 'aspect': 1.778 if x == 'wide' else 0.563, 'bytes': 4200000, 'creator': DUET_LONG}}
    if path == '/v1/videos/sets':
        song = glint('01JD3Z8K7Q2M4N5P6R7S8T9V01', DUET_LONG, 'The harvest song my grandmother taught me', duets=True, duet=None)
        both = glint('01JD3Z8K7Q2M4N5P6R7S8T9V02', KOFI, 'A second voice for the harvest song', aspect=1.125, source={'kind': 'yuhduet', 'countries': ['NG', 'GH'], 'dropCode': None}, duets=False, duet={'id': 'vid_01JD3Z8K7Q2M4N5P6R7S8T9V01', 'username': DUET_LONG['username'], 'displayName': DUET_LONG['displayName']})
        return 200, {'ok': True, 'set': {'format': 'glints', 'kind': 'fresh', 'size': 1, 'countries': 1, 'complete': False, 'items': [both if x == 'seen' else song]}}
    if path == '/v1/me/videos' and x == 'allow':
        return 200, {'ok': True, 'items': [{**glint('01JD3Z8K7Q2M4N5P6R7S8T9V03', AMARA, 'The harvest song my grandmother taught me', duets=True, duet=None), 'visibility': 'everyone', 'status': 'posted', 'stage': None, 'mayAskAgain': False, 'commentsWaiting': 0, 'holdComments': False, 'spotlight': None, 'reactions': None, 'totals': {}, 'translations': {}}]}
    return None


def duets(page, tid, x):
    if x in DUETS:
        if x == 'empty':
            return tid('duets-empty').wait_for()
        if x == 'error':
            return tid('duets-problem').wait_for()
        tid('duet-vid_d1').wait_for()
        if x == 'play':
            tid('duet-watch-vid_d1').click()
            tid('lesson-player').wait_for()
            page.wait_for_timeout(500)
        if x == 'no':
            tid('duet-no-vid_d1').click()
            tid('duet-no-go').wait_for()
        return
    if x == 'allow':
        page.get_by_test_id(re.compile('^mine-manage-')).first.click()
        return page.get_by_test_id(re.compile('^mine-duets-')).scroll_into_view_if_needed()
    if x == 'seen':
        return tid('video-duet-with').wait_for()
    tid('video-more').first.click()
    tid('video-duet').scroll_into_view_if_needed()
    if x == 'more':
        return
    tid('video-duet').click()
    tid('duet-recorder').wait_for()
    if x == 'refused':
        return tid('duet-problem').wait_for()
    tid('duet-frame').wait_for()
    if x == 'camera-off':
        return tid('duet-camera-off').wait_for()
    tid('duet-you').wait_for()
    if x == 'stacked':
        tid('duet-layout').click()
    if x in ('count', 'recording', 'post'):
        tid('duet-record').click()
        tid('duet-count').wait_for()
    if x in ('recording', 'post'):
        tid('duet-time').wait_for()
        page.wait_for_timeout(1500)
    if x == 'post':
        # The whole way: the first video ends by itself, YuhEdit opens, then YuhStudio's post screen says whose yes it waits for.
        page.get_by_test_id('video-editor').or_(tid('post-duet')).first.wait_for(timeout=60000)
        if not tid('post-duet').is_visible():
            page.get_by_test_id('video-editor-done').click()
        tid('post-duet').wait_for(timeout=120000)


def kin_answer(st, method, path, query):
    """Talking in a YuhKin: what YuhShi announces, long names, a removed post that keeps its answers, and translations."""
    x = st[len('m4-kin-'):]
    ama = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'NG'}
    lin = {'userId': 'usr_l', 'username': 'lin.wei', 'displayName': 'Lin Wei', 'country': 'SG'}
    me = {'userId': 'usr_1', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'}
    group = {'id': 'kin_music', 'interest': 'music', 'core': True, 'name': None, 'about': None, 'joined': x != 'reader'}
    if path == '/v1/kin':
        return 200, {'ok': True, 'groups': [group]}
    if path == '/v1/kin/proposals/mine':
        return 200, {'ok': True, 'proposals': []}
    if path == '/v1/kin/kin_music':
        return 200, {'ok': True, 'group': group, 'spaces': [], 'events': []}
    at = lambda h: f'2026-12-02T0{h}:00:00.000Z'
    post = lambda i, who, words, h, n=0, **more: {'id': f'kpo_{i}', 'author': who, 'body': words, 'at': at(h), 'yours': who is me, 'removed': False, 'replies': n, **more}
    if path.endswith('/translate'):
        said = [{'id': 'kpo_2', 'kind': 'kin-posts', 'from': 'pt', 'texts': {'words': 'Samba school starts in February. Who wants to learn the surdo with me?'}, 'improved': False}] if path.count('/') == 4 else [{'id': 'krp_2', 'kind': 'kin-posts', 'from': 'fr', 'texts': {'words': '@amara.ngozi.ada.okafor.eze In Douala we grew up with makossa, so for me it is Manu Dibango.'}, 'improved': False}]
        return 200, {'ok': True, 'said': said}
    if path.endswith('/posts'):
        if x == 'error':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now.'}
        news = [{'id': 'kan_1', 'body': 'You can now answer posts here. Be kind: people from every country read this group.', 'at': at(8)}]
        return 200, {'ok': True, 'announcements': news, 'posts': [
            post(1, KOFI, 'Highlife or Afrobeats? Tell me your favourite song from home, who sang it to you first, and what it makes you think of when you hear it far away from where you grew up. I will make one long list for all of us, with a line about each song in the words you give me.', 8, 4 if x == 'arrived' else 3),
            post(2, lin, 'A escola de samba começa em fevereiro. Quem quer aprender o surdo comigo?', 7),
            post(3, None, '', 6, 1, removed=True), post(4, me, 'Has anyone built a kora at home?', 6)]}
    if path.endswith('/replies') and method == 'GET':
        reply = lambda i, who, words, to=None, h=8: {'id': f'krp_{i}', 'author': who, 'replyTo': to, 'body': words, 'at': at(h), 'yours': who is me}
        return 200, {'ok': True, 'more': 'before' not in query, 'replies': [
            reply(1, ama, 'Osadebe, always. My father played him on Sundays: https://example.org/highlife'),
            reply(2, KOFI, '@amara.ngozi.ada.okafor.eze À Douala on a grandi avec le makossa, donc pour moi c’est Manu Dibango.', ama),
            reply(3, me, '@kofi.boateng Send me that list!', KOFI)] + ([reply(4, lin, 'Teresa Teng, from my aunt.')] if x == 'arrived' and kin_answer.sent else [])}
    if path.endswith('/replies'):
        kin_answer.sent = True
    return 200, {'ok': True, 'id': 'krp_9'}


kin_answer.sent = False


def kin(page, tid, x):
    tid('interest-music').click()
    if x == 'error':
        return tid('kin-feed-again').wait_for()
    tid('kin-news-kan_1').wait_for()
    if x == 'feed':
        return tid('kin-post-kpo_2').wait_for()
    if x in ('thread', 'reader', 'arrived'):
        tid('kin-toggle-kpo_1').click()
        tid('kin-reply-krp_3').wait_for()
        if x == 'arrived':
            tid('kin-answer-kpo_1').click()
            tid('kin-post').fill('@kofi.boateng Mine too')
            tid('kin-post-send').click()
            tid('kin-reply-krp_4').wait_for()
        return tid('kin-reply-krp_2').scroll_into_view_if_needed()
    if x == 'report':
        tid('kin-more-kpo_1').click()
        return tid('kin-item-report').wait_for()
    tid('kin-answer-kpo_1').click()
    tid('kin-post').fill('@kofi.boateng You are stupid' if x == 'kind' else '@kofi.boateng Ours is Awilo, and my aunt')
    if x == 'kind':
        tid('kin-post-send').click()
        tid('kin-kind').wait_for()


def answer(api, method, path, req):
    if path.startswith('/v1/live/space/'):
        st = getattr(api, 'setup', None) or ''
        return 200, {'ok': True, 'youAreHost': st == 'space-room-host', 'ask': None, 'party': None, 'reactions': {'on': True, 'list': []}}
    st = getattr(api, 'setup', None) or ''
    if st.startswith(('m4-ask-', 'm4-party-')):
        api.age = 'done'
        got = live_answer(st, path)
        if got:
            return got
    elif path.startswith('/v1/live/'):
        return 200, {'ok': True, 'youAreHost': False, 'ask': None, 'party': None, 'reactions': {'on': True, 'list': []}}
    # Everyone here has finished the age check, except where the screen that asks for it is the one looked at.
    if st.startswith('m4-') and st not in ('m4-learn-teaching', 'm4-invite-age', 'm4-group-age'):
        api.age = 'done'
    if st.startswith('m4-duet-'):
        got = duet_answer(st, path)
        if got:
            return got
    if st.startswith('m4-door-') and path.startswith(DOORS[st[len('m4-door-'):]][1]):
        if st == 'm4-door-person':
            return 200, {'ok': True, 'person': KOFI, 'keepingUp': False, 'self': False}
        if st == 'm4-door-gone':
            return 404, {'ok': False, 'code': 'notFound', 'message': 'This isn’t here any more, or it isn’t shared with you.'}
        return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t answer just now. Try again in a minute.'}
    if st.startswith('m4-kin-') and path.startswith('/v1/kin'):
        return kin_answer(st, method, path, req.url)
    if st.startswith('m4-invite-') and path.startswith('/v1/invites'):
        return invite_answer(st, method, path)
    if st.startswith('m4-group-') and path.startswith('/v1/groups'):
        return group_answer(st, method, path)
    if st.startswith('m4-game-'):
        got = game_answer(st, method, path)
        if got:
            return got
    if path == '/v1/lenses':
        return 200, {'ok': True, 'lenses': [LENS] if st in ('m4-lens-culture', 'm4-lens-tell') else []}
    if st.startswith('m4-wing-'):
        got = wing_answer(st, method, path)
        if got:
            return got
    if st.startswith('m4-day-') and path.startswith('/v1/day'):
        return day_answer(st, path)
    if st.startswith('m4-day-') and path.startswith('/v1/market/items/'):
        i = path[-1]
        return 200, {'ok': True, 'item': {'id': f'lst_{i}', 'code': f'k7m2p9q{i}', 'category': 'recipe-books' if i == '1' else 'beats', 'title': 'Jollof, 12 ways' if i == '1' else 'Amapiano beat pack', 'from': None if i == '1' else 299, 'currency': 'USD', 'licence': i == '2', 'monthly': False, 'preview': 'pages', 'picture': None, 'seller': KOFI}}
    if st.startswith('m4-') and path == '/v1/pay/price':
        return 200, {'ok': True, 'owned': False, 'kind': 'course', 'id': 'crs_1', 'title': 'Everyday Twi for visitors', 'amountMinor': 1200, 'currency': 'USD', 'open': True, 'test': True, 'missing': []}
    if path.startswith('/v1/explore/'):
        if st == 'm4-explore-error':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t answer just now. Try again in a minute.'}
        if path.endswith('/cover'):
            return 200, {}
        if path == '/v1/explore/experiences' and method == 'GET':
            return 200, {'ok': True, 'experiences': [] if st == 'm4-explore-empty' else experiences(st)}
        return 200, {'ok': True, 'experience': experiences(st)[0]}
    if path.startswith('/v1/learn/'):
        if st == 'm4-learn-error':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t answer just now. Try again in a minute.'}
        # Before the page's own pictures are ready (`pictures`): an answer that is no picture, so nothing is drawn.
        if path.endswith('/still'):
            return 200, {}
        mine = st in ('m4-learn-teaching', 'm4-lesson-details', 'm4-lesson-public', 'm4-course-mine', 'm4-course-details', 'm4-course-public')
        if path == '/v1/learn/lessons':
            return 200, {'ok': True, 'lessons': lessons(mine) if st.startswith('m4-') and st != 'm4-learn-empty' else []}
        if path == '/v1/learn/courses':
            return 200, {'ok': True, 'courses': [course(st in PAID, mine, st in ('m4-learn-started', 'm4-course-bought'))] if st.startswith('m4-') and st != 'm4-learn-empty' else []}
        if path == '/v1/learn/classes':
            return 200, {'ok': True, 'classes': [{**live_classes(st)[0], 'course': {'id': 'crs_1', 'title': 'Everyday Twi for visitors'}, 'youTeach': False, 'teacher': KOFI}] if st == 'm4-class-next' else []}
        if path.startswith('/v1/learn/courses/') and path.endswith('/classes'):
            return 200, {'ok': True, 'classes': live_classes(st) if st.startswith('m4-class-') else [], 'inCourse': st != 'm4-class-first', 'reminds': True}
        if path.startswith('/v1/learn/courses/'):
            if st.startswith('m4-class-'):
                teach = st in ('m4-class-mine', 'm4-class-mine-sheet', 'm4-class-plan', 'm4-class-cancel')
                return 200, {'ok': True, 'course': {**course(False, teach, not teach and st != 'm4-class-first'), 'status': 'open', 'reason': None}}
            return 200, {'ok': True, 'course': course(st in (*PAID, 'm4-course-mine'), mine, st == 'm4-course-bought')}
        if path == '/v1/learn/ratings':
            return 200, {'ok': True, 'average': 4.7, 'yours': {'stars': 4, 'words': None}, 'canRate': True, 'reviews': [{'userId': 'usr_a', 'name': 'Ana Souza', 'username': 'ana.souza', 'stars': 5, 'words': 'Clear and kind. I greeted my neighbour the same day.', 'at': '2026-12-18T10:00:00.000Z', 'editedAt': None, 'isYou': False}]}
        if path.endswith('/questions'):
            return 200, {'ok': True, 'questions': QUESTIONS}
        if path.endswith('/progress'):
            return 200, {'ok': True, 'finishedSteps': [0], 'finished': False, 'finishedNow': False, 'coursesFinished': []}
        if path.endswith('/card'):
            return 200, {'ok': True, 'lesson': {**lessons()[1], 'id': 'vid_l1'}}
        if re.fullmatch(r'/v1/learn/lessons/[^/]+', path):
            return 200, {'ok': True, 'lesson': whole(mine)}
    return None


def pictures(page):
    """The lesson's video and still, as YuhShi's server sends them: the video in parts, so seeking in it is real."""
    data = open(os.path.join(HERE, '..', 'fixtures', 'long-12min.webm'), 'rb').read()
    still = open(os.path.join(HERE, '..', 'fixtures', 'still.jpg'), 'rb').read()

    def file(route):
        asked = re.match(r'bytes=(\d+)-(\d*)', route.request.headers.get('range', ''))
        if not asked:
            return route.fulfill(status=200, content_type='video/webm', headers={'Accept-Ranges': 'bytes'}, body=data)
        first = int(asked.group(1))
        last = min(int(asked.group(2)) if asked.group(2) else len(data) - 1, len(data) - 1)
        return route.fulfill(status=206, content_type='video/webm', headers={'Accept-Ranges': 'bytes', 'Content-Range': f'bytes {first}-{last}/{len(data)}'}, body=data[first:last + 1])

    page.route('**/v1/learn/lessons/*/file*', file)
    # Bigger than a phone's screen, like real videos.
    big = open(os.path.join(HERE, '..', 'fixtures', 'wide.webm'), 'rb').read()
    page.route('**/v1/duets/*/file*', lambda r: r.fulfill(status=200, content_type='video/webm', body=big))
    page.route('**/v1/duets/*/still', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=still))
    page.route('**/v1/explore/experiences/*/cover*', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=still))
    page.route('**/v1/learn/lessons/*/still', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=still))


def explore(page, tid, state):
    if state in ('offer', 'offer-paid'):
        tid('offer-title').wait_for()
        if state == 'offer-paid':
            tid('offer-paid-paid').click()
            tid('offer-price').scroll_into_view_if_needed()
        return
    tid('explore-view').first.wait_for()
    if state == 'empty':
        return tid('explore-none').wait_for()
    if state == 'error':
        return tid('explore-problem').wait_for()
    if state == 'filter':
        tid('explore-filter').click()
        return tid('explore-kind-menu').wait_for()
    if state in ('booked', 'hosting'):
        tid(f'explore-view-{state}').click()
        return tid('experience-exp_1').wait_for()
    tid('experience-exp_1').wait_for()
    if state == 'home':
        return
    tid('experience-exp_1').click()
    tid('experience-title').wait_for()
    page.wait_for_timeout(300)
    if state == 'page-lower':
        tid('experience-report').scroll_into_view_if_needed()
    elif state in ('place', 'move'):
        tid('time-exs_1').click()
        tid('place-move').wait_for()
        if state == 'move':
            tid('place-move').click()
            tid('move-exs_3').wait_for()
    elif state in ('paid-place', 'paid-late'):
        tid('time-exs_1').click()
        tid('place-money').wait_for()
        if state == 'paid-late':
            tid('place-give-up').click()
            tid('late-yes').wait_for()
    elif state in ('hosted-sheet', 'cancel'):
        tid('time-exs_3').click()
        tid('hosted-cancel').wait_for()
        if state == 'cancel':
            tid('hosted-cancel').click()
            tid('cancel-yes').wait_for()
    elif state == 'time':
        tid('time-add').click()
        tid('time-save').wait_for()
    elif state == 'report':
        tid('experience-report').click()
        tid('explore-report-send').wait_for()


def prepare(page, setup):
    if setup == 'space-room-listener':
        page.route('**/v1/live/space/**', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(moments('m4-ask-shown'))))
        page.locator('[data-testid^="ask-"]').first.wait_for(timeout=15000)
        return page.wait_for_timeout(400)
    if setup in CALLS:
        return call_lens(page, setup)
    if not (setup or '').startswith('m4-'):
        return
    pictures(page)
    if setup == 'm4-duet-post':
        # Long enough for a YuhDuet: the first video ends by itself after 7 seconds.
        short = open(os.path.join(HERE, '..', 'fixtures', 'glint.webm'), 'rb').read()
        page.route('**/v1/videos/*/file*', lambda r: r.fulfill(status=200, content_type='video/webm', body=short))
    if setup.startswith('m4-day-'):
        page.clock.set_fixed_time(DAY_AT.get(setup[len('m4-day-'):], '2027-10-09T09:38:00Z'))
    if setup.startswith('m4-days-'):
        page.clock.set_fixed_time('2027-03-04T09:38:00Z')
    if setup == 'm4-duet-camera-off':
        page.add_init_script("window.__yuhPermissions = { camera: 'blocked', microphone: 'blocked', keep: 'granted', said: 'yes' };")
    if setup in ('m4-invite-from', 'm4-invite-told'):
        page.evaluate("() => localStorage.setItem('yuh_invite', 'k7m2p9qa ' + Date.now())")
    page.reload()
    tid = page.get_by_test_id
    if setup.startswith('m4-day-'):
        day(page, tid, setup[len('m4-day-'):])
        return page.wait_for_timeout(300)
    if setup.startswith('m4-days-'):
        # Ghana two days before its Independence Day, India with a long list, a day the moon can move, and the world's next ones.
        x = setup[len('m4-days-'):]
        if x.startswith('around'):
            tid('around-day-eid-fitr').wait_for()
            if x == 'around-sheet':
                tid('around-day-eid-fitr').click()
                tid('culture-day-places').wait_for()
            else:
                tid('around-day-eid-fitr').scroll_into_view_if_needed()
        else:
            tid('countries-query').fill('India' if x == 'all' else 'Ghana')
            tid('country-IN' if x == 'all' else 'country-GH').click()
            tid('country-name').wait_for()
            if x == 'all':
                tid('culture-days-more').click()
                tid('culture-day-diwali').scroll_into_view_if_needed()
            elif x == 'place':
                tid('culture-day-farmers').scroll_into_view_if_needed()
            else:
                tid('culture-day-independence-gh' if x == 'sheet' else 'culture-day-eid-fitr').click()
                tid('culture-day-about').wait_for()
        return page.wait_for_timeout(300)
    if setup.startswith('m4-door-'):
        path, _said, there = DOORS[setup[len('m4-door-'):]]
        # l20.py has loaded the page again by now, and a shared address opens its thing once: opened afresh, as a tap on the link does.
        if setup in ('m4-door-gone', 'm4-door-failed', 'm4-door-person'):
            home = '/'.join(page.url.split('/')[:3])
            # From a plain file first: WebKit dropped the new address once while the old page was still writing its own.
            page.goto(home + '/metadata.json')
            page.goto(home + path)
        at = tid(there).first
        at.wait_for()
        return at.scroll_into_view_if_needed()
    if setup.startswith('m4-kin-'):
        kin_answer.sent = False
        kin(page, tid, setup[len('m4-kin-'):])
        return page.wait_for_timeout(300)
    if setup.startswith('m4-invite-'):
        invites(page, tid, setup[len('m4-invite-'):])
        return page.wait_for_timeout(300)
    if setup.startswith('m4-game-'):
        games(page, tid, setup[len('m4-game-'):])
        return page.wait_for_timeout(300)
    if setup.startswith('m4-lens-'):
        lens_screens(page, tid, setup[len('m4-lens-'):])
        return page.wait_for_timeout(700)
    if setup.startswith('m4-wing-'):
        wings(page, tid, setup[len('m4-wing-'):])
        return page.wait_for_timeout(1700)
    if setup.startswith(('m4-ask-', 'm4-party-')):
        live_room(page, tid, setup)
        return page.wait_for_timeout(500)
    if setup.startswith('m4-duet-'):
        duets(page, tid, setup[len('m4-duet-'):])
        return page.wait_for_timeout(400)
    if setup.startswith('m4-group-'):
        group_round(page, tid, setup[len('m4-group-'):])
        return page.wait_for_timeout(300)
    if setup.startswith(('m4-spin-', 'm4-quiz-')):
        world_games(page, tid, setup)
        return page.wait_for_timeout(300)
    if setup.startswith('m4-explore-'):
        explore(page, tid, setup[len('m4-explore-'):])
        return page.wait_for_timeout(300)
    tid('learn-view').first.wait_for()

    def lesson_page():
        tid('lesson-vid_l1').first.click()
        tid('lesson-title').wait_for()
        page.wait_for_timeout(900)

    if setup == 'm4-learn-empty':
        tid('learn-none').wait_for()
    elif setup == 'm4-learn-error':
        tid('learn-problem').wait_for()
    elif setup == 'm4-learn-filter':
        tid('learn-filter').click()
        tid('learn-subject-menu').wait_for()
    elif setup == 'm4-learn-courses':
        tid('learn-view-courses').click()
        tid('course-crs_1').wait_for()
    elif setup == 'm4-learn-started':
        tid('learn-view-started').click()
        tid('course-crs_1').wait_for()
    elif setup == 'm4-learn-teaching':
        tid('learn-view-teaching').click()
        tid('learn-make-course').wait_for()
    elif setup == 'm4-lesson':
        lesson_page()
    elif setup == 'm4-lesson-lower':
        lesson_page()
        tid('lesson-report').scroll_into_view_if_needed()
    elif setup == 'm4-lesson-controls':
        lesson_page()
        tid('lesson-controls').click()
        page.wait_for_timeout(400)
    elif setup == 'm4-class-next':
        tid('learn-view-started').click()
        tid('next-class-lcl_1').wait_for()
    elif setup.startswith('m4-class-'):
        tid('learn-view-courses').click()
        tid('course-crs_1').click()
        tid('class-lcl_1').wait_for()
        if setup in ('m4-class-sheet', 'm4-class-first', 'm4-class-mine-sheet', 'm4-class-cancel'):
            tid('class-lcl_1').click()
            tid('class-when').wait_for()
            if setup == 'm4-class-cancel':
                tid('class-cancel').click()
                tid('class-cancel-yes').wait_for()
        elif setup == 'm4-class-plan':
            tid('class-plan').click()
            tid('class-field-title').wait_for()
        else:
            tid('class-lcl_1').scroll_into_view_if_needed()
    elif setup in ('m4-lesson-questions', 'm4-lesson-asking'):
        lesson_page()
        tid('lesson-questions').click()
        tid('question-lqn_1').wait_for()
        if setup == 'm4-lesson-asking':
            tid('questions-bar').click()
            tid('questions-bar').fill('How do I greet a group of people?')
            tid('questions-send').wait_for()
    elif setup == 'm4-lesson-ratings':
        lesson_page()
        tid('lesson-ratings').click()
        tid('rate-stars').wait_for()
    elif setup in ('m4-lesson-details', 'm4-lesson-public'):
        lesson_page()
        tid('lesson-edit').click()
        tid('edit-step-2-from').wait_for()
    elif setup in ('m4-course', *PAID, 'm4-course-mine', 'm4-course-details', 'm4-course-public'):
        tid('learn-view-courses').click()
        tid('course-crs_1').click()
        tid('course-title').wait_for()
        if setup == 'm4-course-checkout':
            tid('course-buy').click()
            tid('pay-go').wait_for()
        if setup in ('m4-course-details', 'm4-course-public'):
            tid('course-edit').click()
            tid('course-lesson-1').wait_for()
    else:
        tid('lesson-vid_l1').first.wait_for()
    if setup.endswith('-public'):
        box = tid('lesson-public' if setup == 'm4-lesson-public' else 'course-public')
        box.scroll_into_view_if_needed()
        box.click()
    page.wait_for_timeout(300)


def check(page, name):
    out = []
    if name.startswith('m4-call-lens-'):
        # What is sent and shown is the drawing, never the camera's own picture.
        kinds = page.evaluate("() => [...document.querySelectorAll('video')].filter((v) => v.srcObject).flatMap((v) => v.srcObject.getVideoTracks().map((t) => (t.yuhDrawn ? 'drawn' : t.constructor.name)))")
        # Only Chromium has a test camera; without one there is no picture to draw on, and the screen says so.
        camera = os.environ.get('L20_BROWSER', 'chromium') == 'chromium'
        if kinds and 'drawn' not in kinds or not kinds and camera and 'group' in name:
            out.append(f'your picture in the call is not the drawn one: {kinds}')
    if name == 'm4-lesson':
        # The lesson plays, carries on where the person stopped, and its line has one segment per YuhStep.
        v = page.evaluate("() => { const v = document.querySelector('[data-testid=lesson-player] video'); return v ? { t: v.currentTime, paused: v.paused } : null; }")
        if not v:
            out.append('the lesson has no video')
        elif v['t'] < 370:
            out.append(f"the lesson did not carry on where the person stopped ({v['t']} s, not about 380)")
        n = page.locator('[data-testid^=lesson-line-]:not([data-testid=lesson-line-spark])').count()
        if n != 2:
            out.append(f'the line has {n} segments for 2 YuhSteps')
    if name.startswith('m4-explore-') and not any(x in name for x in ('host', 'time', 'cancel')) and re.search(r'\d+ booked|\d+ places? left', page.evaluate("() => document.querySelector('#root').innerText")):
        out.append('a guest sees how many booked')
    # YuhShi Day never says how many people take part, and never ranks anyone (L37).
    if name.startswith('m4-day-') and re.search(r'\d+ (people|members|others)|rank #|top \d', page.evaluate("() => document.querySelector('#root').innerText")):
        out.append('YuhShi Day shows a count of people or a ranking')
    if name.startswith('m4-invite-') and re.search(r'(?<!up to )\b\d+ (friends|people|joined|invited)', page.evaluate("() => document.querySelector('#root').innerText")):
        out.append('a count of invited people shows')
    if name.startswith(('m4-game-', 'm4-group-')):
        said = page.evaluate("() => document.querySelector('#root').innerText")
        # A date is not a score: Firefox writes Arabic dates as 27/12/2026, without the marks Chromium puts between them.
        plain = re.sub(r'\d{1,4}\W{0,2}/\W{0,2}\d{1,2}\W{0,2}/\W{0,2}\d{1,4}', '', said)
        if re.search(r'\b(score|points|streak|wins?|\d+ of \d+|\d+/\d+)\b', plain, re.I):
            out.append('a game shows a score')
        if name == 'm4-game-drawn':
            if page.locator('[data-testid=draw-paper] svg path').count() != 1:
                out.append('one stroke did not leave one line on the paper')
            if page.get_by_test_id('game-send-xch_1').is_disabled():
                out.append('a finished drawing can’t be sent')
        if name.startswith('m4-game-guess') and name != 'm4-game-guess' and re.search(r'It was', said):
            out.append('the answer shows before the guess')
    if name.startswith(('m4-ask-', 'm4-party-')):
        out += page.evaluate("""() => {
          const out = [], box = (id) => document.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect();
          const pub = Boolean(box('pub-room'));
          for (const id of [pub ? 'pub-leave' : 'event-leave', 'now-report', 'now-block']) {
            const b = box(id);
            if (!b || b.top < -1 || b.bottom > innerHeight + 1 || b.left < -1 || b.right > innerWidth + 1) out.push(id + ' is not whole on the screen');
          }
          const hit = (a, b) => a && b && a.height > 1 && b.height > 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1 && a.left < b.right - 1 && b.left < a.right - 1;
          for (const [a, b] of [['ask-card', 'event-stage'], ['party', 'event-stage'], ['ask-card', 'party'], ['party', 'call-toggles'], ['party', 'now-tools'], ['ask-card', pub ? 'pub-leave' : 'event-leave']]) if (hit(box(a), box(b))) out.push(a + ' lies over ' + b);
          // Live captions show every line, and beside the people the shared video keeps its line and title in view.
          const cut = (inner, outer, what) => { if (inner && outer && (inner.top < outer.top - 1 || inner.bottom > outer.bottom + 1)) out.push(what + ' is cut off'); };
          let cap = document.querySelector('[data-testid=call-captions-over]');
          for (let up = cap && cap.parentElement; up; up = up.parentElement) if (getComputedStyle(up).overflowY !== 'visible') { cut(cap.getBoundingClientRect(), up.getBoundingClientRect(), 'a live caption'); break; }
          if (innerWidth >= 900) cut(box('party-title'), box('party'), 'the title of the shared video');
          if (!pub && !(innerWidth < 360 && box('party')) && box('event-stage').height < 48) out.push('the stage has no room left: ' + Math.round(box('event-stage').height));
          const card = document.querySelector('[data-testid=ask-card]')?.innerText ?? '';
          if (/\\d+[^\\S\\n]*(%|votes?|answers?|people)/i.test(card)) out.push('a number of answers shows');
          return out;
        }""")
    if name.startswith('m4-wing-'):
        said = page.evaluate("() => document.querySelector('[data-testid=exchange-xch_1]').innerText")
        want = {'theirs': ['Obrigada!', 'Ó rẹwà!', 'Well done!'], 'choose': ['Ẹ kú iṣẹ́!'], 'given': ['Tell me more!'], 'back': ['Tell me more!'], 'offer': ['Ó rẹwà!']}[name[len('m4-wing-'):]]
        out += [f'the phrase is not shown: {p}' for p in want if p not in said.replace('\u2068', '').replace('\u2069', '')]
        if re.search(r'\d+\s*(reactions|تفاعل)', said, re.I):
            out.append('a count of reactions shows')
    if name.startswith('m4-duet-'):
        out += page.evaluate("""() => {
          const out = [], el = (id) => document.querySelector('[data-testid="' + id + '"]'), box = (id) => el(id)?.getBoundingClientRect();
          if (el('duet-recorder')) for (const id of ['duet-close', ...(el('duet-problem') ? [] : ['duet-record'])]) {
            const b = box(id);
            if (!b || b.top < -1 || b.bottom > innerHeight + 1 || b.left < -1 || b.right > innerWidth + 1) out.push(id + ' is not whole on the screen');
          }
          const a = el('duet-first')?.parentElement.getBoundingClientRect(), b = (el('duet-you') ?? el('duet-camera-off'))?.parentElement.getBoundingClientRect();
          if (a && el('duet-you') && (Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1)) out.push('one person shows bigger than the other');
          if (a && a.width < 70) out.push('the pictures have no room: ' + Math.round(a.width));
          if (/\\d+\\s*(YuhDuets|requests)/i.test(document.querySelector('#root').innerText)) out.push('a count of YuhDuets shows');
          return out;
        }""")
    # A video never runs out of its player, whatever its own pixels are.
    out += page.evaluate("""() => [...document.querySelectorAll('[data-testid=lesson-player] video, [data-testid=party-video] video')].flatMap((v) => {
      const a = v.getBoundingClientRect(), b = v.closest('[data-testid=lesson-player], [data-testid=party-video]').getBoundingClientRect();
      return a.width > b.width + 1 || a.height > b.height + 1 ? ['a video is bigger than its player: ' + Math.round(a.width) + ' in ' + Math.round(b.width)] : [];
    })""")
    if name in ('m4-spin-landed', 'm4-spin-plain', 'm4-quiz-flag', 'm4-quiz-phone', 'm4-quiz-time', 'm4-quiz-said', 'm4-quiz-end'):
        got = page.evaluate(EVERY_NAME, PLACES)
        if not got['places'] and name != 'm4-quiz-said':
            out.append('no place name was found to try')
        out += [f'a place name breaks or runs off: {x}' for x in got['bad'][:6]]
    if name.startswith('m4-quiz-') and re.search(r'\b(score|points|streak|\d+ (right|correct))\b', page.evaluate("() => document.querySelector('#root').innerText").replace('No score', ''), re.I):
        out.append('the quiz shows a score')
    # No public counts anywhere in YuhLearn (rule 31).
    words = page.evaluate("() => document.querySelector('#root').innerText")
    if name not in ('m4-lesson-details', 'm4-lesson-public') and re.search(r'\d+ (learners|views|people have finished)', words):
        out.append('a public count shows in YuhLearn')
    return out
