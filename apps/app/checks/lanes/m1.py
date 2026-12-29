"""Screen checks of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm1-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""

STATES = [
    ('m1-keep-all', '/settings/notifications/keep-ups', True, 'm1-keep-all'),
    ('m1-keep-all-list', '/settings/notifications/keep-ups', True, 'm1-keep-all-list'),
    ('m1-keep-all-pick', '/settings/notifications/keep-ups', True, 'm1-keep-all-pick'),
    ('m1-keep-all-sheet', '/settings/notifications/keep-ups', True, 'm1-keep-all-sheet'),
    ('m1-keep-all-undo', '/settings/notifications/keep-ups', True, 'm1-keep-all-undo'),
    ('m1-keep-all-nobody', '/settings/notifications/keep-ups', True, 'm1-keep-all-nobody'),
    ('m1-keep-all-offline', '/settings/notifications/keep-ups', True, 'm1-keep-all-offline'),
    ('m1-round-up-kept', '/notifications', True, 'm1-round-up-kept'),
    ('m1-notice-quieter', '/notifications', True, 'm1-notice-quieter'),
    ('m1-assist-keep', '/assist', True, 'm1-assist-keep'),
    ('m1-assist-keep-sheet', '/assist', True, 'm1-assist-keep-sheet'),
    ('m1-notice-several', '/notifications', True, 'm1-notice-several'),
    ('m1-notice-more', '/notifications', True, 'm1-notice-more'),
    ('m1-notice-live', '/notifications', True, 'm1-notice-live'),
    ('m1-notice-done', '/notifications', True, 'm1-notice-done'),
    ('m1-notice-offline', '/notifications', True, 'm1-notice-offline'),
    ('m1-notice-why', '/notifications', True, 'm1-notice-why'),
    ('m1-notice-event', '/notifications', True, 'm1-notice-event'),
    ('m1-things', '/settings/notifications/keep-ups', True, 'm1-things'),
    ('m1-things-kind', '/settings/notifications/keep-ups', True, 'm1-things-kind'),
    ('m1-things-many', '/settings/notifications/keep-ups', True, 'm1-things-many'),
    ('m1-things-alerts', '/settings/notifications/keep-ups', True, 'm1-things-alerts'),
    ('m1-things-space', '/settings/notifications/keep-ups', True, 'm1-things-space'),
    ('m1-things-details', '/settings/notifications/keep-ups', True, 'm1-things-details'),
    ('m1-things-paused', '/settings/notifications/keep-ups', True, 'm1-things-paused'),
    ('m1-things-place', '/settings/notifications/keep-ups', True, 'm1-things-place'),
    ('m1-things-topic', '/settings/notifications/keep-ups', True, 'm1-things-topic'),
    ('m1-things-blog', '/settings/notifications/keep-ups', True, 'm1-things-blog'),
    ('m1-things-news', '/notifications', True, 'm1-things-news'),
    ('m1-watch-topic', '/discover', True, 'm1-watch-topic'),
    ('m1-watch-topic-sheet', '/discover', True, 'm1-watch-topic-sheet'),
    ('m1-watch-topic-on', '/discover', True, 'm1-watch-topic-on'),
    ('m1-raised', '/discover', True, 'm1-raised'),
    ('m1-raised-off', '/discover', True, 'm1-raised-off'),
    ('m1-raised-typing', '/discover', True, 'm1-raised-typing'),
    ('m1-raised-emoji', '/discover', True, 'm1-raised-emoji'),
    ('m1-event-alerts', '/notifications', True, 'm1-event-alerts'),
    ('m1-event-quiet', '/notifications', True, 'm1-event-quiet'),
    ('m1-event-offline', '/notifications', True, 'm1-event-offline'),
    ('m1-event-gone', '/notifications', True, 'm1-event-gone'),
    ('m1-keep-all-week', '/settings/notifications/keep-ups', True, 'm1-keep-all-week'),
    ('m1-keep-letter', '/keepups', True, 'm1-keep-letter'),
    ('m1-keep-up-news-week', '/notifications', True, 'm1-keep-up-news-week'),
    ('m1-push-sounds', '/settings/notifications', True, 'm1-push-sounds'),
    ('m1-keep-up-sound', '/keepups', True, 'm1-keep-up-sound'),
    ('m1-push-off', '/settings/notifications', True, 'm1-push-off'),
    ('m1-push-on', '/settings/notifications', True, 'm1-push-on'),
    ('m1-push-more', '/settings/notifications', True, 'm1-push-more'),
    ('m1-push-install', '/settings/notifications', True, 'm1-push-install'),
    ('m1-push-blocked', '/settings/notifications', True, 'm1-push-blocked'),
    ('m1-push-card', '/notifications', True, 'm1-push-card'),
    ('m1-keep-up-news', '/notifications', True, 'm1-keep-up-news'),
    ('m1-keep-up-news-none', '/notifications', True, 'm1-keep-up-news-none'),
    ('m1-emails', '/settings/emails', True, 'm1-emails'),
    ('m1-emails-new', '/settings/emails', True, 'm1-emails-new'),
    ('m1-emails-end', '/settings/emails', True, 'm1-emails-end'),
    ('m1-emails-one', '/settings/emails', True, 'm1-emails-one'),
    ('m1-permissions', '/settings/permissions', True, 'm1-permissions'),
    ('m1-permissions-end', '/settings/permissions', True, 'm1-permissions-end'),
    ('m1-permissions-one', '/settings/permissions', True, 'm1-permissions-one'),
    ('m1-perm-film', '/settings/permissions', True, 'm1-perm-film'),
    ('m1-perm-call', '/now', True, 'm1-perm-call'),
    ('m1-perm-call-quiet', '/now', True, 'm1-perm-call-quiet'),
    ('m1-perm-call-blocked', '/now', True, 'm1-perm-call-blocked'),
    ('m1-perm-beside', '/now', True, 'm1-perm-beside'),
    ('m1-find-me', '/settings/safety', True, 'm1-find-me'),
    ('m1-search', '/settings', True, 'm1-search'),
    ('m1-search-things', '/settings', True, 'm1-search-things'),
    ('m1-search-more', '/settings', True, 'm1-search-more'),
    ('m1-search-none', '/settings', True, 'm1-search-none'),
    ('m1-search-offline', '/settings', True, 'm1-search-offline'),
    ('m1-chat', '/chat', True, None),
    ('m1-chat-none', '/chat', True, 'm1-none'),
    ('m1-chat-with', '/chat', True, 'm1-with'),
    ('m1-chat-typing', '/chat', True, 'm1-typing'),
    ('m1-chat-sheet', '/chat', True, 'm1-sheet'),
    ('m1-chat-edit', '/chat', True, 'm1-edit'),
    ('m1-chat-undo', '/chat', True, 'm1-undo'),
    ('m1-chat-report', '/chat', True, 'm1-report'),
    ('m1-chat-ended', '/chat', True, 'm1-ended'),
    ('m1-chat-gone', '/chat', True, 'm1-gone'),
    ('m1-chat-signs', '/chat', True, 'm1-signs'),
    ('m1-chat-doing', '/chat', True, 'm1-doing'),
    ('m1-chat-list-doing', '/chat', True, 'm1-list-doing'),
    ('m1-chat-tips', '/chat', True, 'm1-tips'),
    ('m1-assist', '/assist', True, None),
    ('m1-assist-answer', '/assist', True, 'm1-assist-answer'),
    ('m1-assist-none', '/assist', True, 'm1-assist-none'),
    ('m1-assist-news', '/assist', True, 'm1-assist-news'),
    ('m1-letter', '/letter-settings', True, None),
    ('m1-letter-on', '/letter-settings', True, 'm1-letter-on'),
    ('m1-letter-none', '/letter-settings', True, 'm1-letter-none'),
    ('m1-leave', '/settings/delete-account', True, None),
    ('m1-leave-lose', '/settings/delete-account', True, 'm1-leave-lose'),
    ('m1-leave-sure', '/settings/delete-account', True, 'm1-leave-sure'),
    ('m1-leave-first', '/settings/delete-account', True, 'm1-leave-first'),
    ('m1-data', '/settings/download-data', True, None),
    ('m1-data-making', '/settings/download-data', True, 'm1-data-making'),
    ('m1-data-ready', '/settings/download-data', True, 'm1-data-ready'),
    ('m1-welcome-back', '/keepups', True, 'm1-welcome-back'),
    ('m1-support', '/support', True, None),
    ('m1-support-here', '/support', True, 'm1-support-here'),
    ('m1-support-first', '/support', True, 'm1-support-first'),
    ('m1-support-write', '/support/write', True, 'm1-support-write'),
    ('m1-support-danger', '/support/write', True, 'm1-support-danger'),
    ('m1-support-case', '/support', True, 'm1-support-case'),
    ('m1-support-closed', '/support', True, 'm1-support-closed'),
    ('m1-support-old', '/support', True, 'm1-support-old'),
    ('m1-support-merged', '/support', True, 'm1-support-merged'),
    ('m1-support-assist', '/support', True, 'm1-support-assist'),
    ('m1-support-guess', '/support/write', True, 'm1-support-guess'),
    ('m1-support-about', '/support/write', True, 'm1-support-about'),
    ('m1-support-change', '/support', True, 'm1-support-change'),
    ('m1-support-live', '/support', True, 'm1-support-live'),
    ('m1-support-live-wait', '/support', True, 'm1-support-live-wait'),
    ('m1-support-live-menu', '/support', True, 'm1-support-live-menu'),
    ('m1-support-live-fold', '/support', True, 'm1-support-live-fold'),
    ('m1-support-live-away', '/support', True, 'm1-support-live-away'),
    ('m1-help', '/help', True, None),
    ('m1-help-answer', '/help', True, 'm1-help-answer'),
    ('m1-help-find', '/help', True, 'm1-help-find'),
    ('m1-keepups', '/keepups', True, None),
    ('m1-yarn-reply', '/keepups', True, 'm1-yarn-reply'),
    ('m1-yarn-reply-words', '/keepups', True, 'm1-yarn-reply-words'),
    ('m1-yarn-reply-back', '/keepups', True, 'm1-yarn-reply-back'),
    ('m1-yarn-sent', '/keepups', True, 'm1-yarn-sent'),
    ('m1-yarn-off', '/keepups', True, 'm1-yarn-off'),
    ('m1-yarn-question', '/keepups', True, 'm1-yarn-question'),
    ('m1-yarn-poll', '/keepups', True, 'm1-yarn-poll'),
    ('m1-yarn-own', '/keepups', True, 'm1-yarn-own'),
    ('m1-yarn-got', '/keepups', True, 'm1-yarn-got'),
    ('m1-yarn-who', '/keepups', True, 'm1-yarn-who'),
    ('m1-yarn-ask', '/keepups', True, 'm1-yarn-ask'),
]

KWAME = {'userId': 'usr_01HZZZZZZZZZZZZZZZZZZZZZ11', 'username': 'kwame.mensah', 'displayName': 'Kwame Mensah', 'country': 'GH'}
ADAEZE = {'userId': 'usr_01HZZZZZZZZZZZZZZZZZZZZZ12', 'username': 'adaeze.okafor', 'displayName': 'Adaeze Okafor', 'country': 'NG'}
LUCIA = {'userId': 'usr_01HZZZZZZZZZZZZZZZZZZZZZ13', 'username': 'lucia.torres', 'displayName': 'Lucía Torres', 'country': 'PE'}
KOFI_YARNS = 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1'
QUICK = [{'kind': 'sticker', 'id': i} for i in ('tears-of-joy', 'star-eyes', 'wow', 'crying', 'celebrate', 'hug', 'thank-you')] + [{'kind': 'flag', 'id': 'GH'}]
MSG = lambda n: f'msg_01HZZZZZZZZZZZZZZZZZZZZZ{n:02d}'
YARN = 'vid_01HZZZZZZZZZZZZZZZZZZZZZ01'


def messages(can=True):
    m = lambda n, mine, at, words='', **more: {'id': MSG(n), 'mine': mine, 'at': at, 'words': words, **more}
    return {'ok': True, 'person': KWAME, 'canWrite': can, 'translates': True, 'more': False, 'messages': [
        m(1, True, '2026-12-22T08:10:00.000Z', 'Good morning Kwame! How was the market?'),
        m(2, False, '2026-12-22T08:14:00.000Z', 'Busy and full of colour. I found the baskets you asked about.', edited=True),
        m(3, True, '2026-12-22T08:15:00.000Z', '', attachment={'kind': 'sticker', 'id': 'celebrate'}),
        m(4, True, '2026-12-23T07:02:00.000Z', '', reaction={'kind': 'flag', 'id': 'GH'}, about={'kind': 'yarn', 'id': YARN, 'at': 7, 'open': True}),
        m(5, True, '2026-12-23T07:03:00.000Z', 'So green! What did you plant here?', about={'kind': 'yarn', 'id': YARN, 'at': 7, 'open': True}),
        m(6, False, '2026-12-23T07:09:00.000Z', 'Tomates y pimientos. Ven a verlos cuando quieras.', lang='es', replyTo={'id': MSG(5), 'mine': True, 'words': 'So green! What did you plant here?', 'removed': False, 'what': 'words'}),
        m(7, True, '2026-12-23T07:10:00.000Z', '', removed=True),
        m(8, True, '2026-12-23T07:12:00.000Z', 'Akwaaba', asked='Teach me a word in your language', about={'kind': 'yarn', 'id': YARN, 'at': None, 'open': False}, editSeconds=540, editsLeft=5, canRemove=True),
    ]}


def answer(api, method, path, req):
    setup = getattr(api, 'setup', None) or ''
    if setup.startswith(('m1-perm-call', 'm1-perm-beside')) and path == '/v1/now' and method == 'GET':
        other = {'userId': 'usr_k1', 'username': 'lucia.torres', 'displayName': 'Lucía Torres', 'country': 'ES', 'languages': ['es', 'en'], 'avatar': None, 'hasPhoto': False}
        return 200, {'ok': True, 'open': True, 'preview': True, 'ageChecked': True, 'plus': False, 'gender': 'man', 'genderMatching': {'open': True, 'womenOnlyFree': False}, 'callsLeftToday': None, 'quality': {'wifi': 360, 'mobile': 360}, 'ads': False,
                     'call': {'id': 'cal_1', 'startedAt': '2026-12-09T18:00:00.000Z', 'other': other, 'youReady': True, 'theyReady': True, 'ended': None, 'makesOffer': True}}
    if path == '/v1/passkeys' and setup.startswith('m1-permissions'):
        return 200, {'ok': True, 'passkeys': [{'id': 'pk1', 'name': 'Phone', 'createdAt': '2026-12-01T10:00:00.000Z', 'lastUsedAt': None}]}
    if setup.startswith(('m1-keep-all', 'm1-assist-keep')):
        kept = [('Ama Owusu', 'ama.owusu', 'GH'), ('Bilal Haddad', 'bilal', 'LB'), ('Chiara Rossi', 'chiara', 'IT'), ('Kwame Mensah', 'kwame.walks', 'GH'), ('Lucía Torres', 'lucia.torres', 'ES'), ('Mei Lin', 'mei', 'SG'), ('Noor', 'noor', 'MA'), ('Priya Raman', 'priya', 'IN'), ('Sofía Ramírez', 'sofia.r', 'MX'), ('Tomás Silva', 'tomas', 'BR'), ('Yuki Tanaka', 'yuki', 'JP'), ('Zanele Dlamini', 'zanele', 'ZA')]
        if path == '/v1/me/keep-up':
            if setup.endswith('offline'):
                return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t be reached right now.'}
            return 200, {'ok': True, 'withYou': None, 'keepingUpWith': [] if setup.endswith('nobody') else [{'userId': f'usr_a{i}', 'displayName': n, 'username': u, 'country': c} for i, (n, u, c) in enumerate(kept)]}
        if path == '/v1/me/keep-up-settings':
            one = lambda i, **x: {'target': 'person', 'targetId': f'usr_a{i}', 'setting': {'level': 'live-only', 'kinds': {}, 'roundUp': 'daily', 'where': ['phone', 'app'], 'pausedUntil': None, 'liveThroughQuiet': False, **x}}
            return 200, {'ok': True, 'settings': [one(1), one(3, pausedUntil='2099-01-03T08:00:00.000Z'), one(4, level='nothing'), one(5, level='everything')]}
    if setup.startswith('m1-watch-topic'):
        if path == '/v1/me/keep-up-settings':
            return 200, {'ok': True, 'settings': []}
        if path == '/v1/videos/sets':
            # One YuhGlint with a YuhTopic: Keep up is in its details, never over the video (owner, 2026-12-24).
            v = {'id': 'vid_V1', 'format': 'glints', 'seconds': 41, 'aspect': 0.563, 'title': 'Party jollof over firewood', 'description': 'Smoky party jollof cooked over firewood.', 'language': 'en', 'country': 'NG', 'topic': 'Food',
                 'creator': {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VV1', 'displayName': 'Amara Obi', 'username': 'amara.obi', 'country': 'NG'}, 'copies': {'main': {'bytes': 4200000, 'height': 720}, 'small': {'bytes': 980000, 'height': 360}},
                 'comments': 'everyone', 'engagement': {'like': 'treasured', 'comment': 'thought-provoking', 'date': 'enduring', 'mineral': 'diamond'}, 'openToRequests': False, 'postedAt': '2026-12-02T08:00:00.000Z', 'mine': {'reaction': None, 'keepingUp': False},
                 'loudness': None, 'captions': None, 'hashtags': ['jollof'], 'saveable': False, 'still': {'bytes': 18000}}
            return 200, {'ok': True, 'set': {'format': 'glints', 'kind': 'fresh', 'size': 1, 'countries': 1, 'complete': False, 'items': [v]}}
    if setup.startswith('m1-things'):
        THINGS = [{'target': 'kin', 'id': 'kin_music', 'name': None, 'interest': 'music'}, {'target': 'space', 'id': 'spc_1', 'name': 'Weavers of Bonwire and the friends who learn from them'}, {'target': 'course', 'id': 'crs_1', 'name': 'Kente weaving, from the first thread to the last'}, {'target': 'shop', 'id': 'usr_s1', 'name': '@amara.ngozi.prints', 'item': 'lst_1'}, {'target': 'place', 'id': 'BA', 'name': None}, {'target': 'topic', 'id': 'street food', 'name': 'Street food'}, {'target': 'blog-topic', 'id': 'safety', 'name': 'Safety'}]
        if path == '/v1/me/keep-up':
            return 200, {'ok': True, 'withYou': None, 'keepingUpWith': [{'userId': 'usr_a0', 'displayName': 'Ama Owusu', 'username': 'ama.owusu', 'country': 'GH'}, {'userId': 'usr_a4', 'displayName': 'Lucía Torres', 'username': 'lucia.torres', 'country': 'ES'}]}
        if path == '/v1/me/keep-up-settings':
            paused = {'level': 'choice', 'kinds': {'posts': 'daily', 'events': 'daily'}, 'roundUp': 'daily', 'where': ['phone', 'app'], 'pausedUntil': '2099-01-03T08:00:00.000Z', 'liveThroughQuiet': False}
            return 200, {'ok': True, 'settings': [{'target': 'kin', 'targetId': 'kin_music', 'setting': paused}] if setup == 'm1-things-paused' else []}
        if path == '/v1/me/keep-up-things':
            return 200, {'ok': True, 'things': THINGS}
        if path == '/v1/me/keep-up-things/blog-topics':
            return 200, {'ok': True, 'topics': [{'id': 'creators', 'name': 'Creators'}, {'id': 'culture', 'name': 'Culture'}, {'id': 'safety', 'name': 'Safety'}]}
        if path == '/v1/notifications':
            return 200, {'ok': True, 'unread': 1, 'items': [
                {'id': 'evt_t1', 'kind': 'keep-up-thing', 'subject': 'space:spc_1', 'at': '2026-12-24T09:50:00.000Z', 'unread': True, 'others': 0, 'link': {'thing': THINGS[1], 'live': 'yes'}, 'person': None, 'actions': ['remind-1h'], 'why': {'because': 'thing', 'what': 'live'}, 'remindAt': None},
                {'id': 'evt_r1', 'kind': 'keep-up-round-up', 'subject': 'round-up:2026-12-23', 'at': '2026-12-23T17:00:00.000Z', 'unread': False, 'others': 0, 'link': {}, 'person': None, 'actions': ['remind-1h'], 'why': {'because': 'round-up'}, 'remindAt': None}]}
        if path.startswith('/v1/me/keep-up-news/'):
            kinds = {'kin': ['posts', 'events'], 'space': ['announcements', 'posts', 'live'], 'course': ['lessons'], 'shop': ['listings', 'price-drops'], 'place': ['daily', 'blog-posts'], 'topic': ['round-up'], 'blog-topic': ['posts']}
            return 200, {'ok': True, 'at': '2026-12-23T17:00:00.000Z', 'groups': [], 'things': [{**t, 'kinds': kinds[t['target']]} for t in THINGS]}
    if path == '/v1/me/important-live':
        return 200, {'ok': True, 'from': None}
    if path == '/v1/me/keep-ups/ready':
        return 200, {'ok': True, 'items': []}
    if setup == 'm1-round-up-kept' and (path == '/v1/notifications' or path.startswith('/v1/me/keep-up-news')):
        return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t be reached right now.'}
    if path == '/v1/me/keep-ups/quieter':
        return 200, {'ok': True, 'person': {'userId': 'usr_k1', 'displayName': 'Kwame Mensah', 'username': 'kwame.walks', 'country': 'GH'} if setup == 'm1-notice-quieter' and req.method == 'GET' else None}
    if setup.startswith('m1-event') and path.startswith('/v1/me/event-alerts/'):
        if setup in ('m1-event-offline', 'm1-event-gone'):
            return (503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t be reached right now.'}) if setup == 'm1-event-offline' else (404, {'ok': False, 'code': 'notFound', 'message': 'This event isn’t available.'})
        quiet = setup == 'm1-event-quiet'
        return 200, {'ok': True, 'title': 'Sunday drawing together', 'about': None, 'startsAt': '2099-01-04T22:30:00.000Z', 'minutes': 60, 'link': 'https://app.yuhshi.com/world/events/yev_1', 'recorded': quiet, 'spaceId': 'spc_1', 'ticket': not quiet, 'quiet': quiet, 'host': {'userId': 'usr_k2', 'displayName': 'Lucía Torres', 'username': 'lucia.torres', 'country': 'ES'}, 'keepsUp': False}
    if setup.startswith(('m1-notice', 'm1-event')) and path == '/v1/notifications':
        kwame = {'userId': 'usr_k1', 'displayName': 'Kwame Mensah', 'username': 'kwame.walks', 'country': 'GH'}
        several = {'id': 'live', 'kind': 'pub-live', 'subject': 'live', 'at': '2026-12-24T09:50:00.000Z', 'unread': True, 'others': 0, 'several': True, 'link': {}, 'person': None, 'actions': [], 'why': None, 'remindAt': None}
        one = {'id': 'evt_l1', 'kind': 'pub-live', 'subject': 'pub_9', 'at': '2026-12-24T09:50:00.000Z', 'unread': True, 'others': 0, 'link': {'pubId': 'pub_9', **({'country': 'ES'} if setup.startswith('m1-event') or setup == 'm1-notice-event' else {})}, 'person': {'userId': 'usr_k2', 'displayName': 'Lucía Torres', 'username': 'lucia.torres', 'country': 'ES'}, 'actions': ['join', 'remind-1h', 'pause'], 'why': {'because': 'live-only', 'what': 'live'}, 'remindAt': None}
        return 200, {'ok': True, 'unread': 2, 'items': [several if setup == 'm1-notice-several' else one,
            {'id': 'evt_n1', 'kind': 'keep-up-new', 'subject': 'usr_k1', 'at': '2026-12-24T09:30:00.000Z', 'unread': True, 'others': 0, 'link': {}, 'person': kwame, 'actions': ['watch-later', 'pause', 'remind-1h'], 'why': {'because': 'choice', 'what': 'glints'}, 'remindAt': None},
            *([{'id': 'evt_e9', 'kind': 'event-reminder', 'subject': 'yev_1', 'at': '2026-12-24T09:20:00.000Z', 'unread': True, 'others': 0, 'link': {'eventId': 'yev_1'}, 'person': {'userId': 'usr_k2', 'displayName': 'Lucía Torres', 'username': 'lucia.torres', 'country': 'ES'}, 'actions': [], 'why': {'because': 'event', 'what': 'day-before'}, 'remindAt': None},
               {'id': 'evt_e8', 'kind': 'event-recording', 'subject': 'yev_2', 'at': '2026-12-24T08:20:00.000Z', 'unread': False, 'others': 0, 'link': {'eventId': 'yev_2'}, 'person': {'userId': 'usr_k2', 'displayName': 'Lucía Torres', 'username': 'lucia.torres', 'country': 'ES'}, 'actions': [], 'why': {'because': 'event', 'what': 'recordings'}, 'remindAt': None},
               {'id': 'evt_w1', 'kind': 'keep-up-week', 'subject': 'week:2026-12-20', 'at': '2026-12-20T17:00:00.000Z', 'unread': False, 'others': 0, 'link': {}, 'person': None, 'actions': ['remind-1h'], 'why': {'because': 'round-up'}, 'remindAt': None}] if setup.startswith('m1-event') or setup == 'm1-notice-event' else []),
            {'id': 'evt_r1', 'kind': 'keep-up-round-up', 'subject': 'round-up:2026-12-23', 'at': '2026-12-23T17:00:00.000Z', 'unread': False, 'others': 0, 'link': {}, 'person': None, 'actions': ['remind-1h'], 'why': {'because': 'round-up'}, 'remindAt': '2026-12-24T11:15:00.000Z'},
            {'id': 'evt_c1', 'kind': 'reply', 'subject': 'cmt_3', 'at': '2026-12-22T09:20:00.000Z', 'unread': False, 'others': 2, 'link': {'videoId': 'vid_V1', 'commentId': 'cmt_3'}, 'person': kwame, 'actions': [], 'why': None, 'remindAt': None}]}
    if setup.startswith('m1-notice') and path.endswith('/act'):
        return (503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t be reached right now.'}) if setup == 'm1-notice-offline' else (200, {'ok': True, 'said': 'Saved to Watch later'})
    if setup in ('m1-keep-up-sound', 'm1-keep-letter') and path == '/v1/me/keep-up':
        return 200, {'ok': True, 'withYou': None, 'keepingUpWith': [{'userId': 'usr_k1', 'displayName': 'Kwame Mensah', 'username': 'kwame.walks', 'country': 'GH'}]}
    if setup == 'm1-keep-letter' and path == '/v1/me/keep-up-settings':
        return 200, {'ok': True, 'settings': [{'target': 'person', 'targetId': 'usr_k1', 'setting': {'level': 'everything', 'kinds': {}, 'roundUp': 'daily', 'where': ['letter'], 'pausedUntil': None, 'liveThroughQuiet': False}}]}
    if setup == 'm1-keep-up-sound' and path == '/v1/me/keep-up-settings':
        return 200, {'ok': True, 'settings': [{'target': 'person', 'targetId': 'usr_k1', 'setting': {'level': 'live-only', 'kinds': {}, 'roundUp': 'daily', 'where': ['phone', 'app'], 'pausedUntil': None, 'liveThroughQuiet': True, 'sound': 'tine'}}]}
    if path == '/v1/notifications' and setup.startswith('m1-keep-up-news'):
        return 200, {'ok': True, 'unread': 1, 'items': [
            {'id': 'evt_r1', 'kind': 'keep-up-round-up', 'subject': 'round-up:2026-12-23', 'at': '2026-12-23T17:00:00.000Z', 'unread': True, 'others': 0, 'link': {}, 'person': None},
            {'id': 'evt_r2', 'kind': 'keep-up-new', 'subject': 'usr_k1', 'at': '2026-12-23T12:00:00.000Z', 'unread': False, 'others': 0, 'link': {}, 'person': {'userId': 'usr_k1', 'displayName': 'Kwame Mensah', 'username': 'kwame.walks', 'country': 'GH'}}]}
    if path.startswith('/v1/me/keep-up-news/'):
        thing = lambda i, fmt, title, what='video', at=None: {'what': what, 'id': i, 'format': fmt, 'title': title, 'wide': False, 'startsAt': at}
        if setup == 'm1-keep-up-news-week':
            return 200, {'ok': True, 'at': '2026-12-20T17:00:00.000Z', 'groups': [
                {'person': {'userId': 'usr_k1', 'displayName': 'Kwame Mensah', 'username': 'kwame.walks', 'country': 'GH'}, 'things': [thing('crs_1', 'course', 'Kente weaving, from the first thread to the last', 'course'), thing('pub_8', 'missed', None, 'missed', '2026-12-18T19:00:00.000Z')]},
                {'person': {'userId': 'usr_k2', 'displayName': 'Lucía Torres', 'username': 'lucia.torres', 'country': 'ES'}, 'things': [thing('yev_1', 'event', 'Sunday drawing together', 'event', '2026-12-27T16:00:00.000Z'), thing('pub_7', 'missed', 'Painting the harbour at sunset', 'missed', '2026-12-19T17:30:00.000Z')]}]}
        return 200, {'ok': True, 'at': '2026-12-23T17:00:00.000Z', 'groups': [] if setup == 'm1-keep-up-news-none' else [
            {'person': {'userId': 'usr_k1', 'displayName': 'Kwame Mensah', 'username': 'kwame.walks', 'country': 'GH'}, 'things': [thing('vid_k1', 'glints', 'Weaving kente with my uncle, from the first thread to the last'), thing('vid_k2', 'glints', None), thing('vid_k3', 'yarns', None)]},
            {'person': {'userId': 'usr_k2', 'displayName': 'Lucía Torres', 'username': 'lucia.torres', 'country': 'ES'}, 'things': [thing('yev_1', 'event', 'Sunday drawing together', 'event', '2026-12-27T16:00:00.000Z'), thing('lst_1', 'listing', 'Basket patterns to print', 'listing'), thing('svl_1', 'list', 'Songs my grandmother sang while the bread was rising', 'list'), thing('vid_k4', 'lessons', 'Three first strokes with a brush')]}]}
    if path in ('/v1/me/push', '/v1/me/push/prefs'):
        on = setup in ('m1-push-on', 'm1-push-more', 'm1-push-sounds')
        return 200, {'ok': True, 'key': 'BA', 'shared': False, 'letter': {'m1-keep-all-week': 'off', 'm1-keep-letter': 'no-email'}.get(setup, 'on'), 'prefs': {'quiet': {'from': 22, 'to': 7} if on else None, 'names': True, 'sounds': True, 'start': None, 'saverRoundUps': False, 'week': 'letter' if setup == 'm1-keep-all-week' else 'off', 'roundUpHour': 18, 'holidayUntil': '2099-01-03T08:00:00.000Z' if setup == 'm1-push-more' else None},
                     'devices': [{'id': 'dev_1', 'kind': 'web', 'name': 'Chrome on Windows', 'here': True}, {'id': 'dev_2', 'kind': 'android', 'name': 'Samsung Galaxy A14', 'here': False}] if on else []}
    if path == '/v1/me/push/here':
        return 200, {'ok': True}
    if path == '/v1/me/emails':
        full = setup != 'm1-emails-new'
        return 200, {'ok': True, 'email': 'ama.mensah.nkrumah@example.com' if full else None, 'stopped': setup == 'm1-emails', 'word': 'mango river' if full else None, 'summaries': 'daily', 'pausedUntil': '2027-01-08T12:00:00.000Z' if setup == 'm1-emails-end' else None,
                     'choices': {'keep-ups': True, 'bookings': True, 'learning': True, 'creators': False, 'yuhshi-day': True}}
    if path.split('?')[0] == '/v1/me/emails/sent':
        return 200, {'ok': True, 'more': setup == 'm1-emails-end', 'items': [] if setup == 'm1-emails-new' else [
            {'id': 'evt_e1', 'area': 'orders', 'subject': 'News about “Lagos street food, step by step, with my grandmother’s recipes”', 'lang': 'en', 'at': '2026-12-23T09:00:00.000Z'},
            {'id': 'evt_e2', 'area': 'account', 'subject': 'New sign-in to your account', 'lang': 'en', 'at': '2026-12-22T18:30:00.000Z'}]}
    if path.startswith('/v1/me/emails/sent/'):
        return 200, {'ok': True, 'id': 'evt_e1', 'lang': 'en', 'translated': True, 'at': '2026-12-23T09:00:00.000Z', 'subject': 'News about “Lagos street food, step by step, with my grandmother’s recipes”', 'body': ['Your order has moved on.'], 'facts': [['Order', 'YS-ORD-7K3Q-92XD'], ['Now', 'Delivered']], 'button': {'label': 'Open the order', 'path': '/market/order'}}
    if path == '/v1/me/findable':
        return 200, {'ok': True, 'on': True}
    if path == '/v1/search':
        if setup == 'm1-search-offline':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi can’t be reached right now.'}
        if setup not in ('m1-search', 'm1-search-things', 'm1-search-more'):
            return 200, {'ok': True, 'people': [], 'videos': [], 'more': {'people': False, 'videos': False}}
        who = lambda n, name, username, country, keep=False, script=None: {'userId': f'usr_s{n}', 'username': username, 'displayName': name, 'nameScript': script, 'country': country, 'keepingUp': keep}
        clip = lambda n, title, by, country, wide=False, **more: {'id': f'vid_s{n}', 'format': 'glints', 'title': title, 'topic': None, 'hashtags': [], 'seconds': 34, 'wide': wide, 'country': country, 'by': by, **more}
        return 200, {'ok': True, 'people': [
            who(1, 'Culann Byrne', 'culann.byrne', 'IE', True), who(2, 'Culture Mbeki', 'culture_mbeki', 'ZA'), who(3, 'Amal Cultrera', 'amal.cultrera', 'IT', script='أمل'),
            who(4, 'Cullen Ortega', 'cullen.o', 'MX'), who(5, 'Cula Tavares', 'cula', 'CV'), who(6, 'Culver Lindqvist', 'culver', 'SE')],
            'videos': [clip(1, 'Cultivating yams with my grandmother in the hills above Bafoussam', 'Kwame Mensah', 'CM'), clip(2, 'Culture night in Accra', 'Efua Sarpong', 'GH', True),
                       clip(3, None, 'Lucía Torres', 'ES', topic='Cultures'), clip(4, 'Cultivo de café paso a paso', 'Mateo Rojas', 'CO', format='lessons')],
            'things': [{'kind': k, 'id': f'{k}_1', 'name': n, 'by': b, 'place': p, 'at': a} for k, n, b, p, a in (
                ('course', 'Cultures at the table: cooking from six kitchens', 'Amara Okafor', None, None), ('event', 'Culture swap: greetings and good manners', 'Mateo Rojas', 'CO', '2027-01-09T17:00:00.000Z'),
                ('item', 'Cultivating indigo, a dyer’s notebook', 'Efua Sarpong', None, None), ('space', 'Culture keepers of the Grassfields', None, None, None), ('post', 'Culture notes: why a gift is given with both hands', None, None, '2026-12-20T09:00:00.000Z'), ('shop', 'Culture cloth by Efua', 'Efua Sarpong', None, None))],
            'more': {'people': True, 'videos': False, 'things': ['item']}}
    if path == '/v1/kin':
        return 200, {'ok': True, 'groups': [{'id': 'kin_1', 'interest': 'food', 'core': False, 'name': 'Cultural dances', 'about': None, 'joined': False}]}
    if path == '/v1/me/leaving':
        parts = [{'name': 'YuhShi-1.zip', 'bytes': 18_400_000, 'kind': 'data'}, {'name': 'Harvest day in Bafoussam with my grandmother and all her sisters.mp4', 'bytes': 62_000_000, 'kind': 'video'}, {'name': 'Market morning.mp4', 'bytes': 9_800_000, 'kind': 'video'}]
        d = {'m1-data-making': {'id': 'adl_1', 'status': 'making', 'until': None, 'again': False, 'parts': []}, 'm1-data-ready': {'id': 'adl_1', 'status': 'ready', 'until': '2026-12-30T08:00:00.000Z', 'again': False, 'parts': parts}}.get(setup)
        return 200, {'ok': True, 'leaving': None, 'first': ['orders', 'explore', 'live', 'staff'] if setup == 'm1-leave-first' else [],
                     'lose': {'usdMinor': 128_450, 'gifts': 12, 'refundable': 5} if setup == 'm1-leave-lose' else {'usdMinor': 0, 'gifts': 0, 'refundable': 0}, 'download': d}
    if path == '/v1/me/leaving/back':
        return 200, {'ok': True, 'back': setup == 'm1-welcome-back'}
    if path == '/v1/me/support':
        about = {'videos': ('yuhvids', 'upload'), 'account': ('account', 'code'), 'market': ('yuhmarket', 'refund')}
        case = lambda n, topic, state, last, theirs, unread, at: {'id': f'sup_{n}', 'number': f'YS-4K7QW{n}', 'topic': topic, 'service': about[topic][0], 'area': about[topic][1], 'state': state, 'at': at, 'unread': unread, 'last': last, 'theirs': theirs}
        return 200, {'ok': True, 'here': setup == 'm1-support-here', 'known': ['yuhmarket/refund'], 'cases': [case(4, 'market', 'open', 'My order was never delivered', False, False, '2026-12-23T07:20:00.000Z')] if setup == 'm1-support-about' else [] if setup == 'm1-support-first' else [
            case(2, 'videos', 'answered', 'Your video is checked now. Please look again and tell me if you can see it.', True, True, '2026-12-23T07:20:00.000Z'),
            case(3, 'account', 'closed', 'Thank you, it works', False, False, '2026-12-20T10:00:00.000Z')]}
    if path == '/v1/me/support/items':
        return 200, {'ok': True, 'kind': 'order', 'items': [
            {'kind': 'order', 'id': 'mor_1', 'title': 'Basket patterns from Bamenda, the complete collection', 'number': 'YM-7K2Q9M', 'state': 'delivered', 'at': '2026-12-20T10:00:00.000Z'},
            {'kind': 'order', 'id': 'mor_2', 'title': 'Kente pattern pack', 'number': 'YM-3H8W1P', 'state': 'paid', 'at': '2026-12-11T10:00:00.000Z'}]}
    if path.startswith('/v1/me/support/sup_') and method == 'GET':
        closed = setup in ('m1-support-closed', 'm1-support-old')
        m = lambda n, mine, at, words, **more: {'id': f'spm_{n}', 'mine': mine, 'words': words, 'translated': False, 'photo': None, 'checking': False, 'at': at, 'fresh': False, **more}
        if setup == 'm1-support-merged':
            return 200, {'ok': True, 'id': 'sup_2', 'number': 'YS-4K7QW2', 'topic': 'videos', 'state': 'closed', 'stars': None, 'here': False, 'writing': False, 'reopen': False, 'merged': {'id': 'sup_3', 'number': 'YS-4K7QW3'}, 'messages': []}
        if setup.startswith('m1-support-live') or setup == 'm1-support-change':
            e = lambda n, at, kind, name=None, to=None, team=None: {'id': f'spe_{n}', 'kind': kind, 'name': name, 'to': to, 'team': team, 'at': f'2026-12-23T07:{at}.000Z'}
            live = lambda state, *names, **more: {'state': state, 'names': list(names), 'leave': False, 'tell': False, 'other': False, **more}
            base = {'ok': True, 'id': 'sup_2', 'number': 'YS-4K7QW2', 'topic': 'payments', 'service': 'yuhpass', 'area': 'charged', 'item': {'kind': 'payment', 'id': 'pay_1', 'title': 'YuhPass Plus', 'number': 'pay_1', 'state': 'captured', 'at': '2026-12-23T06:00:00.000Z'}, 'state': 'open', 'stars': None, 'here': True, 'writing': False, 'reopen': False, 'merged': None, 'known': False}
            asked = m(1, True, '2026-12-23T07:00:00.000Z', 'My YuhPass was paid twice this morning. I only pressed Pay once. How do I sign out until it is fixed?', sign='read')
            hello = m(2, False, '2026-12-23T07:03:00.000Z', 'Hello Kofi, I’m John. I can see both payments. Let me look at the second one.', by='John')
            start = [e(1, '00:10', 'looking'), e(2, '01:00', 'next')]
            if setup in ('m1-support-live-wait', 'm1-support-change'):
                return 200, {**base, 'known': True, 'live': live('queue', leave=True), 'events': [e(1, '00:10', 'looking'), e(2, '01:00', 'queue')], 'messages': [{**asked, 'sign': 'received'}]}
            if setup == 'm1-support-live-away':
                return 200, {**base, 'live': live('away'), 'events': [*start, e(3, '02:00', 'joined', 'John'), e(4, '05:00', 'lost', 'John'), e(5, '05:01', 'nobody')], 'messages': [asked, hello]}
            passed = [e(3, '02:00', 'joined', 'John'), e(4, '05:00', 'passing', 'John', team='payments'), e(5, '06:00', 'moved', 'John', 'Mercy', 'payments'), e(6, '06:01', 'fresh', 'Mercy')]
            if setup == 'm1-support-live-fold':
                return 200, {**base, 'live': live('on', 'Mercy', 'Aisha'), 'events': [*start, *passed, e(7, '06:10', 'both'), e(8, '06:20', 'senior', 'Aisha')], 'messages': [asked, m(3, False, '2026-12-23T07:08:00.000Z', 'The second payment goes back to your card today.', by='Aisha', translated=True, original='Le deuxième paiement revient sur votre carte aujourd’hui.')]}
            return 200, {**base, 'writing': True, 'live': live('on', 'Mercy', other=True), 'events': [*start, *passed], 'messages': [asked, hello, m(3, False, '2026-12-23T07:07:00.000Z', 'Hello Kofi, I’m Mercy. I’ve read everything above. I’m sending the second payment back now.', by='Mercy')]}
        if setup == 'm1-support-assist':
            return 200, {'ok': True, 'id': 'sup_2', 'number': 'YS-4K7QW2', 'topic': 'account', 'state': 'open', 'stars': None, 'here': False, 'writing': False, 'reopen': False, 'merged': None, 'follows': 'YS-4K7QW3', 'messages': [
                m(1, True, '2026-12-23T07:00:00.000Z', 'How do I sign out of YuhShi on my sister’s tablet? I used it at her house in Bafoussam yesterday.', sign='received')]}
        return 200, {'ok': True, 'id': 'sup_2', 'number': 'YS-4K7QW2', 'topic': 'videos', 'state': 'closed' if closed else 'answered', 'stars': None, 'here': True, 'writing': not closed, 'reopen': setup == 'm1-support-closed', 'merged': None, 'messages': [
            m(1, True, '2026-12-23T07:00:00.000Z', 'My video about the harvest in Bafoussam stays at Checking since this morning. I tried again twice.', sign='read'),
            m(2, True, '2026-12-23T07:01:00.000Z', '', photo='pho_1', checking=True, sign='read'),
            m(3, False, '2026-12-23T07:20:00.000Z', 'Thank you for telling us. Your video is checked now. Please look again and tell me if you can see it.', fresh=True)]}
    if path == '/v1/me/letter':
        on = setup == 'm1-letter-on'
        if method == 'PUT':
            return 200, {'ok': True, 'state': 'on' if on else 'waiting'}
        names = [('company', 'Company'), ('creators', 'Creators'), ('culture', 'Culture'), ('learning', 'Learning'), ('product-news', 'Product news'), ('release-notes', 'Release notes'), ('safety', 'Safety')]
        return 200, {'ok': True, 'email': None if setup == 'm1-letter-none' else 'amara.ngozi.adaeze.okafor@example.com', 'state': 'on' if on else 'off', 'topics': ['safety', 'culture', 'product-news'], 'day': 'monday', 'hour': 8, 'known': [{'id': i, 'name': n} for i, n in names]}
    if path == '/v1/me/chat-signs':
        return 200, {'ok': True, 'read': True, 'doing': True}
    if path == '/v1/chat/received' or path.endswith('/doing') and method == 'POST':
        return 200, {'ok': True}
    if path == '/v1/chat/doing':
        return 200, {'ok': True, 'doing': {KWAME['userId']: 'writing', LUCIA['userId']: 'photo'} if setup == 'm1-list-doing' else {}}
    if path.startswith('/v1/chat/with/') and path.endswith('/now'):
        return 200, {'ok': True, 'doing': 'writing' if setup == 'm1-doing' else None, 'newest': MSG(8), 'sign': {'id': MSG(8), 'state': 'read' if setup == 'm1-doing' else 'received'}}
    if path == '/v1/chat/people':
        return 200, {'ok': True, 'people': [] if setup == 'm1-none' else [KWAME, ADAEZE, LUCIA, {**KWAME, 'userId': KOFI_YARNS, 'displayName': 'Kofi Boateng', 'username': 'kofi.b'}]}
    if path == '/v1/chat/list':
        last = lambda n, mine, at, words, what='words': {'id': MSG(n), 'mine': mine, 'at': at, 'removed': False, 'words': words, 'what': what, **({'sign': 'read'} if mine else {})}
        return 200, {'ok': True, 'unread': setup != 'm1-none', 'chats': [] if setup == 'm1-none' else [
            {'person': KWAME, 'unread': True, 'last': last(8, False, '2026-12-23T07:12:00.000Z', 'Tomatoes and peppers. Come and see them whenever you like, the whole garden is open this week and my sister is here too.')},
            {'person': LUCIA, 'unread': False, 'last': last(9, True, '2026-12-22T18:00:00.000Z', '', 'reaction')},
        ]}
    if path == '/v1/public/blog' and setup.startswith('m1-assist'):
        post = lambda slug, title, summary, day: {'slug': slug, 'title': title, 'summary': summary, 'publishedAt': f'2026-12-{day}T08:00:00.000Z', 'cover': None, 'topics': ['product-news'], 'author': 'YuhShi', 'updatedAt': None, 'minutes': 3}
        return 200, {'ok': True, 'page': 1, 'pages': 1, 'total': 2, 'topics': [], 'posts': [
            post('yuhyarn-replies', 'Reply to YuhYarns in private', 'Replies and reactions now go to the creator alone, in YuhChat.', '22'),
            post('floating-player', 'Keep watching while you do other things', 'Videos and calls carry on in a small player.', '21')]}
    if setup == 'm1-tips' and path.startswith('/v1/chat/with/') and method == 'GET':
        return 200, {**messages(), 'messages': []}
    if path.startswith('/v1/chat/with/') and method == 'GET' and '/media/' not in path:
        out = messages(setup not in ('m1-ended', 'm1-gone'))
        if setup == 'm1-gone':
            out['person'] = {**KWAME, 'username': None, 'displayName': None, 'country': None}
        for one in out['messages']:
            if one['mine'] and not one.get('removed'):
                one['sign'] = 'received' if one['id'] == MSG(8) and setup != 'm1-doing' else 'read'
        if setup == 'm1-doing':
            next(x for x in out['messages'] if x['id'] == MSG(6))['fresh'] = True
        return 200, out
    if path.startswith('/v1/chat/with/') and method == 'POST':
        return 200, {'ok': True}
    if path.startswith('/v1/chat/messages/') and path.endswith('/translate'):
        return 200, {'ok': True, 'words': 'Tomatoes and peppers. Come and see them whenever you like.', 'lang': 'en', 'from': 'es'}
    if path == '/v1/yarns' and setup.startswith('m1-yarn'):
        who = {**KWAME, 'userId': KOFI_YARNS}
        y = lambda i, **more: {'id': f'vid_01HZZZZZZZZZZZZZZZZZZZZZ{i}', 'format': 'yarns', 'seconds': 12, 'aspect': 0.563, 'title': None, 'description': None, 'language': 'en', 'country': 'GH', 'creator': who, 'copies': {'main': {'bytes': 4200000, 'height': 720}, 'small': {'bytes': 980000, 'height': 360}}, 'comments': 'everyone', 'postedAt': '2026-12-23T07:00:00.000Z', 'saveable': True, 'seen': False, 'link': 'https://yuhshi.com/v/abc', 'mine': {'reaction': None, 'keepingUp': True, 'listed': False}, 'captions': None, **more}
        card = {'copies': {'main': {'bytes': 0, 'height': 0}, 'small': None}, 'seconds': 8, 'card': {'words': 'My garden this morning', 'card': 'fusion'}} if setup == 'm1-yarn-question' else {}
        return 200, {'ok': True, 'links': {}, 'paused': [], 'yarns': [y('01', place='Accra', **card, **({'own': True, 'watched': 12} if setup in OWN else {})), y('02')]}
    if path == '/v1/yarns/replies':
        state = {'can': True, 'why': None, 'quick': QUICK}
        if setup == 'm1-yarn-off':
            state = {'can': False, 'why': 'not-both', 'quick': QUICK}
        if setup == 'm1-yarn-question':
            state['ask'] = {'kind': 'question', 'question': 'What should I plant next?', 'options': [], 'answer': None}
        if setup == 'm1-yarn-poll':
            state['ask'] = {'kind': 'poll', 'question': 'What should I plant next?', 'options': ['Tomatoes', 'Peppers', 'Sweet potatoes'], 'answer': 'Peppers'}
        if setup in OWN:
            state = {'can': False, 'why': 'own', 'quick': QUICK, 'setting': {'who': 'chosen' if setup == 'm1-yarn-who' else 'keepups', 'chosen': [KWAME['userId']]}, 'ask': {'kind': 'poll', 'question': 'What should I plant next?', 'options': ['Tomatoes', 'Peppers'], 'answer': None}}
        ids = req.url.split('ids=')[-1].split('&')[0].replace('%2C', ',').split(',')
        return 200, {'ok': True, 'replies': {i: state for i in ids}}
    if path.startswith('/v1/yarns/') and path.endswith('/got'):
        got = lambda p, **o: {'person': p, 'liked': None, 'reaction': None, 'replied': False, 'answer': None, 'chat': True, **o}
        return 200, {'ok': True, 'ask': {'kind': 'poll', 'question': 'What should I plant next?', 'options': ['Tomatoes', 'Peppers']}, 'people': [
            got(KWAME, reaction={'kind': 'sticker', 'id': 'star-eyes'}, replied=True, answer='Peppers'), got(ADAEZE, reaction={'kind': 'flag', 'id': 'GH'}), got(LUCIA, liked='inspired', chat=False)]}
    return None


OWN = ('m1-yarn-own', 'm1-yarn-got', 'm1-yarn-who', 'm1-yarn-ask')


def prepare(page, setup):
    if not setup:
        return
    if setup.startswith('m1-push'):
        want = {'m1-push-on': 'on', 'm1-push-sounds': 'on', 'm1-push-more': 'on', 'm1-push-install': 'install', 'm1-push-blocked': 'blocked'}.get(setup, 'off')
        page.add_init_script(f"window.__yuhPush = '{want}'")
        page.reload()
        page.get_by_test_id('push-card' if setup == 'm1-push-card' else f'push-{want}').wait_for()
        if setup == 'm1-push-more':
            page.get_by_test_id('push-holiday-until').scroll_into_view_if_needed()
        if setup == 'm1-push-sounds':
            page.get_by_test_id('push-tones').scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        return
    if setup.startswith('m1-perm'):
        # What this browser and person said: a camera blocked and a microphone allowed in Settings, nothing yet in the rest.
        says = "{ camera: 'blocked', microphone: 'granted', keep: 'ask' }" if setup.startswith('m1-permissions') else "{ camera: 'blocked', microphone: 'granted', said: 'yes' }" if setup.endswith('blocked') else "{ camera: 'ask', microphone: 'ask' }"
        page.add_init_script(f"window.__yuhPermissions = {says}; window.__yuhPush = 'off';")
        if setup == 'm1-perm-beside':
            page.add_init_script("navigator.mediaDevices.getUserMedia = () => new Promise(() => undefined);")
        page.reload()
        if setup.startswith('m1-permissions'):
            page.get_by_test_id('permissions-alerts').wait_for()
            if setup == 'm1-permissions-end':
                page.get_by_test_id('permissions-never').scroll_into_view_if_needed()
            if setup == 'm1-permissions-one':
                page.get_by_test_id('permission-camera').click()
                page.get_by_test_id('permission-steps').wait_for()
        elif setup == 'm1-perm-film':
            page.get_by_test_id('tab-create').click()
            page.get_by_test_id('create').wait_for()
            # Nothing is asked for on YuhShi, which films nothing yet; a filming mode asks.
            page.wait_for_timeout(500)
            assert page.get_by_test_id('permission-continue').count() == 0, 'asked for the camera before anything films'
            page.keyboard.press('1')
            page.get_by_test_id('permission-continue').wait_for()
        elif setup.endswith('blocked'):
            page.get_by_test_id('permission-blocked').wait_for()
        else:
            page.get_by_test_id('permission-continue').wait_for()
            page.wait_for_timeout(400)
            if setup == 'm1-perm-call-quiet':
                page.get_by_test_id('permission-sound').click()
                page.get_by_test_id('now-camera-quiet').wait_for()
            if setup == 'm1-perm-beside':
                page.get_by_test_id('permission-continue').click()
                page.get_by_test_id('now-call').wait_for()
        page.wait_for_timeout(500)
        return
    if setup.startswith('m1-keep-all'):
        page.get_by_test_id({'m1-keep-all-nobody': 'keep-all-nobody', 'm1-keep-all-offline': 'keep-all-offline'}.get(setup, 'keep-all-usr_a0')).wait_for()
        if setup in ('m1-keep-all-pick', 'm1-keep-all-sheet', 'm1-keep-all-undo'):
            page.get_by_test_id('keep-all-many').click()
            for i in (0, 2, 3):
                page.get_by_test_id(f'keep-all-usr_a{i}').click()
        if setup in ('m1-keep-all-sheet', 'm1-keep-all-undo'):
            page.get_by_test_id('keep-all-change').click()
            page.get_by_test_id('keep-all-to-weekly').wait_for()
        if setup == 'm1-keep-all-undo':
            page.get_by_test_id('keep-all-to-weekly').click()
            page.get_by_test_id('keep-all-undo').wait_for()
        if setup == 'm1-keep-all-week':
            page.get_by_test_id('letter-note-off').scroll_into_view_if_needed()
        if setup in ('m1-keep-all-list', 'm1-keep-all-pick', 'm1-keep-all-undo'):
            page.get_by_test_id('keep-all-search').evaluate('e => e.scrollIntoView({block: "start"})')
        page.wait_for_timeout(400)
        return
    if setup.startswith('m1-assist-keep'):
        page.get_by_test_id('assist').wait_for()
        page.wait_for_timeout(500)
        page.get_by_test_id('assist-words').fill('نبهني فقط عند بث Ama المباشر' if page.locator('html').get_attribute('lang') == 'ar' else 'Notify me only when Ama goes live')
        page.get_by_test_id('assist-send').click()
        page.get_by_test_id('assist-keep-open').wait_for()
        if setup.endswith('sheet'):
            # The answer has come to its place once the keyboard has gone (400 ms): tapped as a person would, after that.
            page.wait_for_timeout(700)
            page.get_by_test_id('assist-keep-open').click()
            page.get_by_test_id('keepup-keep').wait_for()
        page.wait_for_timeout(500)
        return
    if setup == 'm1-round-up-kept':
        page.evaluate('''async () => {
          const me = (await (await fetch('/v1/me')).json()).userId ?? null;
          const db = await new Promise((ok, no) => { const r = indexedDB.open('yuh_video_downloads', 1); r.onupgradeneeded = () => { r.result.createObjectStore('meta'); r.result.createObjectStore('files'); }; r.onsuccess = () => ok(r.result); r.onerror = no; });
          const t = db.transaction(['meta'], 'readwrite'); const at = new Date().toISOString();
          [['vid_a', 'Weaving kente with my uncle, from the first thread to the last', 'Kwame Mensah'], ['vid_b', null, 'Lucía Torres']].forEach(([id, title, creator]) => t.objectStore('meta').put({ id, ownerId: window.__me ?? me, format: 'glints', title, creator, seconds: 24, aspect: 0.5625, bytes: 0, savedAt: at, openedAt: at, from: 'round-up' }, id));
          await new Promise((ok) => (t.oncomplete = ok)); db.close();
        }''')
        page.reload()
        page.get_by_test_id('notifications-kept').click()
        page.get_by_test_id('news-kept').wait_for()
        page.wait_for_timeout(400)
        return
    if setup == 'm1-notice-quieter':
        page.get_by_test_id('push-card-no').click()
        page.get_by_test_id('quieter').wait_for()
        page.wait_for_timeout(300)
        return
    if setup.startswith('m1-raised'):
        # Sound and Play/Pause beside the video raised above YuhComments (owner, 2026-12-25).
        page.get_by_test_id('video-comments').click()
        page.get_by_test_id('comment-cmt_1').wait_for()
        page.wait_for_timeout(500)
        if setup == 'm1-raised-off' and page.get_by_test_id('raised-sound').count():
            b = page.get_by_test_id('raised-sound')
            if b.get_attribute('data-on') == 'yes':
                b.click()
        if setup == 'm1-raised-typing':
            page.get_by_test_id('comment-words-vid_V1').click()
            page.get_by_test_id('comment-words-vid_V1').type('So green')
        if setup == 'm1-raised-emoji':
            page.get_by_test_id('comment-words-vid_V1').click()
            page.wait_for_timeout(500)
            page.get_by_test_id('comment-attach-vid_V1').click(delay=150)
            page.get_by_test_id('comment-picker-vid_V1-grid').wait_for(timeout=15000)
        page.wait_for_timeout(700)
        return
    if setup.startswith('m1-watch-topic'):
        title = page.get_by_test_id('video-title').first
        title.click()
        try:
            page.get_by_test_id('sheet-details').wait_for(timeout=1500)
        except Exception:
            title.click()
        keep = page.get_by_test_id('thing-keep-topic')
        keep.scroll_into_view_if_needed()
        if setup != 'm1-watch-topic':
            keep.click()
            page.get_by_test_id('thing-alerts').wait_for()
        if setup == 'm1-watch-topic-on':
            page.keyboard.press('Escape')
            page.get_by_test_id('thing-alerts').wait_for(state='detached')
        page.wait_for_timeout(500)
        return
    if setup == 'm1-things-news':
        page.get_by_test_id('note-evt_t1').wait_for()
        page.get_by_test_id('note-evt_r1').click()
        page.get_by_test_id('news-thing-kin').wait_for()
        page.wait_for_timeout(400)
        return
    if setup.startswith('m1-things'):
        page.get_by_test_id('keep-all-kin:kin_music').wait_for()
        if setup == 'm1-things':
            page.get_by_test_id('keep-all-kind-menu').evaluate('e => e.scrollIntoView({block: "start"})')
        if setup == 'm1-things-kind':
            page.get_by_test_id('keep-all-kind-menu').click()
            page.get_by_test_id('keep-all-kind-topic').scroll_into_view_if_needed()
        if setup == 'm1-things-many':
            page.get_by_test_id('keep-all-many').click()
            for k in ('kin:kin_music', 'topic:street food'):
                page.get_by_test_id(f'keep-all-{k}').click()
            page.get_by_test_id('keep-all-change').click()
            page.get_by_test_id('keep-all-to-weekly').wait_for()
        if setup in ('m1-things-alerts', 'm1-things-paused'):
            page.get_by_test_id('keep-all-place:BA' if setup.endswith('alerts') else 'keep-all-kin:kin_music').click()
            page.get_by_test_id('thing-alerts').wait_for()
        if setup in ('m1-things-space', 'm1-things-details'):
            page.get_by_test_id('keep-all-space:spc_1').click()
            page.get_by_test_id('thing-alerts').wait_for()
        if setup == 'm1-things-details':
            page.get_by_test_id('thing-choice').click()
            page.get_by_test_id('thing-kind-posts-menu').wait_for()
        if setup in ('m1-things-place', 'm1-things-topic', 'm1-things-blog'):
            what = setup.rsplit('-', 1)[1]
            page.get_by_test_id(f'keep-all-add-{what}').click()
            page.get_by_test_id({'place': 'keep-all-place', 'topic': 'keep-all-topic', 'blog': 'keep-all-blog'}[what]).first.wait_for()
        page.wait_for_timeout(500)
        return
    if setup.startswith('m1-event'):
        page.get_by_test_id('note-more-evt_e9').click()
        page.get_by_test_id('notice-change').click()
        page.get_by_test_id('event-alerts-gone' if setup == 'm1-event-gone' else 'event-alert-starting').wait_for()
        if setup == 'm1-event-quiet':
            page.get_by_test_id('event-alerts-later').click()
            page.get_by_test_id('event-alerts-later-on').wait_for()
        page.wait_for_timeout(500)
        return
    if setup.startswith('m1-notice'):
        more = {'m1-notice-several': None, 'm1-notice-live': 'evt_l1', 'm1-notice-why': 'evt_c1', 'm1-notice-event': 'evt_e9'}.get(setup, 'evt_n1')
        page.get_by_test_id('note-evt_n1').wait_for()
        if more:
            page.get_by_test_id(f'note-more-{more}').click()
            page.get_by_test_id('notice-why').wait_for()
        if setup in ('m1-notice-done', 'm1-notice-offline'):
            page.get_by_test_id('notice-do-watch-later').click()
            (page.get_by_test_id('notice-problem') if setup.endswith('offline') else page.get_by_text('Watch later').or_(page.get_by_text('لاحقًا')).first).wait_for()
        page.wait_for_timeout(400)
        return
    if setup == 'm1-keep-letter':
        page.locator('[data-testid^=keepup-settings-]').first.click()
        page.get_by_test_id('keepup-alerts-choice').click()
        page.get_by_test_id('letter-note-no-email').scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        return
    if setup == 'm1-keep-up-sound':
        page.locator('[data-testid^=keepup-settings-]').first.click()
        page.get_by_test_id('keepup-alerts-choice').click()
        page.get_by_test_id('keepup-level-fold-row').click()
        page.get_by_test_id('keepup-level-live-only').click()
        page.get_by_test_id('keepup-sound').scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        return
    if setup.startswith('m1-keep-up-news'):
        page.get_by_test_id('note-evt_r1').click()
        if setup.endswith('week'):
            page.get_by_test_id('news-crs_1').wait_for()
            page.wait_for_timeout(300)
            return
        page.get_by_test_id('news-none' if setup.endswith('none') else 'news-vid_k1').wait_for()
        page.wait_for_timeout(300)
        return
    if setup.startswith('m1-emails'):
        page.get_by_test_id('emails-sent-none' if setup == 'm1-emails-new' else 'emails-sent-evt_e1').wait_for()
        if setup == 'm1-emails-end':
            page.get_by_test_id('emails-sent-more').scroll_into_view_if_needed()
        if setup == 'm1-emails-one':
            page.get_by_test_id('emails-sent-evt_e1').click()
            page.get_by_test_id('emails-one-open').wait_for()
        page.wait_for_timeout(300)
        return
    if setup == 'm1-find-me':
        page.get_by_test_id('find-me').scroll_into_view_if_needed()
        page.wait_for_timeout(200)
        return
    if setup.startswith('m1-search'):
        page.keyboard.press('Control+k')
        page.wait_for_timeout(300)
        page.get_by_test_id('jump-query').fill('zzzz' if setup == 'm1-search-none' else 'cul')
        page.get_by_test_id({'m1-search-none': 'jump-assist', 'm1-search-offline': 'search-offline'}.get(setup, 'search-people')).wait_for()
        page.locator('[data-testid=search-videos], [data-testid=search-offline], [data-testid=jump-assist]').first.wait_for()
        if setup == 'm1-search-things':
            page.get_by_test_id('search-space').scroll_into_view_if_needed()
        if setup == 'm1-search-more':
            page.get_by_test_id('search-more-people').click()
            page.get_by_test_id('search-apps').scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        return
    if setup.startswith('m1-yarn'):
        page.locator('[data-testid^=yarns-usr]').first.click()
        page.get_by_test_id('yarn-card').wait_for()
        page.wait_for_timeout(500)
        if setup in ('m1-yarn-reply', 'm1-yarn-reply-words', 'm1-yarn-reply-back', 'm1-yarn-sent'):
            # A second or more in, so the reply has its moment ("At 0:01").
            page.wait_for_timeout(1400)
            page.get_by_test_id('yarn-comment').click()
            page.locator('[data-part=composer]').wait_for()
            page.wait_for_timeout(400)
        if setup == 'm1-yarn-reply-words':
            page.get_by_test_id('yarn-reply-words').fill('So green! What did you plant here?')
        if setup == 'm1-yarn-reply-back':
            # Closing the keyboard plays the YuhYarn on, and the words are still there when the bar opens again. (A
            # computer has no keyboard to close: Escape does it.)
            page.get_by_test_id('yarn-reply-words').click()
            page.keyboard.type('So green! What did you')
            page.wait_for_timeout(600)
            if page.viewport_size['width'] >= 1024:
                page.keyboard.press('Escape')
            else:
                page.evaluate('document.activeElement && document.activeElement.blur()')
            page.get_by_test_id('yarn-reply').wait_for(state='detached', timeout=5000)
            page.get_by_test_id('yarn-comment').click()
            page.wait_for_timeout(600)
        if setup == 'm1-yarn-sent':
            page.get_by_test_id('yarn-quick-star-eyes').click()
            page.get_by_test_id('yarn-sent').wait_for()
        if setup == 'm1-yarn-got':
            page.get_by_test_id('yarn-comment').click()
            page.get_by_test_id(f"yarn-got-{KWAME['userId']}").wait_for()
        if setup == 'm1-yarn-who':
            page.get_by_test_id('yarn-who-button').click()
            page.get_by_test_id('yarn-who-choice').wait_for()
        if setup == 'm1-yarn-ask':
            page.get_by_test_id('yarn-more').click()
            page.get_by_test_id('yarn-row-ask').click()
            page.get_by_test_id('yarn-ask-sheet').wait_for()
        page.wait_for_timeout(400)
        return
    if setup == 'm1-none':
        return
    if setup == 'm1-welcome-back':
        page.get_by_test_id('leave-welcome-ok').wait_for()
        page.wait_for_timeout(400)
        return
    if setup.startswith('m1-data'):
        page.get_by_test_id(setup.replace('m1-', '')).wait_for()
        return
    if setup == 'm1-leave-first':
        page.get_by_test_id('leave').wait_for()
        return
    if setup == 'm1-leave-lose':
        page.get_by_test_id('leave-lose-gifts').wait_for()
        return
    if setup == 'm1-leave-sure':
        page.get_by_test_id('leave-sure').click()
        page.get_by_test_id('leave-go').scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        return
    if setup in ('m1-support-here', 'm1-support-first'):
        page.get_by_test_id('support-write').wait_for()
        return
    if setup in ('m1-support-write', 'm1-support-danger'):
        page.get_by_test_id('support-words').click()
        arabic = page.evaluate("document.documentElement.dir") == 'rtl'
        said = {'m1-support-danger': ('Someone is threatening me and I am scared', 'أنا في خطر'), 'm1-support-write': ('I want to change my username but the button is grey', 'أريد تغيير اسم المستخدم')}[setup]
        page.get_by_test_id('support-words').fill(said[arabic])
        page.get_by_test_id('support-urgent' if setup == 'm1-support-danger' else 'help-username').wait_for()
        page.wait_for_timeout(600)
        page.evaluate("document.activeElement.blur()")
        page.wait_for_timeout(600)
        return
    if setup == 'm1-support-guess':
        page.get_by_test_id('support-words').click()
        arabic = page.evaluate("document.documentElement.dir") == 'rtl'
        page.get_by_test_id('support-words').fill('تسجيل الخروج من YuhShi على جهاز أختي' if arabic else 'How do I sign out of YuhShi on my sister’s tablet?')
        page.get_by_test_id('support-topic-guess').wait_for()
        page.evaluate("document.activeElement.blur()")
        page.wait_for_timeout(600)
        return
    if setup == 'm1-support-about':
        for field, choice in (('support-service', 'yuhmarket'), ('support-area', 'refund'), ('support-item', 'mor_1')):
            page.get_by_test_id(f'{field}-menu').click()
            page.get_by_test_id(f'{field}-{choice}').click()
        page.get_by_test_id('support-same-open').wait_for()
        page.wait_for_timeout(500)
        return
    if setup == 'm1-support-change':
        page.get_by_test_id('support-case-sup_2').click()
        page.get_by_test_id('support-more').click()
        page.get_by_test_id('support-change-about').click()
        page.get_by_test_id('support-about-save').wait_for()
        page.wait_for_timeout(500)
        return
    if setup.startswith('m1-support-live'):
        page.get_by_test_id('support-case-sup_2').click()
        page.get_by_test_id({'m1-support-live-wait': 'support-assist-no', 'm1-support-live-away': 'support-line-nobody', 'm1-support-live-fold': 'support-earlier'}.get(setup, 'support-line-fresh')).wait_for()
        if setup == 'm1-support-live-menu':
            page.get_by_test_id('support-more').click()
            page.get_by_test_id('support-other').wait_for()
        if setup == 'm1-support-live-fold':
            page.get_by_test_id('support-original').click()
        return
    if setup in ('m1-support-case', 'm1-support-closed', 'm1-support-old', 'm1-support-merged', 'm1-support-assist'):
        page.get_by_test_id('support-case-sup_2').click()
        page.get_by_test_id({'m1-support-closed': 'support-reopen', 'm1-support-old': 'support-start-new', 'm1-support-merged': 'support-merged-open', 'm1-support-assist': 'support-assist-solved'}.get(setup, 'support-writing')).wait_for()
        page.wait_for_timeout(500)
        return
    if setup == 'm1-help-answer':
        page.get_by_test_id('help-block').click()
        page.get_by_test_id('help-answer-block').wait_for()
        return
    if setup == 'm1-help-find':
        page.get_by_test_id('help-find').click()
        page.get_by_test_id('help-find').fill('مفاتيح' if page.evaluate("document.documentElement.dir") == 'rtl' else 'pass')
        page.get_by_test_id('help-security').wait_for()
        page.wait_for_timeout(300)
        return
    if setup.startswith('m1-letter'):
        if setup == 'm1-letter-on':
            page.get_by_test_id('letter-send').click()
            page.get_by_test_id('letter-note').wait_for()
        return
    if setup.startswith('m1-assist'):
        if setup == 'm1-assist-news':
            page.get_by_test_id('assist-news').click()
        else:
            page.get_by_test_id('assist-words').click()
            page.get_by_test_id('assist-words').fill({'m1-assist-answer': 'How do I edit a message I sent?', 'm1-assist-none': 'What will the weather be on Friday?'}[setup] if page.locator('html').get_attribute('lang') != 'ar' or setup == 'm1-assist-none' else 'كيف أريد تعديل رسالة')
            page.get_by_test_id('assist-send').click()
        page.locator('[data-testid^=assist-answer]').first.wait_for()
        page.wait_for_timeout(500)
        return
    if setup == 'm1-list-doing':
        page.get_by_test_id('doing-ring').first.wait_for()
        return
    page.get_by_test_id(f"chat-row-{KWAME['userId']}").click()
    page.get_by_test_id('chat-messages').wait_for()
    page.wait_for_timeout(500)
    if setup == 'm1-signs':
        page.get_by_test_id(f'chat-sign-{MSG(8)}').click()
        page.get_by_test_id('sign-share-read').wait_for()
        page.wait_for_timeout(400)
    if setup == 'm1-doing':
        page.get_by_test_id('chat-doing-writing').wait_for()
        page.get_by_test_id('chat-new-line').wait_for()
        page.wait_for_timeout(400)
    if setup == 'm1-tips':
        page.get_by_test_id('chat-tips').wait_for()
    if setup in ('m1-typing', 'm1-undo'):
        page.get_by_test_id('chat-words').click()
        page.get_by_test_id('chat-words').fill('I will bring my sister on Saturday')
    if setup == 'm1-undo':
        page.get_by_test_id('chat-send').click()
        page.locator('[data-testid^=chat-out-]').wait_for()
    if setup == 'm1-edit':
        # ↑ in an empty box edits your last message.
        page.get_by_test_id('chat-words').click()
        page.keyboard.press('ArrowUp')
        page.get_by_test_id('chat-edit-words').wait_for()
    if setup in ('m1-sheet', 'm1-report'):
        more = page.get_by_test_id(f'chat-more-{MSG(6)}')
        if more.count():
            more.click()
        else:
            # Held where it can be seen: on a very small screen a bubble can be taller than the list's own room.
            bubble = page.get_by_test_id(f'chat-bubble-{MSG(6)}')
            page.wait_for_timeout(1000)
            bubble.evaluate("e => e.scrollIntoView({ block: 'center' })")
            page.wait_for_timeout(300)
            b, room = bubble.bounding_box(), page.get_by_test_id('chat-messages').bounding_box()
            top, end = max(b['y'], room['y']), min(b['y'] + b['height'], room['y'] + room['height'])
            page.mouse.move(b['x'] + b['width'] / 2, (top + end) / 2)
            page.mouse.down()
            page.wait_for_timeout(700)
            page.mouse.up()
        page.get_by_test_id('chat-sheet-rows').wait_for()
    if setup == 'm1-report':
        page.get_by_test_id('chat-sheet-report').click()
        page.get_by_test_id('chat-report-reason').wait_for()
    page.wait_for_timeout(500)


def check(page, name):
    out = []
    if name.startswith('m1-raised'):
        # On either side of the picture, above the sheet, whole on the screen and really under a finger; on a wide screen
        # YuhComments stands beside the video, and nothing is raised.
        geo = page.evaluate("""() => { const R = (e) => { const r = e && e.getBoundingClientRect(); return r && [r.left, r.top, r.right, r.bottom].map(Math.round); };
          const one = (t) => { const e = document.querySelector(`[data-testid=${t}]`); if (!e) return null; const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { at: R(e), hit: !!h && e.contains(h), on: e.dataset.on }; };
          const vids = [...document.querySelectorAll('[data-testid=watch-vid_V1] video')].map(R).filter((r) => r[2] - r[0] > 20);
          return { play: one('raised-play'), sound: one('raised-sound'), vid: vids[0] || null, sheet: R(document.querySelector('[data-part=sheet]')), wide: innerWidth, high: innerHeight }; }""")
        if geo['wide'] >= 900 or geo['wide'] >= geo['high']:
            if geo['play'] or geo['sound']:
                out.append(f'the buttons of the raised video show beside the full video: {geo}')
        elif not geo['play'] or not geo['sound']:
            out.append(f'no Sound or Play/Pause beside the raised video: {geo}')
        else:
            p, s = geo['play'], geo['sound']
            for k, b in (('Play/Pause', p), ('Sound', s)):
                l, t, r, f = b['at']
                if not b['hit'] or l < 0 or t < 0 or r > geo['wide'] or r - l < 44 or f - t < 44 or (geo['sheet'] and f > geo['sheet'][1]):
                    out.append(f'{k} beside the raised video can not be tapped whole: {geo}')
            if p['at'][2] > s['at'][0] or (geo['vid'] and (p['at'][2] > geo['vid'][0] + 1 or s['at'][0] < geo['vid'][2] - 1)):
                out.append(f'Play/Pause stands left of the picture and Sound right of it, in every language: {geo}')
            if name == 'm1-raised-off' and s['on'] != 'no':
                out.append('Sound beside the raised video does not turn the sound off')
    if name in ('m1-chat-with', 'm1-chat-typing', 'm1-chat-undo', 'm1-chat-doing'):
        # The newest message is in sight above the bar, and nothing lies under it.
        geo = page.evaluate("""() => { const m = [...document.querySelectorAll('[data-part=chat-message]')].pop()?.getBoundingClientRect(); const b = document.querySelector('[data-testid=chat-foot] [data-part=composer]')?.getBoundingClientRect();
          return { last: m && Math.round(m.bottom), bar: b && Math.round(b.top), foot: b && Math.round(b.bottom), high: innerHeight }; }""")
        if not geo['last'] or geo['last'] > geo['bar'] + 1:
            out.append(f'the newest message is under the writing bar: {geo}')
        if page.locator('[data-testid=tab-bar]:visible').count() and page.viewport_size['width'] < 768:
            out.append('the bottom bar shows under a chat; the writing bar takes its place (rule 24)')
    if name == 'm1-yarn-reply-back' and page.get_by_test_id('yarn-reply-words').input_value() != 'So green! What did you':
        out.append('the words of a reply are lost when the keyboard is closed')
    if name in ('m1-yarn-poll', 'm1-yarn-question', 'm1-yarn-own'):
        # The Ask sticker never lies over the bar or the name.
        geo = page.evaluate("""() => { const R = (t) => { const e = document.querySelector(`[data-testid=${t}]`); const r = e && e.getBoundingClientRect(); return r && [Math.round(r.top), Math.round(r.bottom)]; }; return { ask: R('yarn-ask'), bar: R('yarn-comment'), top: R('yarn-top') }; }""")
        if not geo['ask'] or geo['ask'][1] > geo['bar'][0] or geo['ask'][0] < geo['top'][1]:
            out.append(f'the Ask sticker meets the bar or the name: {geo}')
    if name in ('m1-assist-answer', 'm1-assist-none'):
        # The keyboard steps aside: the answer starts in sight, and where there is room its button stands above the bar.
        a = page.locator('[data-testid^=assist-answer-]').first.bounding_box()
        b = page.get_by_test_id('assist-open-editMessage' if name == 'm1-assist-answer' else 'assist-tell').bounding_box()
        room = page.get_by_test_id('assist-list').bounding_box()
        foot = page.locator('[data-testid=assist-foot] [data-part=composer]').bounding_box()
        if a['y'] < room['y'] - 1 or a['y'] + 40 > foot['y'] or (room['height'] > 500 and b['y'] + b['height'] > foot['y'] + 1):
            out.append(f'the answer is not in sight: {a} {b} {room} {foot}')
    if name.startswith('m1-yarn') and page.get_by_text('YuhComment').count():
        out.append('a YuhYarn still offers public YuhComments')
    return out
