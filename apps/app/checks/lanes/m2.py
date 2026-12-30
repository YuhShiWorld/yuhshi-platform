"""Screen checks of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm2-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""
import datetime
import os
import re
import urllib.parse

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# YuhCheck improvements (owner, 2026-12-23): the host's own check-in in YuhPub and in an event room, with No open.
# Each borrows l20.py's room for that host (`LIKE`) and changes only the clock, so the check-in is due as it opens.
STATES = [
    ('m2-yuhcheck-pub-host', '/keepups', True, 'm2-yuhcheck-pub-host'),
    ('m2-yuhcheck-event-host', '/world/events', True, 'm2-yuhcheck-event-host'),
    # YuhHop's places (B9): "Meet someone from <country>" chosen in YuhHop's own choices, the list searched.
    ('m2-hop-from', '/now', True, 'm2-hop-from'),
    # Text on pictures (B11): words, an emoji, a flag and a sticker on a photo, one turned; and a drag in progress with
    # the centre guide and the bin.
    ('m2-text-photo', '/yuhshi', True, 'm2-text-photo'),
    ('m2-text-drag', '/yuhshi', True, 'm2-text-drag'),
    # YuhDrop (open build list B8, B9): the Drops side, a drop playing, the starter's offer, someone else's ask, and a
    # YuhGo that records.
    ('m2-drops-side', '/discover', True, 'm2-drops-side'),
    ('m2-drop-player', '/discover', True, 'm2-drop-player'),
    ('m2-drop-cut', '/discover', True, 'm2-drop-cut'),
    # Layout for you: the sheet, Side by side, Equal turns, and six people in the Grid with places switched.
    ('m2-drop-layout', '/discover', True, 'm2-drop-layout'),
    ('m2-drop-side', '/discover', True, 'm2-drop-side'),
    ('m2-drop-turns', '/discover', True, 'm2-drop-turns'),
    ('m2-drop-six', '/discover', True, 'm2-drop-six'),
    ('m2-drop-offer', '/discover', True, 'm2-drop-offer'),
    ('m2-drop-ask', '/discover', True, 'm2-drop-ask'),
    ('m2-call-recording', '/discover', True, 'm2-call-recording'),
    # YuhHop's on-phone nudity check: the runtime and model load from YuhShi's own files and give a score here.
    ('m2-hop-safety-check', '/discover', True, 'm2-hop-safety-check'),
    # Minimal controls, step 2 (owner, 2026-12-09): YuhStudio's post screen with its choices as rows, and one row's
    # sheet open (Who sees it, with nothing chosen yet).
    ('m2-post-rows', '/discover/post', True, 'm2-post-rows'),
    ('m2-post-who', '/discover/post', True, 'm2-post-who'),
    # Tips from YuhAssist in a call: the spark on Phrases, then the tip first in the Phrases sheet.
    ('m2-hop-tip', '/now', True, 'm2-hop-tip'),
    # Message signs in YuhTurns: your newest turn Read, and the other person adding a photo or video.
    ('m2-turn-signs', '/yuhshi', True, 'm2-turn-signs'),
    # YuhShi's own camera from a held camera icon (owner, 2026-12-24): open, and recording.
    ('m2-quick-camera', '/yuhshi', True, 'm2-quick-camera'),
    ('m2-quick-camera-rec', '/yuhshi', True, 'm2-quick-camera-rec'),
    # YuhPub hours in YuhPass Fam: the Go live panel with the family's shared minutes running low, and Add YuhPub Hours.
    ('m2-live-fam', '/discover', True, 'm2-live-fam'),
    # A G-YuhGo with live captions in the grid: the caption line sits above the pictures' names, never over one.
    ('m2-group-names', '/discover', True, 'm2-group-names'),
    # Notices that ask something or warn: a dropped call you were in, a harmful file, numbers shared with you, a survey.
    ('m2-notice-new', '/notifications', True, 'm2-notice-new'),
    # Share Out, posting straight (L22, owner 2026-12-24): Connect TikTok; TikTok connected with who can see it and the
    # posts sent from here; and WhatsApp Status, which no app may post to, saying so and using the share screen.
    ('m2-share-connect', '/discover/mine', True, 'm2-share-connect'),
    ('m2-share-tiktok', '/discover/mine', True, 'm2-share-tiktok'),
    ('m2-share-screen', '/discover/mine', True, 'm2-share-screen'),
    # Continue with YuhShi (owner, 2026-12-24): the screen a company sends people to, the same while the app is still
    # being made, a TV's code, the companies in Connected apps, and a company's own apps at /developers.
    ('m2-continue-allow', '/continue?ask=cva_kumasikitchens00001', True, 'm2-continue-allow'),
    ('m2-continue-testing', '/continue?ask=cva_kumasikitchens00002', True, 'm2-continue-testing'),
    ('m2-continue-device', '/continue/device?code=BCDFGHJK', True, 'm2-continue-device'),
    ('m2-continue-companies', '/settings/apps', True, 'm2-continue-companies'),
    ('m2-developers', '/developers/continue', True, 'm2-developers'),
    ('m2-developers-domain', '/developers/continue', True, 'm2-developers-domain'),
    # Music from partners (registers/music.v1.json): the editor's Add sound with YuhShi's own tracks, Epidemic Sound and
    # Pixabay; a partner track added, with its credit; and a search that finds nothing.
    ('m2-music', '/yuhshi', True, 'm2-music'),
    ('m2-music-added', '/yuhshi', True, 'm2-music-added'),
    ('m2-music-none', '/yuhshi', True, 'm2-music-none'),
    # YuhShi Day in YuhStudio (L37): on the Day, a photo's text tools with the Day sheet (the frame and the stickers);
    # a video with the Day frame and a hello on it; and the Day's "studio" part paused by staff, with no Day button.
    ('m2-day-studio', '/yuhshi', True, 'm2-day-studio'),
    ('m2-day-video', '/yuhshi', True, 'm2-day-video'),
    ('m2-day-paused', '/yuhshi', True, 'm2-day-paused'),
    # Showing your screen in a call (registers/calls.v1.json screenShare): YuhGo's why-first sheet; a screen being shown
    # in a YuhGo, with its line and Stop; and the same in a G-YuhGo.
    ('m2-screen-ask', '/discover', True, 'm2-screen-ask'),
    ('m2-screen-on', '/discover', True, 'm2-screen-on'),
    ('m2-screen-group', '/discover', True, 'm2-screen-group'),
    # Reactions in a call: the eight, one shown in a YuhHop and in a G-YuhGo; and someone hidden for me.
    ('m2-react-sheet', '/now', True, 'm2-react-sheet'),
    ('m2-react', '/now', True, 'm2-react'),
    ('m2-react-group', '/discover', True, 'm2-react-group'),
    ('m2-hide', '/discover', True, 'm2-hide'),
    ('m2-hidden', '/discover', True, 'm2-hidden'),
    # After a call: thanks, Keep up and the new stamp; and End for everyone counted down with Undo.
    ('m2-goodbye', '/now', True, 'm2-goodbye'),
    ('m2-goodbye-group', '/discover', True, 'm2-goodbye-group'),
    ('m2-ending', '/discover', True, 'm2-ending'),
    # Reactions in a YuhPub, from people watching.
    ('m2-react-pub', '/keepups', True, 'm2-react-pub'),
    # Reactions in a room (YuhEvent; YuhSpace rooms, classes and YuhExplore are the same stage): someone who only
    # listens sends one and sees others'; the host's sheet with the switch; and switched off for everyone.
    ('m2-react-event', '/world/events', True, 'm2-react-event'),
    ('m2-react-event-host', '/world/events', True, 'm2-react-event-host'),
    ('m2-react-event-off', '/world/events', True, 'm2-react-event-off'),
]
DAY_SETUPS = ('m2-day-studio', 'm2-day-video', 'm2-day-paused')
SCREEN_SETUPS = ('m2-screen-ask', 'm2-screen-on', 'm2-screen-group')
# The browser's picker can't be answered in a check: a drawn screen stands in for the one a person would choose.
FAKE_SCREEN = """() => { navigator.mediaDevices.getDisplayMedia = async () => { const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const x = c.getContext('2d'); const paint = () => { x.fillStyle = '#f3f1ea'; x.fillRect(0, 0, 1280, 720); x.fillStyle = '#25283A'; x.font = '700 56px sans-serif';
  x.fillText('Kumasi market prices, week 41', 80, 140); x.font = '400 36px sans-serif'; ['Yams · 12 cedis', 'Plantain · 8 cedis', 'Tomatoes · 6 cedis'].forEach((t, i) => x.fillText(t, 80, 260 + i * 80)); };
  paint(); setInterval(paint, 500); return c.captureStream(15); }; }"""


def _screen_open(page, more):
    if page.get_by_test_id('call-screen').count() and page.get_by_test_id('call-screen').first.is_visible():
        page.get_by_test_id('call-screen').first.click()
    else:
        page.get_by_test_id(more).click()
        page.get_by_test_id('call-screen').last.click()
    page.get_by_test_id('call-screen-sheet').wait_for()
LIKE = {'m2-react-event': 'event-room-audience', 'm2-react-event-host': 'event-room-host', 'm2-react-event-off': 'event-room-host', 'm2-react-sheet': 'now-call-captions', 'm2-react': 'now-call-captions', 'm2-react-group': 'group-call', 'm2-hide': 'group-call', 'm2-hidden': 'group-call', 'm2-goodbye': 'now-call-captions', 'm2-goodbye-group': 'group-call', 'm2-ending': 'group-call', 'm2-react-pub': 'pub-viewer', 'm2-screen-ask': 'go-call', 'm2-screen-on': 'go-call', 'm2-screen-group': 'group-call', 'm2-yuhcheck-pub-host': 'pub-host', 'm2-yuhcheck-event-host': 'event-room-host', 'm2-call-recording': 'go-call', 'm2-hop-tip': 'now-call-captions', 'm2-group-names': 'group-call', 'm2-share-connect': 'mine-share', 'm2-share-tiktok': 'mine-share', 'm2-share-screen': 'mine-share'}
SHARE_SETUPS = ('m2-share-connect', 'm2-share-tiktok', 'm2-share-screen')
CONTINUE_SETUPS = ('m2-continue-allow', 'm2-continue-testing', 'm2-continue-device', 'm2-continue-companies', 'm2-developers', 'm2-developers-domain')
_KK = {'id': 'cvc_kumasikitchens', 'name': 'Kumasi Kitchens', 'site': 'https://kumasikitchens.com', 'siteHost': 'kumasikitchens.com', 'privacy': 'https://kumasikitchens.com/privacy', 'live': True}
def _ask(testing=False, device=False):
    return {'ask': 'cva_kumasikitchens00001', 'app': dict(_KK, live=not testing), 'testing': testing, 'wants': ['openid', 'profile', 'email', 'adult'], 'had': None, 'realEmail': 'ama.mensah@example.com', 'adult': True, 'device': device, 'reported': False}
_DEV_APP = {'id': 'cvc_kumasikitchens', 'name': 'Kumasi Kitchens', 'site': 'https://kumasikitchens.com', 'privacy': 'https://kumasikitchens.com/privacy', 'returns': ['https://kumasikitchens.com/auth/back', 'com.kumasikitchens.app:/auth'], 'domains': ['kumasikitchens.com'], 'logoutUrl': 'https://kumasikitchens.com/auth/logout', 'public': False, 'hasSecret': True, 'scopes': ['openid', 'profile', 'email', 'adult'], 'testers': ['kofi.boateng'], 'state': 'live', 'declineReason': None, 'offReason': None, 'pending': None, 'domainTokens': {}, 'issuer': 'https://app.yuhshi.com', 'discovery': 'https://app.yuhshi.com/.well-known/openid-configuration'}
_ACCOUNTS = ['tiktok', 'instagram', 'facebook', 'youtube', 'x', 'linkedin', 'threads']
_ACCOUNT_NAMES = {'tiktok': 'TikTok', 'instagram': 'Instagram', 'facebook': 'Facebook', 'youtube': 'YouTube', 'x': 'X', 'linkedin': 'LinkedIn', 'threads': 'Threads'}
MUSIC_SETUPS = ('m2-music', 'm2-music-added', 'm2-music-none')
_TUNES = [
    {'key': 'epidemic:t1', 'source': 'epidemic', 'title': 'Harmattan morning', 'artists': ['Kofi Mensah'], 'seconds': 154, 'mood': 'calm', 'explicit': False},
    {'key': 'epidemic:t2', 'source': 'epidemic', 'title': 'Lagos after the rain, slow and warm', 'artists': ['Ngozi Adaeze Okafor-Eze', 'Ama Owusu'], 'seconds': 212, 'mood': 'warm', 'explicit': True},
]
_PICKED = [{'key': 'pixabay:123456', 'source': 'pixabay', 'title': 'Morning in Accra', 'artists': ['Ama Owusu'], 'seconds': 98, 'mood': 'bright', 'explicit': False}]
DROP_SETUPS = ('m2-drops-side', 'm2-drop-player', 'm2-drop-cut', 'm2-drop-layout', 'm2-drop-side', 'm2-drop-turns', 'm2-drop-six', 'm2-drop-offer', 'm2-drop-ask')

_AMA = {'userId': 'usr_1', 'displayName': 'Ama Mensah', 'username': 'ama.mensah'}
_KOFI = {'userId': 'usr_go1', 'displayName': 'Kofi Boateng', 'username': 'kofi.b'}
_AMARA = {'userId': 'usr_go2', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze'}
_DROPS = [
    {'id': 'drp_1', 'link': 'https://yuhshi.com/set/k7m2p9qa', 'code': 'k1', 'kind': 'yuhgo', 'countries': ['GH', 'JP'], 'title': 'Cooking jollof and onigiri together', 'starter': _KOFI, 'still': None, 'seconds': 312, 'parts': 2, 'available': True, 'reason': None, 'live': True, 'you': None},
    {'id': 'drp_2', 'code': 'k2', 'kind': 'g-yuhgo', 'countries': ['BR', 'IN', 'KE'], 'title': None, 'starter': _AMARA, 'still': None, 'seconds': 1840, 'parts': 4, 'available': True, 'reason': None, 'live': True, 'you': None},
    {'id': 'drp_3', 'code': 'k3', 'kind': 'yuhpub', 'countries': ['GH'], 'title': 'Kente weaving live from Bonwire', 'starter': _AMA, 'still': None, 'seconds': 2400, 'parts': 2, 'available': True, 'reason': None, 'live': True, 'you': {'answer': 'starter', 'starter': True, 'call': 'pub_1', 'clear': True, 'cover': True}},
]
_PLAN = {'seconds': 30, 'people': [
    {'userId': 'usr_go1', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'country': 'GH', 'clear': True, 'heard': True, 'offsetMs': 0, 'seconds': 30, 'width': 720, 'height': 1280, 'file': '/m2-drop-sample.mp4'},
    {'userId': 'usr_1', 'displayName': 'Ama Mensah', 'username': 'ama.mensah', 'country': 'JP', 'clear': False, 'heard': False, 'offsetMs': 1200, 'seconds': 28, 'width': None, 'height': None, 'file': '/m2-drop-sample.mp4'},
]}
_SIX = {'seconds': 30, 'people': [dict(_PLAN['people'][0], userId=f'usr_s{i}', displayName=n, country=c, file=f'/m2-drop-sample.mp4?{i}') for i, (n, c) in enumerate((('Kofi Boateng', 'GH'), ('Priya Raman', 'IN'), ('Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'NG'), ('Lucas Ferreira', 'BR'), ('Wanjiru Kamau', 'KE'), ('Yuki Tanaka', 'JP')))]}


GROUP_NAMES = """() => {
  const line = document.querySelector('[data-testid="call-captions-over"] [data-testid]') || document.querySelector('[data-testid="call-captions-over"]');
  if (!line) return ['no caption line'];
  const kids = [...document.querySelectorAll('[data-testid="call-captions-over"] *')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  const out = [];
  // Only what is on screen: a name scrolled out of the pictures' own area is not covered by anything.
  const box = document.querySelector('[data-testid="group-pictures"]')?.getBoundingClientRect();
  for (const n of document.querySelectorAll('[data-testid^="group-name-"]')) {
    const r = n.getBoundingClientRect();
    const a = box ? { left: Math.max(r.left, box.left), right: Math.min(r.right, box.right), top: Math.max(r.top, box.top), bottom: Math.min(r.bottom, box.bottom) } : r;
    if (a.right - a.left < 2 || a.bottom - a.top < 2) continue;
    if (kids.some((b) => b.left < a.right - 1 && b.right > a.left + 1 && b.top < a.bottom - 1 && b.bottom > a.top + 1)) out.push(`the caption line covers ${n.textContent}`);
  }
  return out;
}"""


def _iso(t):
    return t.strftime('%Y-%m-%dT%H:%M:%S.000Z')


def answer(api, method, path, req):
    mine = getattr(api, 'm2_setup', None)
    if path == '/v1/day' and getattr(api, 'setup', None) in DAY_SETUPS:
        paused = ['studio'] if api.setup == 'm2-day-paused' else []
        return (200, {'ok': True, 'year': 2027, 'date': '2027-10-09', 'timeZone': 'UTC', 'phase': 'on', 'remind': False, 'paused': paused, 'stamp': None, 'todo': None})
    if path == '/v1/music' or path.startswith('/v1/music/'):
        # Music from partners: only M2's music states have partners; elsewhere Add sound shows YuhShi's own tracks only.
        music_state = getattr(api, 'setup', None) in MUSIC_SETUPS
        if path == '/v1/music':
            if not music_state:
                return (200, {'ok': True, 'sources': []})
            none = getattr(api, 'setup', None) == 'm2-music-none' and 'term=' in req.url
            return (200, {'ok': True, 'sources': [
                {'id': 'epidemic', 'credit': 'Music from Epidemic Sound', 'tracks': [] if none else _TUNES, 'more': not none, 'available': True},
                {'id': 'pixabay', 'credit': 'Music from Pixabay', 'tracks': [] if none else _PICKED, 'more': False, 'available': True},
            ]})
        key = urllib.parse.unquote(path.split('/')[3])
        t = next((x for x in _TUNES + _PICKED if x['key'] == key), None)
        if not t:
            return (404, {'ok': False, 'code': 'notFound', 'message': 'This track isn’t available any more.', 'retryable': False})
        if path.endswith('/hear'):
            return (200, {'ok': True, 'url': '/l20-music.mp3', 'stream': 'file'})
        return (200, {'ok': True, 'track': t, 'credit': 'Music from Epidemic Sound' if t['source'] == 'epidemic' else 'Music from Pixabay', 'file': '/l20-music.mp3'})
    if mine is None and getattr(api, 'setup', None) in LIKE:
        # l20.py answers as for the borrowed room; this file remembers which state it really is.
        mine = api.m2_setup = api.setup
        api.setup = LIKE[mine]
        api.m2_t0 = datetime.datetime.now(datetime.timezone.utc)
    if getattr(api, 'setup', None) == 'm2-notice-new' and path == '/v1/notifications':
        n = lambda i, kind, subject, link=None, person=None: {'id': f'ntf_w{i}', 'kind': kind, 'subject': subject, 'at': f'2026-12-24T0{9 - i}:40:00.000Z', 'unread': i < 3, 'others': 0, 'link': link or {}, 'person': person, 'actions': [], 'why': None, 'remindAt': None}
        kofi = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}
        return (200, {'ok': True, 'unread': 3, 'items': [n(0, 'drop-ask', 'drp_1', {'dropId': 'drp_1'}, kofi), n(1, 'market-harmful', 'lst_1'), n(2, 'report-shared', 'irp_1'), n(3, 'survey-answered', 'svy_1'), n(4, 'survey-moved', 'svy_2')]})
    if path == '/v1/live/event/yev_1/moments' and method == 'GET':
        st = mine or getattr(api, 'setup', None) or ''
        if st.startswith(('event-', 'm2-')):
            now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')
            sent = [{'userId': 'usr_go2', 'name': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'NG', 'id': 'clapping', 'at': now}, {'userId': 'usr_go9', 'name': 'Priya Raman', 'country': 'IN', 'id': 'countries', 'at': now}] if mine == 'm2-react-event' else []
            return (200, {'ok': True, 'youAreHost': st in ('event-room-host', 'event-hands', 'm2-react-event-host', 'm2-react-event-off', 'm2-yuhcheck-event-host'), 'ask': None, 'party': None, 'reactions': {'on': True, 'list': sent}})
    if re.match(r'^/v1/live/event/yev_1/react', path):
        return (200, {'ok': True, 'on': False})
    if mine == 'm2-react-pub' and path.endswith('/chat') and method == 'GET':
        now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')
        return (200, {'ok': True, 'lines': [{'id': 'pch_1', 'userId': 'usr_go3', 'name': 'Priya Raman', 'isHost': False, 'words': 'Watching from Chennai!', 'at': '2026-12-18T10:01:00.000Z'}] if 'after=' not in req.url else [],
                      'reactions': [{'userId': 'usr_go2', 'name': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'NG', 'id': 'clapping', 'at': now}, {'userId': 'usr_go3', 'name': 'Priya Raman', 'country': 'IN', 'id': 'countries', 'at': now}]})
    if re.match(r'^/v1/calls/[^/]+/goodbye$', path):
        one = {'userId': 'usr_x1', 'username': 'joao.pedro', 'displayName': 'João Pedro da Silva Albuquerque', 'country': 'BR', 'keeping': False}
        if mine == 'm2-goodbye-group':
            return (200, {'ok': True, 'stamp': None, 'people': [dict(_KOFI, country='GH', keeping=True), dict(_AMARA, country='NG', keeping=False), {'userId': 'usr_go3', 'username': 'priya.raman', 'displayName': 'Priya Raman', 'country': 'IN', 'keeping': False}]})
        return (200, {'ok': True, 'stamp': 'BR', 'people': [one]}) if mine == 'm2-goodbye' else (200, {'ok': True, 'stamp': None, 'people': []})
    if mine is None and getattr(api, 'setup', None) in DROP_SETUPS:
        mine = api.m2_setup = api.setup
        api.m2_t0 = datetime.datetime.now(datetime.timezone.utc)
    if re.match(r'^/v1/exchanges/[^/]+/(now|doing)$', path):
        # Message signs in YuhTurns: nothing doing and no sign, except in M2's own state.
        if path.endswith('/doing'):
            return (200, {})
        if getattr(api, 'setup', None) == 'm2-turn-signs' and '/xch_3/' in path:
            return (200, {'doing': 'photo', 'sign': 'read'})
        return (200, {'doing': None, 'sign': None})
    if getattr(api, 'setup', None) == 'm2-live-fam' and path == '/v1/pub/me':
        return (200, {'plan': 'ok', 'ageChecked': True, 'minutesLeft': 4, 'shared': True, 'live': None, 'roomsOpen': True})
    if getattr(api, 'setup', None) in CONTINUE_SETUPS:
        st = api.setup
        if path.startswith('/v1/continue/asks/'):
            return (200, _ask(testing=st == 'm2-continue-testing', device=st == 'm2-continue-device'))
        if path == '/v1/continue/connected':
            return (200, {'companies': [
                {'id': 'cvc_kumasikitchens', 'name': 'Kumasi Kitchens', 'siteHost': 'kumasikitchens.com', 'sees': ['profile', 'email', 'adult'], 'email': 'relay', 'relay': 'k7m2qxp4rd@relay.yuhshi.com', 'relayOn': True, 'since': '2026-12-20T10:00:00.000Z', 'lastUsed': '2026-12-24T18:30:00.000Z', 'off': False},
                {'id': 'cvc_fufuclub', 'name': 'Fufu Club of Kumasi and Accra, Tuesday Evenings', 'siteHost': 'fufuclub.example', 'sees': ['email'], 'email': 'real', 'relay': None, 'relayOn': False, 'since': '2026-11-02T10:00:00.000Z', 'lastUsed': '2026-12-01T09:00:00.000Z', 'off': False},
            ]})
        if '/domain-record' in path:
            return (200, {'name': '_yuhshi.kitchens.kumasi-markets.example', 'value': 'yuhshi-domain-verification=k7m2qxp4rd8vna36tbye5hcw'})
        if path == '/v1/continue/apps':
            return (200, {'apps': [_DEV_APP, dict(_DEV_APP, id='cvc_fufuclub', name='Fufu Club', site='https://fufuclub.example', domains=[], state='declined', declineReason='Your privacy page doesn’t say what you do with email addresses.', testers=[])], 'limit': 10})
    if mine in SHARE_SETUPS:
        if path == '/v1/share/links':
            on = mine == 'm2-share-tiktok'
            return (200, {'accounts': [{'account': a, 'name': _ACCOUNT_NAMES[a], 'state': ('connected' if on and a in ('tiktok', 'instagram') else 'off'), 'handle': ('ama.mensah' if on and a in ('tiktok', 'instagram') else None), 'onlyFor': None} for a in _ACCOUNTS]})
        if path == '/v1/share/links/tiktok/creator':
            return (200, {'creator': {'nickname': 'Ama Mensah', 'privacy': ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'], 'commentOff': False, 'duetOff': False, 'stitchOff': True, 'maxSeconds': 600}})
        if path == '/v1/share/posts' and method == 'GET':
            posts = [] if mine != 'm2-share-tiktok' else [
                {'id': 'shp_1', 'destination': 'instagram-stories', 'place': 'story', 'part': 1, 'parts': 1, 'state': 'posted', 'link': 'https://www.instagram.com/stories/ama.mensah/', 'problem': None},
                {'id': 'shp_2', 'destination': 'tiktok', 'place': 'post', 'part': 1, 'parts': 2, 'state': 'processing', 'link': None, 'problem': None},
                {'id': 'shp_3', 'destination': 'instagram-reels', 'place': 'reels', 'part': 1, 'parts': 1, 'state': 'failed', 'link': None, 'problem': 'Instagram could not read the video. Try again in a few minutes.'},
            ]
            return (200, {'posts': posts})
    if mine in DROP_SETUPS:
        if path == '/v1/drops/available':
            return (200, {'available': True})
        if path == '/v1/drops' and method == 'GET':
            return (200, {'drops': _DROPS})
        if path == '/v1/drops/asks':
            ask = dict(_DROPS[0], you={'answer': 'asked', 'starter': False, 'call': 'cal_go9', 'clear': False, 'cover': False})
            return (200, {'drops': [ask] if mine == 'm2-drop-ask' else []})
        for d in _DROPS:
            if path == f"/v1/drops/{d['id']}":
                return (200, d)
            if path == f"/v1/drops/{d['id']}/plan":
                return (200, _SIX if mine == 'm2-drop-six' else _PLAN)
        if method == 'POST' and path == '/v1/drops':
            return (200, {'id': 'drp_9', 'code': 'k9'})
    if mine not in DROP_SETUPS and method == 'GET' and path in ('/v1/drops', '/v1/drops/asks'):
        # Every other state: nobody has dropped anything yet, so the Drops side is empty and there is nothing to answer.
        return (200, {'drops': []})
    if mine == 'm2-call-recording' and path == '/v1/drops/recording':
        return (200, {'recording': {'since': _iso(api.m2_t0), 'stopped': None, 'byYou': True}, 'youWant': False, 'otherWants': False, 'now': _iso(datetime.datetime.now(datetime.timezone.utc))})
    if mine == 'm2-yuhcheck-pub-host' and path.startswith('/v1/pub/pub_1') and not path.endswith('/chat') and not path.endswith('/pass'):
        # Live for 30 minutes in the preview's quick time (20 times faster): due a moment after the room opens. The
        # 5-minute warning is off, so the check-in is the only notice (never two at once).
        me_ = {'userId': 'usr_1', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'}
        longp_ = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR'}
        kofi_ = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}
        started = api.m2_t0 - datetime.timedelta(seconds=30 * 60 / 20 - 1)
        view = {'id': 'pub_1', 'title': 'Kente weaving live from Bonwire', 'host': me_, 'youAreHost': True, 'startedAt': _iso(started), 'live': True, 'ended': None,
                'onScreen': [me_, longp_], 'youOnScreen': True, 'youInvited': False,
                'watchers': [dict(kofi_, invited=False)], 'counts': {'watching': 37, 'minutesLeft': 200, 'warn': False}}
        return (200, {'ok': True, 'pub': view})
    if mine == 'm2-yuhcheck-event-host' and method == 'GET' and path == '/v1/events/yev_1':
        # The event's planned end is two minutes after the room opens: in the preview's quick time, a few seconds.
        end = api.m2_t0 + datetime.timedelta(minutes=2)
        e = {'id': 'yev_1', 'title': 'Kente weaving night', 'about': 'Learn the kente patterns with weavers from Bonwire, then try your own on paper. Bring coloured pencils.', 'topic': 'workshop', 'place': 'GH', 'language': 'en',
             'startsAt': _iso(end - datetime.timedelta(minutes=90)), 'minutes': 90, 'audience': 'public', 'host': {'userId': 'usr_1', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'},
             'youAreHost': True, 'youAreGoing': False, 'full': False, 'live': True, 'canOpen': True, 'cancelled': False, 'ended': False, 'removed': False, 'counts': {'going': 37, 'attended': 0, 'capacity': 100}}
        return (200, {'ok': True, 'event': e})
    return None


# The starter's phone keeps a recording of a YuhGo that has just ended (what drop-record.ts keeps, in its own store).
KEEP_ONE = r"""
() => new Promise((done) => {
  const req = indexedDB.open('yuh-drops', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kept', { keyPath: 'key' });
  req.onsuccess = () => {
    const tx = req.result.transaction('kept', 'readwrite');
    tx.objectStore('kept').put({ key: 'yuhgo:cal_go1', kind: 'yuhgo', ref: 'cal_go1', clear: new Blob([new Uint8Array(4096)], { type: 'video/webm' }), cover: new Blob([new Uint8Array(512)], { type: 'video/webm' }), type: 'video/webm', atMs: 0, seconds: 312, starter: true, keptAt: Date.now() });
    tx.oncomplete = () => done(true);
  };
})
"""


OPEN_PHOTO = """() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1200, 900); g.addColorStop(0, '#d7bd96'); g.addColorStop(1, '#3a312a'); x.fillStyle = g; x.fillRect(0, 0, 1200, 900);
  x.fillStyle = '#f6ede4'; x.beginPath(); x.arc(600, 420, 220, 0, 7); x.fill(); void window.yuhshiEditPhoto(c.toDataURL('image/jpeg'), 'exchange'); }"""


def _text_photo(page):
    page.evaluate(OPEN_PHOTO)
    page.get_by_test_id('editor-tools-text').wait_for(timeout=10000)
    page.get_by_test_id('editor-tools-text').click()
    page.get_by_test_id('editor-add-text').click()
    page.get_by_test_id('text-layer-typing').fill('Akwaaba to Kumasi')
    page.keyboard.press('Escape')
    page.get_by_test_id('text-tools-chosen').wait_for()
    # The next style (a box) in coral.
    page.get_by_test_id('editor-text-style').click()
    page.get_by_test_id('editor-text-colour-pulse').click()
    # A flag, from the searchable list of places.
    page.get_by_test_id('editor-add-flag').click()
    page.get_by_test_id('editor-flag-menu').click()
    page.get_by_test_id('editor-flag-search').fill('Gha')
    page.get_by_test_id('editor-flag-GH').click()
    page.wait_for_timeout(300)


def close_blocked(page):
    """Closes YuhShi's card about the camera. l20.py's own handler may close it in the same moment, so a card that is gone is fine."""
    try:
        page.get_by_test_id('permission-blocked-close').click(timeout=2000)
    except Exception:
        if page.get_by_test_id('permission-blocked-close').count():
            raise


def prepare(page, setup):
    if setup in DAY_SETUPS:
        # The morning of the first YuhShi Day; the app works the Day out from the clock.
        page.clock.set_fixed_time('2027-10-09T09:38:00Z')
        page.reload()
        page.wait_for_function("() => typeof window.yuhshiEditPhoto === 'function' && typeof window.yuhshiEditVideo === 'function'", timeout=20000)
        if setup == 'm2-day-video':
            clip = open(os.path.join(HERE, 'fixtures', 'portrait-vp9.mp4'), 'rb').read()
            page.route('**/l20-video.mp4', lambda r, *_: r.fulfill(status=200, content_type='video/mp4', body=clip))
            page.evaluate("() => fetch('/l20-video.mp4').then((r) => r.blob()).then((b) => { void window.yuhshiEditVideo(b); })")
            page.get_by_test_id('video-editor-tools').wait_for(timeout=15000)
            page.get_by_test_id('video-editor-tools-text').click()
        else:
            page.evaluate(OPEN_PHOTO)
            page.get_by_test_id('editor-tools-text').wait_for(timeout=10000)
            page.get_by_test_id('editor-tools-text').click()
        if setup == 'm2-day-paused':
            page.wait_for_timeout(800)
            return
        page.get_by_test_id('editor-day').click()
        page.get_by_test_id('editor-day-sheet').wait_for()
        page.get_by_test_id('editor-day-stickers').locator('img').first.wait_for()
        if setup == 'm2-day-video':
            page.get_by_test_id('editor-day-frame').click()
            page.get_by_test_id('editor-day-hello-GH').click()
            page.wait_for_timeout(900)
        else:
            page.wait_for_timeout(400)
        return
    if setup in CONTINUE_SETUPS:
        first = {'m2-continue-allow': 'continue-go', 'm2-continue-testing': 'continue-testing', 'm2-continue-device': 'continue-go', 'm2-continue-companies': 'continue-company-cvc_kumasikitchens', 'm2-developers': 'dev-app-cvc_kumasikitchens', 'm2-developers-domain': 'dev-app-cvc_kumasikitchens'}[setup]
        page.get_by_test_id(first).wait_for(timeout=15000)
        page.wait_for_timeout(400)
        if setup == 'm2-developers-domain':
            page.get_by_test_id('dev-domains-cvc_kumasikitchens').click()
            page.get_by_test_id('dev-domain').fill('kitchens.kumasi-markets.example')
            page.get_by_test_id('dev-domain-show').click()
            page.get_by_test_id('dev-domain-value').wait_for()
            page.wait_for_timeout(300)
    if setup in MUSIC_SETUPS:
        clip = open(os.path.join(HERE, 'fixtures', 'portrait-vp9.mp4'), 'rb').read()
        page.route('**/l20-video.mp4', lambda r, *_: r.fulfill(status=200, content_type='video/mp4', body=clip))
        tone = open(os.path.join(HERE, '..', '..', 'api', 'test', 'fixtures', 'tone.mp3'), 'rb').read()
        page.route('**/l20-music.mp3', lambda r, *_: r.fulfill(status=200, content_type='audio/mpeg', body=tone))
        page.evaluate("() => fetch('/l20-video.mp4').then((r) => r.blob()).then((b) => { void window.yuhshiEditVideo(b); })")
        page.get_by_test_id('video-editor-tools').wait_for()
        page.wait_for_timeout(600)
        page.get_by_test_id('video-editor-tools-sound').click()
        page.get_by_test_id('video-sound-library').click()
        page.get_by_test_id('video-library-sources').wait_for()
        page.get_by_test_id('video-library-sources').get_by_text('Epidemic Sound', exact=True).click()
        page.get_by_test_id('video-library-source-epidemic').wait_for()
        if setup == 'm2-music-added':
            page.get_by_test_id('video-library-epidemic:t1').click()
            page.get_by_test_id('video-volume-added').wait_for()
        if setup == 'm2-music-none':
            page.get_by_test_id('video-library-search').fill('zzq')
            page.get_by_test_id('video-library-nomatch').wait_for()
        page.wait_for_timeout(500)
        return
    if setup in SHARE_SETUPS:
        # As l20.py's mine-share: Manage first, then Share out in its sheet.
        page.get_by_test_id('mine-manage-vid_M2').scroll_into_view_if_needed()
        page.get_by_test_id('mine-manage-vid_M2').click()
        page.get_by_test_id('mine-sheet-vid_M2').wait_for()
        page.wait_for_timeout(500)
        page.get_by_test_id('mine-share-vid_M2').click()
        page.get_by_test_id('share-panel-vid_M2').wait_for()
        if setup == 'm2-share-screen':
            # With a hint under each place the list shows in place (rule 20); WhatsApp Status is tapped there.
            ws = page.get_by_test_id('share-platform-vid_M2').get_by_role('radio', name=re.compile('^WhatsApp Status'))
            ws.first.scroll_into_view_if_needed()
            ws.first.click()
            page.get_by_test_id('share-screen-hint-vid_M2').wait_for()
            page.get_by_test_id('share-screen-hint-vid_M2').scroll_into_view_if_needed()
        elif setup == 'm2-share-connect':
            page.get_by_test_id('share-connect-vid_M2').wait_for()
            page.get_by_test_id('share-connect-vid_M2').scroll_into_view_if_needed()
        else:
            page.get_by_test_id('share-tiktok-who-vid_M2').wait_for()
            page.get_by_test_id('share-posts-vid_M2').scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        return
    if setup in ('m2-post-rows', 'm2-post-who'):
        with page.expect_file_chooser() as fc:
            page.get_by_test_id('post-choose').click()
        fc.value.set_files(os.path.join(HERE, 'fixtures', 'glint.webm'))
        page.get_by_test_id('video-editor-as-is').click()
        page.get_by_test_id('post-rows').wait_for()
        page.get_by_test_id('post-row-who').scroll_into_view_if_needed()
        if setup == 'm2-post-who':
            page.get_by_test_id('post-row-who').click()
            page.get_by_test_id('post-visibility').wait_for()
        page.wait_for_timeout(400)
        return
    if setup == 'm2-hop-tip':
        page.get_by_test_id('now-tools').wait_for()
        page.get_by_test_id('call-captions-lines').wait_for(timeout=10000)
        page.get_by_test_id('now-tip-new').wait_for()
        # WebKit has no pretend camera: the card that says it is off opens over the call, and is closed as a person would.
        if page.get_by_test_id('permission-blocked').count():
            assert page.get_by_test_id('yuhcheck').count() == 0, 'a check-in shows under the card about the camera'
            close_blocked(page)
        page.get_by_test_id('now-phrases').click()
        page.get_by_test_id('now-tip').wait_for()
        page.wait_for_timeout(400)
        return
    if setup in ('m2-quick-camera', 'm2-quick-camera-rec'):
        cam = page.get_by_test_id('photo-xch_2')
        cam.scroll_into_view_if_needed()
        b = cam.bounding_box()
        page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
        page.mouse.down()
        page.wait_for_timeout(900)
        page.mouse.up()
        page.get_by_test_id('quick-camera').wait_for()
        page.get_by_test_id('quick-camera-tools').wait_for()
        page.wait_for_timeout(800)
        if setup == 'm2-quick-camera-rec':
            # No camera in this browser: it says so, with Try again and the phone's own camera, and there is nothing to record.
            if page.get_by_test_id('create-camera-off').count():
                return page.get_by_test_id('quick-camera-phone').wait_for()
            # Held: it records for as long as the finger stays down (the picture is taken while still held).
            b = page.get_by_test_id('quick-camera-shutter').bounding_box()
            page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
            page.mouse.down()
            page.get_by_test_id('quick-camera-recording').wait_for()
            page.wait_for_timeout(1300)
        return
    if setup == 'm2-turn-signs':
        page.get_by_test_id('turn-doing-xch_3-photo').wait_for()
        page.get_by_test_id('exchange-xch_3').scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        return
    if setup == 'm2-screen-group':
        page.evaluate(FAKE_SCREEN)
        page.get_by_test_id('tab-create').click()
        page.get_by_test_id('create').wait_for()
        page.keyboard.press('4')
        page.get_by_test_id('create-live').wait_for()
        page.locator('[data-testid="create-live-way-menu"], [data-testid="create-live-way"]').first.wait_for()
        if page.get_by_test_id('create-live-way-menu').count():
            page.get_by_test_id('create-live-way-menu').first.click()
        page.get_by_test_id('create-live-way').get_by_role('radio').nth(3).click()
        page.get_by_test_id('create-live-people').click()
        page.get_by_test_id('group-choose-usr_go1').click()
        page.get_by_test_id('group-choose-usr_go2').click()
        page.get_by_test_id('group-call-start').click()
        page.get_by_test_id('group-tile-usr_go1').wait_for(timeout=8000)
        if page.get_by_test_id('permission-blocked').count():
            close_blocked(page)
        page.wait_for_timeout(1000)
        _screen_open(page, 'group-more')
        page.get_by_test_id('call-screen-go').click()
        page.get_by_test_id('call-screen-line').wait_for(timeout=8000)
        page.wait_for_timeout(500)
        return
    if setup in ('m2-react-event', 'm2-react-event-host', 'm2-react-event-off'):
        host = setup != 'm2-react-event'
        page.get_by_test_id('event-yev_1').click()
        page.get_by_test_id('event-zone').wait_for()
        page.get_by_test_id('event-open' if host else 'event-join').click()
        page.get_by_test_id('event-tile-usr_go3').wait_for(timeout=8000)
        page.wait_for_timeout(2500)
        if not (page.get_by_test_id('call-react').count() and page.get_by_test_id('call-react').first.is_visible()):
            page.get_by_test_id('event-more').click()
        page.get_by_test_id('call-react').last.click()
        page.get_by_test_id('call-react-sheet').wait_for()
        if setup == 'm2-react-event-off':
            page.get_by_test_id('react-for-all').click()
            page.get_by_test_id('call-react-wave').wait_for(state='detached')
        if not host:
            page.get_by_test_id('call-react-wave').click()
            page.get_by_test_id('call-reactions').wait_for(timeout=8000)
        page.wait_for_timeout(500)
        return
    if setup == 'm2-react-pub':
        page.get_by_test_id('keepups-pub-pub_1').click() if page.get_by_test_id('keepups-pub-pub_1').count() else page.get_by_text('Kente weaving live from Bonwire').first.click()
        page.get_by_test_id('pub-room').wait_for()
        page.get_by_test_id('pub-react').click()
        page.get_by_test_id('call-react-wave').click()
        page.get_by_test_id('call-reaction-wave').wait_for()
        page.get_by_test_id('call-reaction-clapping').wait_for(timeout=8000)
        page.wait_for_timeout(400)
        return
    if setup in ('m2-react-sheet', 'm2-react', 'm2-react-group', 'm2-hide', 'm2-hidden', 'm2-goodbye', 'm2-goodbye-group', 'm2-ending'):
        tid = page.get_by_test_id
        group = setup not in ('m2-react-sheet', 'm2-react', 'm2-goodbye')
        if group:
            tid('tab-create').click()
            tid('create').wait_for()
            page.keyboard.press('4')
            tid('create-live').wait_for()
            page.locator('[data-testid="create-live-way-menu"], [data-testid="create-live-way"]').first.wait_for()
            if tid('create-live-way-menu').count():
                tid('create-live-way-menu').first.click()
            tid('create-live-way').get_by_role('radio').nth(3).click()
            tid('create-live-people').click()
            tid('group-choose-usr_go1').click()
            tid('group-choose-usr_go2').click()
            tid('group-call-start').click()
            tid('group-tile-usr_go1').wait_for(timeout=8000)
        else:
            tid('now-tools').wait_for()
        page.wait_for_timeout(1000)
        if tid('permission-blocked').count():
            close_blocked(page)
        if setup in ('m2-goodbye', 'm2-goodbye-group'):
            tid('group-leave' if group else 'now-end').click()
            tid('goodbye').wait_for(timeout=8000)
            page.wait_for_timeout(500)
            return
        if setup == 'm2-ending':
            # The countdown stands still for the picture, and Undo keeps the call on.
            tid('group-end-all').click()
            tid('group-ending').wait_for()
            tid('group-ending').click()
            tid('group-ending').wait_for(state='hidden')
            page.wait_for_timeout(300)
            assert tid('group-tile-usr_go1').count(), 'Undo did not keep the call'
            tid('group-end-all').click()
            tid('group-ending').wait_for()
            page.evaluate('() => { const n = setInterval(() => {}, 1e9); for (let i = 0; i <= n; i++) clearInterval(i) }')
            page.wait_for_timeout(300)
            return
        if setup in ('m2-hide', 'm2-hidden'):
            tid('group-tile-usr_go1').click()
            tid('group-person-hide').wait_for()
            if setup == 'm2-hidden':
                tid('group-person-hide').click()
                page.get_by_test_id('group-person-sheet').wait_for(state='hidden')
                assert page.locator('[data-testid="group-tile-usr_go1"] video').count() == 0, 'someone hidden can still be seen'
            page.wait_for_timeout(500)
            return
        if not (tid('call-react').count() and tid('call-react').first.is_visible()):
            tid('group-more' if group else 'now-more').click()
            page.wait_for_timeout(400)
        tid('call-react').last.click()
        tid('call-react-sheet').wait_for()
        page.wait_for_timeout(500)
        if setup != 'm2-react-sheet':
            tid('call-react-countries' if group else 'call-react-clapping').click()
            tid('call-reactions').wait_for()
            page.wait_for_timeout(600)
        return
    if setup == 'm2-group-names':
        page.get_by_test_id('tab-create').click()
        page.get_by_test_id('create').wait_for()
        page.keyboard.press('4')
        page.get_by_test_id('create-live').wait_for()
        menu = page.get_by_test_id('create-live-way-menu')
        page.locator('[data-testid="create-live-way-menu"], [data-testid="create-live-way"]').first.wait_for()
        if menu.count():
            menu.first.click()
        page.get_by_test_id('create-live-way').get_by_role('radio').nth(3).click()
        page.get_by_test_id('create-live-people').click()
        page.get_by_test_id('group-choose-usr_go1').click()
        page.get_by_test_id('group-choose-usr_go2').click()
        page.get_by_test_id('group-call-start').click()
        page.get_by_test_id('group-tile-usr_go1').wait_for(timeout=8000)
        if page.get_by_test_id('permission-blocked').count():
            close_blocked(page)
        page.get_by_test_id('call-captions-over').wait_for(timeout=10000)
        page.wait_for_timeout(600)
        return
    if setup == 'm2-hop-from':
        page.get_by_test_id('now-start').click()
        page.get_by_test_id('now-choices-from-menu').click()
        page.get_by_test_id('now-choices-from-search').fill('Bra')
        page.get_by_test_id('now-choices-from-BR').click()
        page.get_by_test_id('now-choices-from-menu').scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        return
    if setup in ('m2-text-photo', 'm2-text-drag'):
        _text_photo(page)
        flag = page.locator('[data-testid^="text-item-"]').last
        # On the smallest windows the editor scrolls; the picture is brought back into view before using it.
        flag.scroll_into_view_if_needed()
        page.wait_for_timeout(200)
        b = flag.bounding_box()
        if setup == 'm2-text-photo':
            # Moved up by keys and turned twice, as a keyboard user would.
            flag.focus()
            for _ in range(8):
                page.keyboard.press('ArrowUp')
            page.keyboard.press(']')
            page.keyboard.press(']')
            page.wait_for_timeout(300)
            return
        # A drag held near the middle: the centre guide shows, and the bin waits at the foot.
        page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
        page.mouse.down()
        page.mouse.move(b['x'] + b['width'] / 2 + 6, b['y'] + b['height'] / 2 + 12, steps=4)
        page.wait_for_timeout(300)
        return
    if setup in ('m2-drops-side', 'm2-drop-player', 'm2-drop-cut', 'm2-drop-layout', 'm2-drop-side', 'm2-drop-turns', 'm2-drop-six'):
        # YuhVids opens on the side it remembers: these states remember Drops.
        page.add_init_script("localStorage.setItem('yuh_prefs', JSON.stringify({ gestureGuideSeen: true, discoverSide: 'drops', autoNext: false }));")
        # Each person's picture in a drop is the file their own phone sent; here, the checks' sample clip.
        page.route('**/m2-drop-sample.mp4*', lambda r: r.fulfill(status=200, content_type='video/mp4', body=open(os.path.join(HERE, 'fixtures', 'portrait-vp9.mp4'), 'rb').read()))
        page.reload()
    if setup == 'm2-drops-side':
        page.get_by_test_id('drops-list').wait_for()
        page.get_by_test_id('drop-card-drp_3').wait_for()
        page.wait_for_timeout(500)
        return
    if setup == 'm2-drop-player':
        page.get_by_test_id('drop-card-drp_1').wait_for()
        page.get_by_test_id('drop-card-drp_1').click()
        page.get_by_test_id('drop-tile-1').wait_for()
        page.wait_for_timeout(800)
        return
    if setup in ('m2-drop-layout', 'm2-drop-side', 'm2-drop-turns', 'm2-drop-six'):
        card = 'drop-card-drp_2' if setup == 'm2-drop-six' else 'drop-card-drp_1'
        page.get_by_test_id(card).wait_for()
        page.get_by_test_id(card).click()
        page.get_by_test_id('drop-tile-1').wait_for()
        if setup == 'm2-drop-six':
            # A tap moves everyone one on, a swipe moves them back, and no picture stops playing on the way.
            where = lambda: [page.get_by_test_id(f'drop-tile-{i}').bounding_box() for i in range(6)]
            page.wait_for_timeout(900)
            before = where()
            page.get_by_test_id('drop-switch').click()
            page.wait_for_timeout(700)
            after = where()
            if before == after or sorted((round(b['x']), round(b['y'])) for b in before) != sorted((round(b['x']), round(b['y'])) for b in after):
                raise AssertionError(f'Switch places did not move everyone one place on: {before} {after}')
            box = page.get_by_test_id('drop-pictures').bounding_box()
            x, y = box['x'] + box['width'] / 2, box['y'] + 30
            rtl = page.evaluate("document.documentElement.dir === 'rtl'")
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + (-120 if rtl else 120) * min(1, box['width'] / 320), y, steps=6)
            page.mouse.up()
            page.wait_for_timeout(700)
            if [round(b['x']) for b in where()] != [round(b['x']) for b in before]:
                raise AssertionError('a swipe did not move everyone back')
            if page.evaluate("[...document.querySelectorAll('[data-testid=\"drop-pictures\"] video')].some((v) => v.paused)"):
                raise AssertionError('a picture stopped when places were switched')
            return
        page.get_by_test_id('drop-layout').click()
        page.get_by_test_id('drop-layout-sheet').wait_for()
        page.wait_for_timeout(500)
        if setup == 'm2-drop-layout':
            return
        # On a wide screen Side by side is what Grid already is, so the first other layout there is used.
        want = page.get_by_test_id('drop-layout-choice-' + ('side' if setup == 'm2-drop-side' else 'turns'))
        (want if want.count() else page.get_by_test_id('drop-layout-choice-' + ('stack' if page.get_by_test_id('drop-layout-choice-stack').count() else 'turns'))).click()
        page.get_by_test_id('drop-layout-sheet').wait_for(state='detached')
        page.wait_for_timeout(700)
        return
    if setup == 'm2-drop-cut':
        # Ama started this one, so she can cut from it.
        page.get_by_test_id('drop-card-drp_3').wait_for()
        page.get_by_test_id('drop-card-drp_3').click()
        page.get_by_test_id('drop-cut').click()
        page.get_by_test_id('drop-cut-sheet').wait_for()
        page.wait_for_timeout(600)
        return
    if setup == 'm2-drop-offer':
        page.evaluate(KEEP_ONE)
        page.reload()
        page.get_by_test_id('drop-offer').wait_for(timeout=15000)
        page.wait_for_timeout(500)
        return
    if setup == 'm2-drop-ask':
        page.get_by_test_id('drop-ask').wait_for(timeout=15000)
        page.wait_for_timeout(500)
        return
    if setup == 'm2-live-fam':
        page.get_by_test_id('tab-create').click()
        page.get_by_test_id('create').wait_for()
        page.keyboard.press('4')
        page.get_by_test_id('create-live').wait_for()
        page.locator('[data-testid="create-live-way-menu"], [data-testid="create-live-way"]').first.wait_for()
        if page.get_by_test_id('create-live-way-menu').count():
            page.get_by_test_id('create-live-way-menu').first.click()
        page.get_by_test_id('create-live-way').get_by_role('radio').nth(1).click()
        page.get_by_test_id('create-live-add-hours').wait_for()
        page.get_by_test_id('create-live-add-hours').scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        return
    if setup in ('m2-screen-ask', 'm2-screen-on'):
        page.evaluate(FAKE_SCREEN)
        page.get_by_test_id('tab-create').click()
        page.get_by_test_id('create').wait_for()
        page.keyboard.press('4')
        page.get_by_test_id('create-live').wait_for()
        page.locator('[data-testid="create-live-way-menu"], [data-testid="create-live-way"]').first.wait_for()
        if page.get_by_test_id('create-live-way-menu').count():
            page.get_by_test_id('create-live-way-menu').first.click()
            page.get_by_test_id('create-live-way').get_by_role('radio').first.or_(page.get_by_role('radio').first).first.wait_for()
        page.get_by_test_id('create-live-way').get_by_role('radio').nth(2).click()
        page.get_by_test_id('create-live-people').click()
        page.get_by_test_id('create-people').wait_for()
        page.get_by_test_id('go-call-usr_go1').click()
        page.get_by_test_id('go-call-now').click()
        page.get_by_test_id('now-call').wait_for()
        page.get_by_test_id('call-toggles').wait_for(timeout=8000)
        page.wait_for_timeout(1500)
        _screen_open(page, 'now-more')
        if setup == 'm2-screen-on':
            page.get_by_test_id('call-screen-go').click()
            page.get_by_test_id('call-screen-line').wait_for(timeout=8000)
        page.wait_for_timeout(500)
        return
    if setup == 'm2-call-recording':
        page.get_by_test_id('tab-create').click()
        page.get_by_test_id('create').wait_for()
        page.keyboard.press('4')
        page.get_by_test_id('create-live').wait_for()
        # Long lists drop down (l20.py's open_menu): open the choice first when it is a drop-down.
        page.locator('[data-testid="create-live-way-menu"], [data-testid="create-live-way"]').first.wait_for()
        if page.get_by_test_id('create-live-way-menu').count():
            page.get_by_test_id('create-live-way-menu').first.click()
            page.get_by_test_id('create-live-way').get_by_role('radio').first.or_(page.get_by_role('radio').first).first.wait_for()
        page.get_by_test_id('create-live-way').get_by_role('radio').nth(2).click()
        page.get_by_test_id('create-live-people').click()
        page.get_by_test_id('create-people').wait_for()
        page.get_by_test_id('go-call-usr_go1').click()
        page.get_by_test_id('go-call-now').click()
        page.get_by_test_id('now-call').wait_for()
        page.get_by_test_id('call-toggles').wait_for(timeout=8000)
        page.get_by_test_id('call-recording').wait_for(timeout=10000)
        page.wait_for_timeout(500)
        return
    if setup == 'm2-yuhcheck-pub-host':
        page.get_by_test_id('keepups-pub-pub_1').click()
        page.get_by_test_id('pub-room').wait_for()
    elif setup == 'm2-yuhcheck-event-host':
        page.get_by_test_id('event-yev_1').click()
        page.get_by_test_id('event-zone').wait_for()
        page.get_by_test_id('event-open').click()
        page.get_by_test_id('event-tile-usr_go3').wait_for(timeout=8000)
    else:
        return
    page.get_by_test_id('yuhcheck').wait_for(timeout=15000)
    page.get_by_test_id('yuhcheck-no').click()
    page.get_by_test_id('yuhcheck-choices').wait_for()
    page.wait_for_timeout(400)


# Every choice whole on the screen, the last one the room's own End; nothing over the room's tools.
CHOICES = r"""
(last) => {
  const out = [];
  const box = document.querySelector('[data-testid="yuhcheck-choices"]');
  if (!box) return ['the check-in choices are missing'];
  // What can be seen of an element: its box inside every ancestor that clips it (a scrolling area keeps the rest
  // reachable by scrolling, and nothing past its edge can cover anything).
  const seen = (el) => {
    let r = el.getBoundingClientRect();
    let box = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const c = p.getBoundingClientRect();
      box = { left: Math.max(box.left, c.left), right: Math.min(box.right, c.right), top: Math.max(box.top, c.top), bottom: Math.min(box.bottom, c.bottom) };
    }
    return box;
  };
  const scrolls = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && p.scrollHeight > p.clientHeight) return true; } return false; };
  const buttons = [...box.querySelectorAll('[role="button"]')];
  for (const b of buttons) {
    const r = b.getBoundingClientRect();
    if (r.left < -1 || r.right > innerWidth + 1) out.push('a check-in choice is cut off at the side: ' + b.textContent);
    if ((r.top < -1 || r.bottom > innerHeight + 1) && !scrolls(b)) out.push('a check-in choice cannot be reached: ' + b.textContent);
  }
  const end = buttons[buttons.length - 1];
  if (!end || end.dataset.testid !== 'yuhcheck-' + last) out.push('the last check-in choice is not ' + last);
  const pill = seen(document.querySelector('[data-testid="yuhcheck"]'));
  for (const t of document.querySelectorAll('[data-testid="call-toggles"] [role="button"], [data-testid="pub-leave"], [data-testid="event-end"]')) {
    const r = t.getBoundingClientRect();
    if (r.width && r.left < pill.right && r.right > pill.left && r.top < pill.bottom && r.bottom > pill.top) out.push('the check-in covers a tool: ' + (t.getAttribute('aria-label') || t.textContent));
  }
  if (document.querySelector('[data-testid="yuhcheck"]').getAttribute('role') === 'alert') out.push('the check-in must be read politely, not as an alert');
  return out;
}
"""


# Loads the runtime and the model the way YuhHop does (from the app's own /ort and /models) and scores a plain picture.
SAFETY_CHECK = r"""
async () => {
  const ort = await import(location.origin + '/ort/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = location.origin + '/ort/';
  ort.env.wasm.numThreads = 1;
  const s = await ort.InferenceSession.create(location.origin + '/models/open-nsfw.onnx');
  const x = new Float32Array(224 * 224 * 3).map((_, i) => (i % 3 === 0 ? 30 : i % 3 === 1 ? -20 : 10));
  const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 224, 224, 3]) });
  return r[s.outputNames[0]].data[1];
}
"""
HOP_FROM = """() => {
  const out = [];
  const title = document.querySelector('[data-testid="now-start-title"]');
  const menu = document.querySelector('[data-testid="now-choices-from-menu"]');
  if (!title) out.push('the start card has no title');
  if (!menu) out.push('the country choice is missing');
  else if (!/Bra|البرازيل/.test(menu.textContent || '')) out.push('the chosen country does not show in its field');
  if (title && !/Bra|البرازيل/.test(title.textContent || '')) out.push('the start card does not say who you will meet');
  return out;
}"""


TEXT_CHECK = r"""(name) => {
  const out = [];
  const items = [...document.querySelectorAll('[data-testid^="text-item-"]')];
  if (items.length < 2) out.push('the words and the flag are not both on the picture');
  const layer = document.querySelector('[data-testid="text-layer"]');
  if (layer) {
    const box = layer.getBoundingClientRect();
    for (const i of items) {
      const r = i.getBoundingClientRect();
      if (r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom) out.push('an item sits off the picture');
    }
  }
  if (name === 'm2-text-drag' && !document.querySelector('[data-testid="text-layer-bin"]')) out.push('the bin does not show while dragging');
  if (name === 'm2-text-photo' && !items.some((i) => { const t = getComputedStyle(i).transform; return t && t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)'; })) out.push('the flag was not turned by the keys');
  return out;
}"""


POST_ROWS = """(name) => {
  const out = [];
  const rows = ['thumbnail', 'topic', 'who', 'comments', 'captions', 'saving'];
  for (const r of rows) if (!document.querySelector(`[data-testid="post-row-${r}"]`)) out.push(`the ${r} row is missing`);
  if (name === 'm2-post-rows' && document.querySelector('[data-testid="post-visibility"]')) out.push('Who sees it is open on the screen instead of in its row');
  if (name === 'm2-post-who' && !document.querySelector('[data-testid="post-who-sheet"] [data-testid="post-visibility"]')) out.push('the Who sees it sheet does not hold the choice');
  return out;
}"""


QUICK = """(name) => {
  const out = [];
  if (!document.querySelector('[data-testid="quick-camera-shutter"]')) out.push('the shutter is missing');
  if (!document.querySelector('[data-testid="quick-camera-close"]')) out.push('there is no way to close the camera');
  if (name === 'm2-quick-camera-rec' && !document.querySelector('[data-testid="create-camera-off"]') && !document.querySelector('[data-testid="quick-camera-recording"]')) out.push('recording is not said on the screen');
  return out;
}"""


def check(page, name):
    if name in DAY_SETUPS:
        return page.evaluate(DAY_CHECK, name)
    if name in SCREEN_SETUPS:
        return page.evaluate(SCREEN_CHECK, name)
    if name in CONTINUE_SETUPS:
        return page.evaluate(CONTINUE_CHECK, name)
    if name in MUSIC_SETUPS:
        return page.evaluate(MUSIC_CHECK, name)
    if name in SHARE_SETUPS:
        return page.evaluate(SHARE_CHECK, name)
    if name in ('m2-post-rows', 'm2-post-who'):
        return page.evaluate(POST_ROWS, name)
    if name == 'm2-hop-tip':
        return [] if page.evaluate("() => !!document.querySelector('[data-testid=\"now-phrases-sheet\"] [data-testid=\"now-tip\"]') && !document.querySelector('[data-testid=\"now-tip-new\"]')") else ['the tip is not first in Phrases, or the spark stayed after it was read']
    if name in ('m2-quick-camera', 'm2-quick-camera-rec'):
        return page.evaluate(QUICK, name)
    if name == 'm2-turn-signs':
        return [] if page.evaluate("() => !!document.querySelector('[data-testid=\"turn-state-xch_3-share\"] [data-testid=\"sign-read\"]') && !!document.querySelector('[data-testid=\"turn-doing-xch_3-photo\"] [data-testid=\"doing-ring\"]')") else ['the newest turn has no sign, or the spark round their picture is missing']
    if name == 'm2-live-fam':
        words = page.evaluate("() => document.querySelector('[data-testid=\"create-live-minutes\"]')?.textContent ?? ''")
        return [] if words and ('family' in words or 'عائلتك' in words) else [f'the shared minutes are not said: {words!r}']
    if name == 'm2-hop-from':
        return page.evaluate(HOP_FROM)
    if name == 'm2-group-names':
        return page.evaluate(GROUP_NAMES)
    if name in ('m2-text-photo', 'm2-text-drag'):
        return page.evaluate(TEXT_CHECK, name)
    if name == 'm2-call-recording':
        # Everyone sees it records; the Stop tile sits with the call's own tools.
        # On phones Stop recording sits in More with Small player, so the tools add no row.
        return [] if page.evaluate("() => !!document.querySelector('[data-testid=\"call-recording\"]') && !!(document.querySelector('[data-testid=\"call-record\"]') || document.querySelector('[data-testid=\"now-more\"]'))") else ['the call does not say it records, or Stop recording is missing']
    if name == 'm2-drop-player':
        return [] if page.evaluate("() => (document.querySelector('[data-testid=\"drop-tile-1\"]')?.getAttribute('aria-label') ?? '').startsWith('Blurred') || document.documentElement.dir === 'rtl'") else ['a person who has not said yes is not shown as blurred']
    if name == 'm2-hop-safety-check':
        try:
            score = page.evaluate(SAFETY_CHECK)
        except Exception as e:
            return [f'the on-phone nudity check did not load: {str(e)[:160]}']
        return [] if isinstance(score, (int, float)) and 0 <= score <= 1 else [f'the on-phone nudity check gave no score: {score!r}']
    if name == 'm2-yuhcheck-pub-host':
        return page.evaluate(CHOICES, 'end-live')
    if name == 'm2-yuhcheck-event-host':
        return page.evaluate(CHOICES, 'end-everyone')
    return []


# Share Out, posting straight: each state shows what it must, the post button waits for who can see it on TikTok
# (TikTok's rule: no default), and every post row is whole on the screen.
SHARE_CHECK = r"""
(name) => {
  const q = (id) => document.querySelector(`[data-testid="${id}"]`);
  const problems = [];
  if (name === 'm2-share-connect' && !q('share-connect-vid_M2')) problems.push('Connect TikTok is missing');
  if (name === 'm2-share-screen') {
    if (!q('share-screen-hint-vid_M2')) problems.push('WhatsApp Status does not say it uses the share screen');
    if (!/WhatsApp Status/.test(q('share-go-vid_M2')?.textContent ?? '')) problems.push('WhatsApp Status is not the place chosen');
    if (!q('share-go-vid_M2')) problems.push('the share screen button is missing');
  }
  if (name === 'm2-share-tiktok') {
    const post = q('share-post-vid_M2');
    if (!post) problems.push('Post to TikTok is missing');
    else if (post.getAttribute('aria-disabled') === 'true') problems.push('Post to TikTok is switched off without a word');
    if (!q('share-tiktok-who-vid_M2')) problems.push('who can see it on TikTok is missing');
    if (q('share-tiktok-stitch-vid_M2')) problems.push('Stitch is offered though the account has it off');
    for (const id of ['share-post-open-shp_1', 'share-post-again-shp_3']) if (!q(id)) problems.push(`${id} is missing`);
    const vw = document.documentElement.clientWidth;
    for (const el of document.querySelectorAll('[data-testid^="share-post-row-"]')) {
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.right > vw + 1) problems.push(`${el.getAttribute('data-testid')} runs off the screen`);
    }
  }
  return problems;
}
"""


# Continue with YuhShi: the app and its site are named, the sign-in ID is said (never a box), what it never gets is
# said, and each company card is whole on the screen.
CONTINUE_CHECK = r"""
(name) => {
  const q = (id) => document.querySelector(`[data-testid="${id}"]`);
  // Addresses carry break points (zero-width spaces) and direction marks; the words are read without them.
  const said = (id) => (q(id)?.textContent ?? '').replace(/[\u200B\u2066-\u2069]/g, '');
  const out = [];
  const vw = document.documentElement.clientWidth;
  if (name === 'm2-continue-allow' || name === 'm2-continue-testing' || name === 'm2-continue-device') {
    if (!/Kumasi Kitchens/.test(said('continue-intro'))) out.push('the app is not named');
    if (!said('continue-site').includes('kumasikitchens.com')) out.push('the site is not named');
    if (!q('continue-id') || !q('continue-never')) out.push('the sign-in ID or what it never gets is missing');
    if (!q('continue-go') || !q('continue-no')) out.push('Continue or Cancel is missing');
    if (name === 'm2-continue-testing' && !q('continue-testing')) out.push('it does not say the app is still being made');
  }
  if (name === 'm2-continue-companies') {
    for (const id of ['continue-company-cvc_kumasikitchens', 'continue-company-cvc_fufuclub', 'continue-disconnect-cvc_kumasikitchens', 'continue-relay-cvc_kumasikitchens']) if (!q(id)) out.push(`${id} is missing`);
    if (q('continue-relay-cvc_fufuclub')) out.push('a forwarding switch shows for a company given the real email');
  }
  if (name === 'm2-developers' && !q('dev-state-cvc_fufuclub')) out.push('the declined app has no state');
  for (const el of document.querySelectorAll('[data-testid^="continue-company-"], [data-testid^="dev-app-"]')) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.left < -1 || r.right > vw + 1)) out.push(`${el.getAttribute('data-testid')} runs off the screen`);
  }
  return out;
}
"""


# Music from partners: each partner under its own name after YuhShi's own tracks, an explicit track said in words, every
# row whole; once added, the panel names the track and its partner; a search that finds nothing says so.
MUSIC_CHECK = r"""
(name) => {
  const q = (id) => document.querySelector(`[data-testid="${id}"]`);
  const problems = [];
  if (name === 'm2-music') {
    const tabs = [...document.querySelectorAll('[data-testid="video-library-sources"] [role="tab"], [data-testid="video-library-sources"] [role="button"], [data-testid="video-library-sources"] [aria-selected]')].map((e) => e.textContent?.trim());
    if (!q('video-library-credit-epidemic')) problems.push('Epidemic Sound’s tracks are not shown under its own name');
    if (!/YuhShi/.test(tabs[0] ?? '') || !tabs.some((t) => t === 'Epidemic Sound') || !tabs.some((t) => t === 'Pixabay')) problems.push(`the sources are not YuhShi first, then each partner: ${tabs.join(', ')}`);
    if (!/Explicit|صريح/.test(q('video-library-epidemic:t2')?.textContent ?? '')) problems.push('the explicit track does not say so');
    if (!q('video-library-more-epidemic')) problems.push('More tracks is missing');
  }
  if (name === 'm2-music-added') {
    if (!/Harmattan morning/.test(q('video-added-name')?.textContent ?? '')) problems.push('the added track is not named');
    if (!/Epidemic Sound/.test(q('video-added-by')?.textContent ?? '')) problems.push('the partner is not credited under the track');
    if (!/Kofi Mensah/.test(q('video-added-by')?.textContent ?? '')) problems.push('who made the track is not said');
  }
  if (name === 'm2-music-none' && !q('video-library-nomatch')) problems.push('a search that finds nothing does not say so');
  return problems;
}
"""


DAY_CHECK = r"""
(name) => {
  const problems = [];
  const q = (id) => document.querySelector(`[data-testid="${id}"]`);
  if (name === 'm2-day-paused') {
    if (q('editor-day')) problems.push('the Day button shows while staff paused the Day in YuhStudio');
    if (!q('editor-add-sticker')) problems.push('the text tools did not open');
    return problems;
  }
  if (name === 'm2-day-studio') {
    if (!q('editor-day-sheet')) problems.push('the Day sheet did not open');
    if (!q('editor-day-frame')) problems.push('the Day frame is not offered');
    const tiles = document.querySelectorAll('[data-testid="editor-day-stickers"] [role="button"]');
    if (tiles.length !== 10) problems.push(`the Day has ${tiles.length} stickers, not 10`);
    for (const t of tiles) {
      if (!t.getAttribute('aria-label')) problems.push('a Day sticker has no words for screen readers');
      const r = t.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) problems.push('a Day sticker is smaller than a 44-point touch area');
    }
    if (document.querySelector('[data-testid="editor-day-stickers"] [data-testid*="stamp"]')) problems.push('the passport stamp is offered as a sticker');
    return problems;
  }
  if (name === 'm2-day-video') {
    if (q('editor-day-sheet')) problems.push('the Day sheet stayed open after a sticker was chosen');
    const chosen = q('text-tools-chosen');
    if (!chosen) problems.push('the hello sticker was not added and chosen');
    const layer = document.querySelectorAll('[data-testid^="text-item-"] img');
    if (!layer.length) problems.push('the hello sticker does not show on the video');
  }
  return problems;
}
"""


SCREEN_CHECK = r"""
(name) => {
  const problems = [];
  const q = (id) => document.querySelector(`[data-testid="${id}"]`);
  if (name === 'm2-screen-ask') {
    const sheet = q('call-screen-sheet');
    if (!sheet) return ['the why-first sheet did not open'];
    if (!/notifications|الإشعارات/i.test(sheet.innerText)) problems.push('the sheet does not say notifications can be seen');
    if (!q('call-screen-go')) problems.push('there is no way on to the browser\'s picker');
    return problems;
  }
  const line = q('call-screen-line');
  if (!line) return ['no line says your screen is being shown'];
  if (!q('call-screen-stop')) problems.push('there is no Stop beside the line');
  const self = document.querySelector(name === 'm2-screen-group' ? '[data-testid^="group-tile-"] video' : '[data-testid="now-self"] video');
  if (self && self.style.objectFit !== 'contain') problems.push('your shown screen is cropped in your own picture');
  const r = line.getBoundingClientRect();
  if (r.left < 0 || r.right > innerWidth + 1) problems.push('the screen line runs off the screen');
  const words = q('call-screen-words'), stop = q('call-screen-stop');
  if (words && stop) {
    const a = words.getBoundingClientRect(), b = stop.getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) problems.push('Stop overlaps the screen line');
    for (const el of [words, stop]) if (el.scrollWidth > el.clientWidth + 2) problems.push(`${el === stop ? 'Stop' : 'the screen line'} is cut`);
    // Stop's word is one short line: broken over lines it can no longer be read at a glance.
    if (b.height > 2.6 * a.height / Math.max(1, Math.round(a.height / b.height)) && b.width < 90) problems.push('Stop is squeezed');
    if (b.right > innerWidth + 1 || b.left < -1) problems.push('Stop runs off the screen');
  }
  return problems;
}
"""
