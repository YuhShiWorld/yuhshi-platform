"""Also live on: the screen checks (session M5), read by m5.py: what the pretend server says and how each picture is reached."""
C = 'm5-out'
STATES = [(C + n, p, True, C + n) for n, p in [
    ('', '/discover'), ('-pick', '/discover'), ('-connect', '/discover'), ('-add', '/discover'), ('-add-kind', '/discover'), ('-add-menu', '/discover'), ('-failed', '/discover'),
    ('-host', '/keepups'), ('-sheet', '/keepups'), ('-none', '/keepups'), ('-keepups', '/keepups'), ('-invited', '/keepups'), ('-guest', '/keepups'),
    ('-earlier', '/profile/replays')]]
STAGE = ('-host', '-sheet', '-none', '-keepups', '-invited', '-guest')
AMA = {'userId': 'usr_1', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'}
KOFI = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}
KINDS = ['facebook-key', 'instagram', 'kick', 'linkedin', 'tiktok', 'twitch', 'x', 'youtube-key', 'other']


def account(a, name, state, handle=None):
    return {'account': a, 'name': name, 'shape': 'wide', 'handle': handle, 'onlyFor': 'page' if a == 'facebook' else None, 'state': state}


SAVED = [{'id': 'pos_1', 'kind': 'twitch', 'name': 'Twitch', 'shape': 'wide', 'host': 'live.twitch.tv'},
         {'id': 'pos_2', 'kind': 'other', 'name': 'Bonwire community radio and television', 'shape': 'tall', 'host': 'ingest.bonwire-community-television.example.com'}]


def place(n, p, name, state, **o):
    return {'id': f'pbo_{n}', 'place': p, 'name': name, 'shape': 'wide', 'state': state, 'link': None, 'problem': None, **o}


ON = [place(1, 'youtube', 'YouTube', 'live', link='https://www.youtube.com/watch?v=abc'), place(2, 'facebook', 'Facebook', 'failed', problem='not-taken'), place(3, 'other', 'Bonwire community radio and television', 'starting')]


def said(st, method, path):
    k = st[len(C):]
    if path == '/v1/pub/me':
        return 200, {'ok': True, 'plan': 'ok', 'ageChecked': True, 'minutesLeft': 180, 'live': None, 'roomsOpen': True}
    if path == '/v1/pub/outside':
        if k == '-failed':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Not now.'}
        bare = k in ('-connect', '-add', '-add-kind', '-add-menu')
        return 200, {'ok': True, 'plan': True, 'kinds': KINDS, 'saved': [] if bare else SAVED,
                     'accounts': [account('facebook', 'Facebook', 'off'), account('youtube', 'YouTube', 'not-set-up')] if bare else [account('facebook', 'Facebook', 'ready', 'Bonwire Weavers'), account('youtube', 'YouTube', 'allow', '@amaweaves')],
                     'earlier': [{**place(4, 'youtube', 'YouTube', 'ended', link='https://www.youtube.com/watch?v=abc'), 'pubId': 'pub_1', 'title': 'Kente weaving live from Bonwire', 'startedAt': '2026-12-17T18:00:00.000Z'},
                                 {**place(5, 'twitch', 'Twitch', 'ended'), 'pubId': 'pub_1', 'title': None, 'startedAt': '2026-12-16T18:00:00.000Z'}] if k == '-earlier' else []}
    if k in STAGE and path == '/v1/pub/pub_1/outside':
        if k in ('-invited', '-guest'):
            return 200, {'ok': True, 'places': [{'name': 'YouTube'}, {'name': 'Twitch'}], 'you': {'ok': False}}
        return 200, {'ok': True, 'places': ON if k in ('-host', '-sheet') else [], 'you': None}
    if k in STAGE and path == '/v1/pub/pub_1':
        host = k not in ('-invited', '-guest')
        return 200, {'ok': True, 'pub': {
            'id': 'pub_1', 'title': 'Kente weaving live from Bonwire', 'host': AMA if host else KOFI, 'youAreHost': host, 'audience': ('keepups' if k == '-keepups' else 'public') if host else None,
            'startedAt': '2026-12-18T10:00:00.000Z', 'live': True, 'ended': None, 'onScreen': [AMA] if host else [KOFI] + ([AMA] if k == '-guest' else []), 'youOnScreen': host or k == '-guest', 'youInvited': k == '-invited',
            'watchers': [] if host else None, 'counts': {'watching': 12, 'minutesLeft': 120, 'warn': False} if host else None}}
    return None


def prepare(page, setup):
    k = setup[len(C):]
    tid = page.get_by_test_id
    if k == '-earlier':
        tid('outside-earlier-pbo_4').scroll_into_view_if_needed()
        return
    if k in STAGE:
        tid('keepups-pub-pub_1').click()
        tid('pub-room').wait_for()
        tid('pub-chat').wait_for(state='attached')
        if k == '-invited':
            return tid('pub-invited-outside').wait_for()
        if k == '-host':
            return page.wait_for_timeout(500)
        # Small screens keep the door in the people sheet.
        door = tid('live-outside').or_(tid('pub-people')).first
        door.wait_for()
        if k == '-guest':
            tid('live-outside').or_(tid('pub-invited-outside')).first.wait_for()
            if tid('pub-invited-outside').count():
                tid('pub-invited-outside').click()
                return tid('outside-guest-sheet').wait_for()
        if tid('live-outside').count():
            tid('live-outside').click()
        else:
            tid('pub-people').click()
            tid('live-outside-row').click()
        tid('outside-guest-sheet' if k == '-guest' else 'outside-live-sheet').wait_for()
        if k == '-sheet':
            tid('outside-now').wait_for()
        return page.wait_for_timeout(400)
    tid('tab-create').click()
    tid('create').wait_for()
    page.keyboard.press('4')
    tid('create-live').wait_for()
    way = tid('create-live-way-menu')
    if way.count():
        way.first.click()
    tid('create-live-way').get_by_role('radio').nth(1).click()
    row = tid('create-live-outside-open')
    row.scroll_into_view_if_needed()
    if k == '':
        return page.wait_for_timeout(300)
    row.click()
    if k == '-failed':
        return tid('outside-failed').wait_for()
    tid('outside-pick').wait_for()
    if k == '-pick':
        tid('outside-account-facebook').click()
        tid('outside-saved-pos_1').click()
    if k.startswith('-add'):
        tid('outside-add').click()
        tid('outside-add-form').scroll_into_view_if_needed()
        tid('outside-kind-menu').click()
        if k == '-add-menu':
            return page.wait_for_timeout(300)
        if k == '-add':
            page.keyboard.press('Escape')
        else:
            tid('outside-kind').get_by_role('radio', name='Instagram').click()
            tid('outside-server').fill('rtmps://live-upload.instagram.com:443/rtmp/')
            tid('outside-key').fill('IG-1234-secret')
            tid('outside-save').scroll_into_view_if_needed()
    page.wait_for_timeout(300)
