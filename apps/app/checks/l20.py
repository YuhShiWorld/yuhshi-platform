"""
L20 screen checks for the web app (CLAUDE.md rule 11): every screen and state at 360, 390, 768 and
1280 px, light and dark, right to left, 200% text, reduced motion and keyboard only, with no console
errors, no sideways scrolling and no cut-off text. Serves `dist/` (an `expo export` preview build) and
answers the API from a fake, so every state can be reached.

    EXPO_PUBLIC_PREVIEW=1 npx expo export --platform web --output-dir dist
    python3 checks/l20.py [out-dir]
"""
import http.server
import importlib
import contextlib
import json
import os
import math
import re
import socketserver
import sys
from urllib.parse import parse_qs, urlparse
import threading
import time
from functools import partial

from playwright.sync_api import Locator, sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
# A tap comes after the screen is drawn, as a person's does. A button is given its newest action just after it is drawn, and on
# a busy machine a tap in the same instant as typing or an answer met the button from before it and was lost (Firefox,
# 2026-12-25, YuhCheck's Check it).
_click = Locator.click
DRAWN = '() => new Promise((done) => { const end = () => setTimeout(done, 0); setTimeout(end, 150); requestAnimationFrame(() => requestAnimationFrame(end)); })'


def click_once_drawn(self, **how):
    try:
        # Brought into view first: a tap in the same instant as that scroll is taken for the scroll and lost (WebKit on CI,
        # 2026-12-25, the photo editor's Add a flag). A person's finger comes down on a page that stands still.
        self.scroll_into_view_if_needed(timeout=how.get('timeout', 30000))
        self.page.evaluate(DRAWN)
    except Exception:
        pass  # The page is on its way somewhere else; the tap itself says so if that is wrong.
    return _click(self, **how)


Locator.click = click_once_drawn
LANES = [importlib.import_module(f'lanes.m{n}') for n in range(1, 6)] + [importlib.import_module('lanes.m'), importlib.import_module('lanes.incoming'), importlib.import_module('lanes.notice')]  # the build sessions' own checks, then M's


def stays_for_fonts(page):
    """A check that goes on to another address, or loads the page again, waits first until the page's letters are in
    (at most 5 seconds), and the parts of YuhShi it fetches ahead. Leaving earlier cancels them, and Firefox reports that
    as an error of the page (CI, 2026-12-25 and 26)."""
    coming = set()
    page.on('request', lambda r: coming.add(r) if r.resource_type in ('script', 'font') else None)  # a part that came later may ask for letters of its own
    for done in ('requestfinished', 'requestfailed'):
        page.on(done, lambda r: coming.discard(r))
    def first(go):
        def gone(*args, **kw):
            try:
                page.evaluate("Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 5000))]).then(() => 0)")
                until = time.time() + 5
                while coming and time.time() < until:
                    page.wait_for_timeout(50)
            except Exception:  # the page is already on its way somewhere else
                pass
            coming.clear()
            return go(*args, **kw)
        return gone
    page.goto, page.reload = first(page.goto), first(page.reload)
    return page
DIST = os.path.join(HERE, '..', 'dist')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20'
os.makedirs(OUT, exist_ok=True)
USER = 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W'


class SpaHandler(http.server.SimpleHTTPRequestHandler):
    """Static files, and index.html for every app address (as the edge does)."""

    def log_message(self, *a):
        pass

    def send_head(self):
        path = self.translate_path(self.path)
        if not os.path.exists(path) or os.path.isdir(path):
            self.path = '/index.html'
        return super().send_head()



def _png(w, h, rgb):
    """A plain picture for the link card's fake page (no network in the checks)."""
    import struct, zlib
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')


LINK_PICTURE = _png(240, 126, (214, 120, 52))

def video_answer(route, name, kind):
    """A video the way YuhShi's server sends it: in parts when asked (Range), so the checks can really seek in it."""
    data = open(os.path.join(HERE, 'fixtures', name), 'rb').read()
    asked = re.match(r'bytes=(\d+)-(\d*)', route.request.headers.get('range', ''))
    if not asked:
        return route.fulfill(status=200, content_type=kind, headers={'Accept-Ranges': 'bytes'}, body=data)
    first = int(asked.group(1))
    last = min(int(asked.group(2)) if asked.group(2) else len(data) - 1, len(data) - 1)
    return route.fulfill(status=206, content_type=kind, headers={'Accept-Ranges': 'bytes', 'Content-Range': f'bytes {first}-{last}/{len(data)}'}, body=data[first:last + 1])

def serve():
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), partial(SpaHandler, directory=DIST))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd



# Rule "keyboard" (owner, 2026-12-10): the field being typed in is focused and fully in view above the keyboard.
KEYBOARD_CHECK = '''(id) => {
  const el = document.querySelector('[data-testid="' + id + '"]');
  if (!el) return ['keyboard: field missing'];
  const r = el.getBoundingClientRect();
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0, bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const out = [];
  if (document.activeElement !== el) out.push('keyboard: field lost focus');
  if (r.top < top || r.bottom > bottom) {
    // The numbers, so a failure in CI says where the field, the page and its scrolling area were.
    let a = el.parentElement;
    while (a && !/(auto|scroll)/.test(getComputedStyle(a).overflowY)) a = a.parentElement;
    const s = a ? a.getBoundingClientRect() : null;
    const n = (x) => Math.round(x);
    out.push('keyboard: field hidden under the keyboard (field ' + n(r.top) + '-' + n(r.bottom) + ', page ' + n(top) + '-' + n(bottom) +
      ', window ' + innerWidth + 'x' + innerHeight + (s ? ', area ' + n(s.top) + '-' + n(s.bottom) + ' scrolled ' + n(a.scrollTop) + ' of ' + n(a.scrollHeight - a.clientHeight) : ', no area') + ')');
  }
  return out;
}'''


# The field being typed in is never cut off by anything round it (owner's screenshot, 2026-12-17: the picker's search
# box cut in half above the keyboard): every box that clips it holds it whole, and so does the room above the keyboard.
CLIP_CHECK = '''(id) => {
  const el = document.querySelector('[data-testid="' + id + '"]');
  if (!el) return ['clipped: field missing'];
  const r = el.getBoundingClientRect();
  const out = [];
  for (let a = el.parentElement; a; a = a.parentElement) {
    const cs = getComputedStyle(a);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const b = a.getBoundingClientRect();
    if (r.top < b.top - 1 || r.bottom > b.bottom + 1) {
      out.push('clipped: field ' + Math.round(r.top) + '-' + Math.round(r.bottom) + ' cut by ' + (a.dataset.testid || a.dataset.part || a.tagName) + ' ' + Math.round(b.top) + '-' + Math.round(b.bottom));
      break;
    }
  }
  return out;
}'''


def small_player(page, room='now'):
    """The call's small player: a tile, or inside More on phones (rule 63)."""
    if not page.get_by_test_id(f'{room}-small').count():
        page.get_by_test_id(f'{room}-more').click()
    page.get_by_test_id(f'{room}-small').click()


def open_menu(page, tid=None):
    """Long lists drop down (owner, 2026-12-10): open the drop-down before choosing from it."""
    if tid:
        # Wait for the choice to be drawn before looking for its drop-down: on a slow machine it was asked too early,
        # stayed closed, and the options never came (main, 2026-12-23).
        m = page.get_by_test_id(tid + '-menu')
        page.locator(f'[data-testid="{tid}-menu"], [data-testid="{tid}"]').first.wait_for()
        if m.count():
            m.first.click()
            page.get_by_test_id(tid).get_by_role('radio').first.or_(page.get_by_role('radio').first).first.wait_for()
        return
    if page.get_by_role('radio').count() == 0:
        m = page.locator('[data-testid$="-menu"]')
        if m.count():
            m.first.click()

FREE_POINT = """([x0, x1]) => {
  // A point on the open video (not under a control), so a tap or a hold reaches the gesture surface.
  const s = document.querySelector('[data-testid="video-surface"]');
  if (!s) return null;
  const r = s.getBoundingClientRect();
  for (let fy = 0.3; fy <= 0.8; fy += 0.05)
    for (let fx = x0; fx <= x1; fx += 0.05) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      const el = document.elementFromPoint(x, y);
      if (el && s.contains(el)) return [x, y];
    }
  return null;
}"""

class FakeApi:
    def __init__(self, signed_in=True, security_fails=False, age='needed', picture='avatar', signup=False, security='some'):
        self.signup = signup
        self.security = security
        self.picture = picture
        self.signed_in = signed_in
        self.security_fails = security_fails
        self.age = age

    def handle(self, route):
        req = route.request
        path = req.url.split('://', 1)[1].split('/', 1)[1]
        path = '/' + path.split('?')[0]
        body = lambda status, data: route.fulfill(status=status, content_type='application/json', body=json.dumps(data))
        if getattr(self, 'setup', None) == 'home-day' and path.startswith('/v1/day'):
            # The Day as M4's own check answers it, but today, so YuhHome keeps its real rows round the card.
            status, said = LANES[3].day_answer('m4-day-card-home', path)
            today = time.strftime('%Y-%m-%d', time.gmtime())
            return body(status, json.loads(json.dumps(said).replace('2027-10-09', today).replace('"year": 2027', f'"year": {today[:4]}')))
        # NOTICE's own states answer first: they stand on screens of M1.
        # So do M5's pictures of the one button, which stand on screens of M3 and M4.
        first = [LANES[4]] if (getattr(self, 'setup', None) or '').startswith('m5-bring-on-') else []
        for lane in [*first, LANES[-1], *LANES[:-1]]:
            said = lane.answer(self, req.method, path, req)
            if said is not None:
                return body(*said)
        if path == '/v1/auth/outside':
            return body(200, {'ok': True, 'providers': [{'id': 'google'}, {'id': 'microsoft'}, {'id': 'apple'}]})
        if path == '/v1/auth/email/start':
            return body(202, {'ok': True, 'codeId': 'cod_1', 'channel': 'email'})
        if path == '/v1/auth/code/start':
            to = json.loads(req.post_data or '{}').get('to', '')
            return body(202, {'ok': True, 'codeId': 'cod_1', 'last2': to[-2:] if '@' not in to else None})
        if path == '/v1/auth/code/finish':
            return body(400, {'ok': False, 'code': 'invalid', 'field': 'code', 'message': "That code isn't right. Check it and try again. 4 tries left."})
        if path == '/v1/auth/password':
            return body(401, {'ok': False, 'code': 'unauthenticated', 'message': "That didn't match. Check them and try again, or use \"Can't sign in?\"."})
        if path == '/v1/auth/approve/start':
            return body(201, {'ok': True, 'id': 'apr_1', 'poll': 'poll_secret', 'code': '482913', 'qrUrl': 'https://yuhshi.com/settings/security#approve=apr_1&code=482913'})
        if path == '/v1/auth/approve/poll':
            return body(200, {'ok': True, 'status': 'waiting'})
        if path == '/v1/recover/start':
            return body(202, {'ok': True, 'id': 'rcv_1', 'secret': 'rcv_secret', 'method': 'passport-friends', 'status': 'waiting-approvals', 'approvalsNeeded': 2})
        if path == '/v1/recover/status':
            return body(200, {'ok': True, 'status': 'waiting-approvals', 'readyAt': None, 'approvals': 1})
        if path == '/v1/auth/two-step':
            return body(401, {'ok': False, 'code': 'unauthenticated', 'field': 'code', 'message': "That code didn't work."})
        if path == '/v1/auth/two-step/key/options':
            return body(503, {'ok': False, 'code': 'unavailable', 'message': 'x'})
        if path == '/v1/auth/passkey/options':
            return body(503, {'ok': False, 'code': 'unavailable', 'message': 'x'})
        if path == '/v1/rights/songs' and req.method == 'POST':
            return body(201, {'ok': True, 'id': 'sng_3'})
        if path == '/v1/rights/songs':
            return body(200, {'ok': True, 'songs': [] if self.setup == 'rights-empty' else [
                {'id': 'sng_1', 'kind': 'registered', 'status': 'active', 'title': 'Sunlight over Bamenda', 'artist': 'Ama K', 'holder': 'Ama K', 'seconds': 214, 'createdAt': '2026-12-17T08:00:00.000Z', 'note': None},
                {'id': 'sng_2', 'kind': 'registered', 'status': 'waiting', 'title': 'Harmattan', 'artist': 'The Kumasi Strings', 'holder': 'Gold Coast Records Ltd', 'seconds': 187, 'createdAt': '2026-12-18T08:00:00.000Z', 'note': None},
                {'id': 'sng_4', 'kind': 'registered', 'status': 'refused', 'title': 'Morning in Limbe', 'artist': 'Ama K', 'holder': 'Ama K', 'seconds': 96, 'createdAt': '2026-12-16T08:00:00.000Z', 'note': 'The file was a different song from the title.'},
            ]})
        if path == '/v1/legal/notices':
            return body(201, {'ok': True, 'caseId': 'cas_01JDX4Q2M8N5P6R7S8T9V0W1Y2', 'dueBy': '2026-12-04T10:00:00.000Z'})
        if path in ('/v1/videos/hide', '/v1/videos/unhide') and self.signed_in:
            return body(200, {'ok': True})
        if not self.signed_in:
            return body(401, {'ok': False, 'code': 'unauthenticated', 'message': 'Please sign in to continue.'})
        if path == '/v1/me':
            return body(200, {'ok': True, 'userId': USER, 'username': None if self.signup else 'ama.mensah', 'displayName': None if self.signup else 'Ama Mensah', 'namesSet': not self.signup, 'ageChecked': self.age == 'done', 'country': None if self.picture == 'no-country' else 'NG', 'signupComplete': not self.signup,
                'displayNameScript': None if self.signup else 'أما منصة', 'pronunciation': not self.signup,
                # Editing and change rules (owner, 2026-12-09): the next allowed changes and a username undo still open.
                'changes': {'displayNameNext': '2026-12-14', 'usernameNext': '2027-01-06', 'usernameFree': False, 'usernameUndo': {'from': 'ama.serwaa', 'until': '2026-12-10T12:00:00.000Z'}, 'countryNext': '2027-03-01'}})
        if path == '/v1/me/security':
            full = self.security == 'full'
            return body(200, {'ok': True, 'email': {'masked': 'a***@e***.com'}, 'phone': {'last2': '78'} if full else None, 'password': {'set': full, 'setAt': '2026-11-30T10:00:00.000Z' if full else None},
                              'passkeys': 1 if full else 0, 'twoStep': {'app': full, 'keys': 1 if full else 0}, 'recoveryCodes': {'set': True, 'backupLeft': 7 if full else 10}, 'passportFriends': 3 if full else 0, 'restrictedUntil': '2026-12-04T10:00:00.000Z' if full else None,
                              'signupComplete': not self.signup, 'moneyReady': full, 'missing': [] if full else ['phone'], 'reminder': {'card': self.security == 'reminder', 'notify': self.security == 'reminder'},
                              'fixes': [] if full else ['add-phone', 'add-two-step', 'choose-passport-friends'],
                              'recentSignIns': [{'id': 'ses_1', 'deviceName': 'Chrome on Android', 'method': 'email-code', 'at': '2026-12-01T10:00:00.000Z', 'active': True, 'current': True},
                                                {'id': 'ses_2', 'deviceName': 'Safari on iOS with a very long device name that wraps', 'method': 'qr', 'at': '2026-11-20T10:00:00.000Z', 'active': False, 'current': False}]})
        if path == '/v1/me/two-step' and req.method == 'GET':
            full = self.security == 'full'
            return body(200, {'ok': True, 'app': {'on': full, 'since': '2026-12-02T10:00:00.000Z' if full else None},
                              'keys': [{'id': 'key_1', 'name': 'Security key on the office keyring with a long name', 'createdAt': '2026-12-02T10:00:00.000Z', 'lastUsedAt': None}] if full else [],
                              'backupCodesLeft': 7 if full else 10})
        if path == '/v1/me/two-step/app/start':
            if getattr(self, 'setup', None) == 'two-step-setup':
                return body(200, {'ok': True, 'secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', 'uri': 'otpauth://totp/YuhShi:%40ama.mensah?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=YuhShi&algorithm=SHA1&digits=6&period=30'})
            return body(403, {'ok': False, 'code': 'confirmNeeded', 'message': "Confirm it's you first."})
        if path == '/v1/me/approvals' and req.method == 'GET':
            return body(200, {'ok': True, 'approvals': [{'id': 'apr_2', 'deviceName': 'Firefox on Windows', 'askedAt': '2026-12-03T09:00:00.000Z'}] if self.security == 'full' else []})
        if path.startswith('/v1/me/approvals/'):
            return body(403, {'ok': False, 'code': 'confirmNeeded', 'message': "Confirm it's you first."})
        if path == '/v1/me/recovery' and req.method == 'GET':
            return body(200, {'ok': True, 'requests': [{'id': 'rcv_2', 'method': 'passport-friends', 'status': 'waiting', 'askedAt': '2026-12-02T09:00:00.000Z', 'readyAt': None}] if self.security == 'full' else []})
        if path == '/v1/me/recovery-asks':
            return body(200, {'ok': True, 'asks': [{'id': 'rcv_3', 'person': {'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze'}, 'approvedByYou': False}] if self.security == 'full' else []})
        if path == '/v1/me/recovery-friends':
            return body(200, {'ok': True, 'friends': []})
        if path == '/v1/me/recovery-codes':
            return body(200, {'ok': True, 'recoveryCode': 'KQ7MP-4XN2R-H8WTB-3CVJD', 'backupCodes': ['7KQM-4XNR', 'H8WT-B3CV', 'JD2P-9LQX', 'M4RT-6YHB', 'C8NV-2KWP', 'X5QJ-7DLM', 'P3HB-9RTK', 'W6CX-4NVQ', 'L2YM-8JDP', 'T9KR-5BWH']})
        if path in ('/v1/me/password', '/v1/me/contacts/later', '/v1/me/security/reminder', '/v1/me/signup/finish'):
            return body(200, {'ok': True})
        if path == '/v1/me/contacts/start':
            return body(202, {'ok': True, 'codeId': 'cod_2'})
        if path == '/v1/me/signup/birth-date':
            d = json.loads(req.post_data or '{}').get('date', '')
            if d.startswith('201'):
                return body(403, {'ok': False, 'code': 'forbidden', 'adult': False, 'message': 'YuhShi is for adults (18 and over). Nothing you entered has been kept.'})
            return body(200, {'ok': True, 'adult': True})
        if path == '/v1/usernames':
            return body(200, {'ok': True, 'username': json.loads(req.post_data or '{}').get('username'), 'changed': True})
        if path == '/v1/exchanges' and self.picture == 'home-new':
            return body(200, {'ok': True, 'exchanges': []})
        if path == '/v1/me/comfort':
            return body(200, {'ok': True, 'comfort': {'cover': False, 'modest': False, 'sameGender': False, 'skip': []}, 'gender': None, 'genderOpen': False})
        if path == '/v1/me/keep-up' and (self.picture == 'home-new' or getattr(self, 'setup', None) == 'home-newperson'):
            return body(200, {'ok': True, 'withYou': 0, 'keepingUpWith': []})
        if path == '/v1/exchanges':
            p = lambda name, user, country: {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V' + name, 'displayName': user[0], 'username': user[1], 'country': country}
            base = {'length': 'classic', 'matching': 'explore-unknown', 'prompt': None, 'dueAt': '2026-12-05T10:00:00.000Z', 'turns': [], 'next': None, 'keepInTouch': {'mine': False, 'mutual': False}}
            return body(200, {'ok': True, 'exchanges': [
                {**base, 'id': 'xch_1', 'status': 'asked', 'role': 'invited', 'matching': 'passport-friends', 'partner': p('A1', ('Ana Souza', 'ana.souza'), 'BR')},
                {**base, 'id': 'xch_2', 'status': 'active', 'role': 'partner', 'prompt': 'insight', 'next': 'try', 'partner': p('A2', ('Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze'), 'PH'),
                 'turns': [{'by': 'them', 'step': 'share', 'words': 'In Manila we say "Mabuhay" to welcome people. It means long live, and you hear it at airports, weddings and family parties.', 'card': None, 'at': '2026-12-02T08:00:00.000Z', 'photo': {'id': 'pho_2', 'status': 'checking'}, 'voice': {'id': 'med_2'}, 'video': {'id': 'med_3', 'status': 'checking', 'seconds': 41, 'aspect': 0.563, 'signed': True}}]},
                {**base, 'id': 'xch_3', 'status': 'active', 'role': 'asker', 'length': 'quick', 'partner': p('A3', ('Priya', 'priya.k'), 'IN'),
                 'turns': [{'by': 'me', 'step': 'share', 'words': 'Ẹ káàárọ̀ means good morning in Yorùbá.', 'card': None, 'at': '2026-12-02T08:00:00.000Z', 'video': {'id': 'med_4', 'status': 'shown', 'seconds': 4, 'aspect': 0.563, 'signed': False}, 'opened': False, 'editSeconds': 600, 'editsLeft': 5, 'removable': True}]},
                {**base, 'id': 'xch_4', 'status': 'completed', 'role': 'asker', 'length': 'deep', 'partner': p('A4', ('Thandi', 'thandi.m'), 'ZA'), 'keepInTouch': {'mine': True, 'mutual': False},
                 'turns': [{'by': 'me', 'step': 'share', 'words': 'Jollof rice', 'card': None, 'at': '2026-12-01T08:00:00.000Z', 'photo': {'id': 'pho_4', 'status': 'shown'}, 'opened': True, 'editSeconds': 0, 'editsLeft': 5, 'removable': False}, {'by': 'them', 'step': 'try', 'words': None, 'card': 'amazing', 'at': '2026-12-01T09:00:00.000Z'}]},
                {**base, 'id': 'xch_5', 'status': 'matching', 'role': 'asker', 'partner': None},
                {**base, 'id': 'xch_6', 'status': 'expired', 'role': 'asker', 'partner': p('A6', ('Sam', 'sam.us'), 'US'),
                 'turns': [{'by': 'them', 'step': 'share', 'words': None, 'card': None, 'at': '2026-12-01T08:00:00.000Z', 'removed': True}]},
            ]})
        if re.match(r'^/v1/people/[^/]+/lists/[^/]+$', path):
            # One list as its owner sees it: the videos, the ones no longer available, its order and its link.
            return body(200, {'ok': True, 'unavailable': ['vid_gone1', 'vid_gone2'],
                              'list': {'id': path.rsplit('/', 1)[1], 'kind': 'own', 'name': 'Sunday cooking from every corner', 'visibility': 'public', 'sort': 'newest', 'mine': True, 'link': 'https://yuhshi.com/@ama.mensah/lists/k7m2p9qa'},
                              'items': [
                                  {'id': 'vid_L1', 'format': 'glints', 'title': 'Sunday jollof at my grandmother’s house in Ibadan', 'seconds': 48, 'creator': {'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze'}},
                                  {'id': 'vid_L2', 'format': 'yarns', 'title': None, 'seconds': 140, 'creator': {'displayName': 'Kofi Boateng', 'username': 'kofi.b'}},
                              ]})
        if path == '/v1/me/lists' or re.match(r'^/v1/people/[^/]+/lists$', path):
            return body(200, {'ok': True, 'holding': ['favourites'], 'lists': [
                {'id': 'later', 'kind': 'later', 'name': None, 'visibility': 'private', 'count': 3, 'cover': None},
                {'id': 'favourites', 'kind': 'favourites', 'name': None, 'visibility': 'public', 'count': 12, 'cover': None},
                {'id': 'svl_01', 'kind': 'own', 'name': 'Sunday cooking from every corner', 'visibility': 'public', 'count': 140, 'cover': None},
                {'id': 'svl_02', 'kind': 'own', 'name': 'Harmattan mornings', 'visibility': 'private', 'count': 1, 'cover': None},
            ]})
        if path == '/v1/me/yarns/archive':
            if self.setup == 'yarn-archive-empty':
                return body(200, {'ok': True, 'on': False, 'items': []})
            return body(200, {'ok': True, 'on': True, 'items': [
                {'id': 'vid_Y9', 'format': 'yarns', 'title': 'Harmattan morning in Kano, the dust and the light', 'seconds': 58, 'postedAt': '2026-12-07T08:00:00.000Z'},
                {'id': 'vid_Y8', 'format': 'yarns', 'title': None, 'seconds': 140, 'postedAt': '2026-12-05T18:00:00.000Z'},
            ]})
        if path in ('/v1/videos/sets', '/v1/pub/live', '/v1/events') and getattr(self, 'setup', None) == 'home-errors':
            # YuhHome (HOME): a family that fails says so in place, with Try again.
            return body(503, {'ok': False, 'code': 'unavailable', 'message': 'Try again soon.'})
        if path == '/v1/yarns/pause':
            return body(200, {'ok': True, 'paused': True})
        if path == '/v1/yarns':
            # The YuhYarn player: one person's YuhYarns, oldest first, with what only YuhYarns carry.
            ana = {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1', 'displayName': 'Ana Souza', 'username': 'ana.souza', 'country': 'BR'}
            long_ = {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA2', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'country': 'PH'}
            yv = lambda i, who, posted, **more: {'id': 'vid_' + i, 'format': 'yarns', 'seconds': 12, 'aspect': 0.563, 'title': None, 'description': None, 'language': 'en', 'country': who['country'], 'creator': who, 'copies': {'main': {'bytes': 4200000, 'height': 720}, 'small': {'bytes': 980000, 'height': 360}}, 'comments': 'everyone', 'engagement': None, 'mine': {'reaction': None, 'keepingUp': True, 'listed': False}, 'loudness': None, 'captions': None, 'saveable': True, 'still': {'bytes': 20000}, 'postedAt': posted, 'link': 'https://yuhshi.com/yarn/' + i, 'seen': False, 'translations': {}, 'place': None, 'replyable': False, **more}
            if self.setup in ('strip-text', 'strip-text-long'):
                words = ('Harmattan morning in Kano: the whole street smells of fresh kosai, and the dust turns the sun silver. Who else is up this early?'
                         if self.setup == 'strip-text' else ('Long words like internationalisation and @amara.ngozi.ada.okafor.eze still fit. ' * 7)[:500].strip())
                ys = [yv('Y1', ana, '2026-12-02T08:00:00.000Z', seconds=8, still=None, copies={'main': {'bytes': 0, 'height': 0}, 'small': None}, card={'words': words, 'card': 'fusion' if self.setup == 'strip-text' else 'horizon'}, place='Kano')]
            elif self.setup == 'yarn-wide':
                ys = [yv('Y1', ana, '2026-12-02T08:00:00.000Z', aspect=1.778, place='Recife')]
            else:
                ys = [yv('Y1', ana, '2026-12-02T07:00:00.000Z', place='Recife', replyable=True), yv('Y2', ana, '2026-12-02T08:00:00.000Z'), yv('Y3', long_, '2026-12-02T09:00:00.000Z', place='Enugu')]
                if 'user=' in (urlparse(route.request.url).query or ''):
                    ys = ys[:2]
            one = re.search(r'one=([A-Za-z0-9_]+)', urlparse(route.request.url).query or '')
            if one:
                # One YuhYarn (your own, from Your videos; a link or a notice): that one, with your private total.
                ys = [{**ys[0], 'id': one.group(1), 'own': True, 'watched': 12, 'mine': {'reaction': None, 'keepingUp': False, 'listed': False}}]
            return body(200, {'ok': True, 'yarns': ys, 'links': {}, 'paused': []})
        if path == '/v1/videos/sets':
            yarns = 'format=yarns' in (urlparse(route.request.url).query or '')
            c = lambda n, user, country: {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V' + n, 'displayName': user[0], 'username': user[1], 'country': country}
            item = lambda i, title, who, country, desc=None: {'id': 'vid_' + i, 'format': 'glints', 'seconds': 41, 'aspect': 0.563, 'title': title, 'description': desc, 'language': 'en', 'country': country, 'creator': c(i, who, country), 'copies': {'main': {'bytes': 4200000, 'height': 720}, 'small': {'bytes': 980000, 'height': 360}}, 'comments': 'everyone', 'engagement': ({'like': 'treasured', 'comment': 'thought-provoking', 'date': 'enduring', 'mineral': 'diamond'} if i == 'V1' else {'like': 'warmly-received', 'comment': None, 'date': 'fresh', 'mineral': 'stone'}), 'openToRequests': False, 'postedAt': '2026-12-02T08:00:00.000Z', 'mine': {'reaction': None, 'keepingUp': False}, 'loudness': {'integrated': -9.5, 'gainDb': -4.5, 'shortTerm': [-12, -10, -6, -9], 'stepSeconds': 0.5, 'music': False}, 'captions': CAPTIONS if i == 'V1' else None, 'hashtags': HASHTAGS if i == 'V1' else [], 'saveable': i == 'V1', 'still': {'bytes': 18000}, **({'code': 'm4x8wdzk', 'link': 'https://yuhshi.com/glint/m4x8wdzk'} if i == 'V1' else {})}
            if self.setup == 'similar-none' and 'kind=topic' in (urlparse(route.request.url).query or ''):
                # The Similar line's tag has no other videos yet: the line says so and the video keeps playing.
                return body(200, {'ok': True, 'set': {'format': 'glints', 'kind': 'topic', 'size': 12, 'countries': 0, 'complete': False, 'items': []}})
            if yarns:
                y = lambda i, title, who, country: {**item(i, title, who, country), 'format': 'yarns', 'seconds': 120, 'captions': None, 'saveable': False}
                q_y = urlparse(route.request.url).query or ''
                if 'kind=keep-up' in q_y and 'creator=' not in q_y:
                    # The YuhYarns rows (YuhHome and YuhVids, owner 2026-12-19): one YuhYarn up now from each person kept up with.
                    if self.picture == 'home-new' or self.setup == 'home-newperson':
                        ppl = []
                    elif (self.setup or '').startswith('home'):
                        mk_ = lambda i, n, u, c: {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VK' + i, 'displayName': n, 'username': u, 'country': c}
                        ppl = [mk_('1', 'Ana Souza', 'ana.souza', 'BR'), mk_('2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze', 'PH'), mk_('3', 'Kofi Boateng', 'kofi.b', 'GH'), mk_('4', 'Priya', 'priya.k', 'IN'), mk_('5', 'Sofía Ramírez', 'sofia.r', 'MX'), mk_('6', 'Chioma Mercy', 'chiomamercy', 'NG')]
                    else:
                        ppl = [{'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1', 'displayName': 'Ana Souza', 'username': 'ana.souza', 'country': 'BR'}, {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA2', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'country': 'PH'}]
                        if self.setup == 'strip-rings':
                            # One new, one watched, one live now (their picture opens the Live).
                            ppl = [ppl[0], {**ppl[1], '_seen': True}, {'userId': 'usr_go1', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'country': 'GH'}]
                    return body(200, {'ok': True, 'set': {'format': 'yarns', 'kind': 'keep-up', 'size': 20, 'countries': 2, 'complete': False, 'items': [
                        {**y('Y' + str(n + 1) + 'K', None, (pp['displayName'], pp['username']), pp['country']), 'creator': {k: v for k, v in pp.items() if k != '_seen'}, 'seen': bool(pp.get('_seen')), 'postedAt': '2026-12-02T0%d:00:00.000Z' % (9 - n)} for n, pp in enumerate(ppl)]}})
                if self.setup in ('strip-text', 'strip-text-long'):
                    # Text YuhYarns (MVP2 decision 5): words on a colour card, no file; a short one and the longest.
                    words = ('Harmattan morning in Kano: the whole street smells of fresh kosai, and the dust turns the sun silver. Who else is up this early?'
                             if self.setup == 'strip-text' else ('Long words like internationalisation and @amara.ngozi.ada.okafor.eze still fit. ' * 7)[:500].strip())
                    t = {**y('Y1', None, ('Chioma Mercy', 'chiomamercy'), 'NG'), 'seconds': 8, 'still': None, 'copies': {'main': {'bytes': 0, 'height': 0}, 'small': None}, 'loudness': None, 'saveable': True, 'card': {'words': words, 'card': 'fusion' if self.setup == 'strip-text' else 'horizon'}, 'link': 'https://yuhshi.com/yarn/k3v9tqzm', 'code': 'k3v9tqzm'}
                    return body(200, {'ok': True, 'set': {'format': 'yarns', 'kind': 'fresh', 'size': 8, 'countries': 1, 'complete': False, 'items': [t]}})
                return body(200, {'ok': True, 'set': {'format': 'yarns', 'kind': 'fresh', 'size': 8, 'countries': 2, 'complete': False, 'items': [
                    y('Y1', 'How my grandmother makes ogbono soup', ('Chioma Mercy', 'chiomamercy'), 'NG'),
                ]}})
            q_ = urlparse(route.request.url).query or ''
            if (self.setup or '').startswith('home') and 'source=any' in q_:
                # YuhHome's YuhDrops: videos cut from calls their people chose to share.
                return body(200, {'ok': True, 'set': {'format': 'glints', 'kind': 'fresh', 'size': 20, 'countries': 2, 'complete': False, 'items': [
                    {**item('V2', 'Day of the Dead, explained to Wanjiru in Nairobi', ('Sofía Ramírez', 'sofia.r'), 'MX'), 'source': {'kind': 'yuhgo', 'countries': ['MX', 'KE'], 'dropCode': 'm4x8wdzk'}},
                    {**item('V4', None, ('Kofi Boateng', 'kofi.b'), 'GH'), 'source': {'kind': 'g-yuhgo', 'countries': ['GH', 'NG', 'BR'], 'dropCode': None}}]}})
            if (self.setup or '').startswith('home') and 'shape=wide' in q_:
                # YuhHome's YuhVista: wide videos.
                return body(200, {'ok': True, 'set': {'format': 'glints', 'kind': 'fresh', 'size': 20, 'countries': 2, 'complete': False, 'items': [
                    {**item('V5', 'Lagos to Accra by road: every border, every stop, every meal on the way', ('Kofi Boateng', 'kofi.b'), 'GH'), 'aspect': 1.778, 'seconds': 754, 'topic': 'Street food'},
                    {**item('V6', 'Kente weaving in Bonwire and the many families who keep it alive', ('Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze'), 'PH'), 'format': 'sagas', 'aspect': 1.778, 'seconds': 2710}]}})
            if self.setup == 'watch-feed' and 'shape=vertical' in (urlparse(route.request.url).query or ''):
                # The row of Glints inside Watch.
                return body(200, {'ok': True, 'set': {'format': 'glints', 'kind': 'fresh', 'size': 20, 'countries': 2, 'complete': False, 'items': [item('V7', 'Kente weaving in Bonwire', ('Ama Owusu', 'ama.o'), 'GH'), item('V8', None, ('Priya', 'priya.k'), 'IN')]}})
            if self.setup in ('video-wide', 'video-wide-scrub', 'video-wide-long', 'mini-player', 'float-desktop', 'watch-feed'):
                # A wide video on an upright screen opens as a page (owner, 2026-12-17): video across the top, details and
                # more videos under it. The set and the similar list answer with the same three videos.
                wide = [{**item('V1', 'Lagos to Accra by road: every border, every stop, every meal on the way', ('Kofi Boateng', 'kofi.b'), 'GH'), 'aspect': 1.778, 'seconds': 754},
                        {**item('V2', 'Day of the Dead, explained to Wanjiru in Nairobi', ('Sofía Ramírez', 'sofia.r'), 'MX'), 'aspect': 1.778, 'seconds': 312},
                        item('V3', None, ('Priya', 'priya.k'), 'IN')]
                if self.setup == 'video-wide-long':
                    # Everything at its longest (NEW UPDATE, 2026-12-22: "The details are going off screen"): a long
                    # title and name, three hashtags and every action; nothing may leave the screen at any size.
                    wide[0] = {**wide[0], 'title': 'Kente weaving in Bonwire: the many families who keep the looms going from one generation to the next, and what each pattern means', 'creator': c('V1', ('Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze'), 'GH')}
                return body(200, {'ok': True, 'set': {'format': 'glints', 'kind': 'fresh', 'size': 20, 'countries': 3, 'complete': False, 'items': wide}})
            return body(200, {'ok': True, 'set': {'format': 'glints', 'kind': 'fresh', 'size': 20, 'countries': 3, 'complete': False, 'end': {'words': 'Set finished', 'choices': []}, 'autoAdvance': False, 'startsMuted': False, 'captionsOnByDefault': True, 'items': [
                item('V1', 'Sunday jollof at my grandmother’s house in Ibadan, from the pot to the table', ('Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze'), 'NG', 'Smoky party jollof cooked over firewood. The bottom of the pot is the best part.'),
                # A longer glint in 2 YuhBits, cut from a YuhGo (approved YuhGlint layout).
                {**item('V2', 'Day of the Dead, explained to Wanjiru in Nairobi', ('Sofía Ramírez', 'sofia.r'), 'MX'), 'seconds': 150, 'bits': [{'start': 0, 'end': 90}, {'start': 90, 'end': 150}], 'source': {'kind': 'yuhgo', 'countries': ['MX', 'KE'], 'dropCode': 'm4x8wdzk'}},
                item('V3', None, ('Priya', 'priya.k'), 'IN'),
            ]}})
        if path.startswith('/v1/videos/') and path.endswith('/still'):
            return route.fulfill(status=200, content_type='image/jpeg', body=open(os.path.join(HERE, 'fixtures', 'still.jpg'), 'rb').read())
        if path.startswith('/v1/videos/') and path.endswith('/file') and self.setup in ('video-wide', 'video-wide-scrub', 'video-wide-long', 'mini-player', 'float-desktop'):
            return video_answer(route, 'wide.webm', 'video/webm')
        if path.startswith('/v1/videos/') and (path.endswith('/file') or path.endswith('/save')):
            return video_answer(route, 'portrait-vp9.mp4', 'video/mp4')
        if path.startswith('/v1/videos/') and path.endswith('/mentions'):
            # @names that will reach someone light up in the docked bar (owner, 2026-12-11).
            asked = json.loads(route.request.post_data or '{}').get('names', [])
            return body(200, {'ok': True, 'names': [n for n in asked if n in ('kofi.b', 'ana.souza')]})
        if path.startswith('/v1/videos/') and path.endswith('/translate'):
            return body(200, {'ok': True, 'words': 'Hello! I love this jollof from the quarter, it is wonderful.', 'lang': 'en', **({'improved': True} if self.setup == 'translation-improved' else {})})
        # RATING, the rest: tap a word, My phrases and your own words.
        if path == '/v1/translate/word':
            asked = json.loads(route.request.post_data or '{}').get('words', '')
            return body(200, {'ok': True, 'meaning': {'quartier': 'neighbourhood', 'jollof': 'jollof rice'}.get(asked.lower(), asked), 'notes': [{'id': 'cm-quarter', 'place': 'CM'}] if 'quartier' in asked.lower() else []})
        if path == '/v1/me/phrases':
            return body(200, {'ok': True, 'phrases': [] if self.setup == 'phrases-empty' else [
                {'id': 'phr_1', 'original': 'quartier', 'from': 'fr', 'meaning': 'neighbourhood', 'to': 'en', 'note': 'cm-quarter', 'at': '2026-12-17T10:00:00.000Z'},
                {'id': 'phr_2', 'original': 'Akwaaba', 'from': 'ak', 'meaning': 'Welcome', 'to': 'en', 'note': None, 'at': '2026-12-16T10:00:00.000Z'},
            ]})
        if path == '/v1/me/translation-mine':
            return body(200, {'ok': True, 'translate': True, 'keep': ['Mama Ngono', 'Ndolé'], 'shownIn': ['fr', 'ar']})
        if path == '/v1/gifs':
            return body(200, {'ok': True, 'available': False, 'credit': None, 'gifs': []})
        # Link previews (owner, 2026-12-18): Facebook's card for a pasted link, read by YuhShi's server.
        if path == '/v1/link-previews':
            q = parse_qs(urlparse(req.url).query).get('url', [''])[0]
            if 'example.org' not in q:
                return body(200, {'ok': True, 'preview': None})
            return body(200, {'ok': True, 'preview': {'url': q, 'host': 'example.org', 'site': 'Example Kitchen', 'title': 'Smoky party jollof rice, the way Accra and Lagos both claim it', 'description': 'Long-grain rice, tomatoes, peppers and a little patience at the bottom of the pot.', 'image': {'id': 'a' * 32, 'width': 1200, 'height': 630}}})
        if path.startswith('/v1/link-previews/') and path.endswith('/image'):
            return route.fulfill(status=200, content_type='image/png', body=LINK_PICTURE)
        if path.startswith('/v1/videos/') and path.endswith('/comments'):
            # A reply that arrives while you read (the next poll), for the person-to-person spark check.
            self.comment_gets = getattr(self, 'comment_gets', 0) + 1
            return body(200, {'ok': True, 'setting': 'everyone', 'held': False, 'pinnedId': 'cmt_10', 'creatorId': 'usr_creator', 'canPin': False, 'translates': True, 'links': {'kofi.b': 'kofi.b'}, 'comments': [
                {'id': 'cmt_1', 'words': 'I learned that the bottom of the pot has a name! In Accra we fight over it too.', 'status': 'shown', 'at': '2026-12-02T09:00:00.000Z', 'person': {'userId': 'usr_x1', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'country': 'GH', 'previousUsername': 'kofi.boat', 'changedName': True}, 'mine': False, 'edited': True},
                {'id': 'cmt_2', 'words': 'Ẹ ṣé o! Which rice do you use?', 'status': 'waiting', 'at': '2026-12-02T09:10:00.000Z', 'person': {'userId': USER, 'displayName': 'Ama Mensah', 'username': 'ama.mensah', 'country': 'NG', 'nameScript': 'أما منصة'}, 'mine': True, 'editSeconds': 600, 'editsLeft': 4},
                # A thread (owner, 2026-12-09): Ana, who doesn't keep up with Kofi, replies to him; a removed top comment keeps its reply.
                {'id': 'cmt_3', 'words': '@kofi.b we call it kanzo, and yes, we fight over it too.', 'status': 'shown', 'at': '2026-12-02T09:20:00.000Z', 'person': {'userId': 'usr_x3', 'displayName': 'Ana Souza', 'username': 'ana.souza', 'country': 'BR'}, 'mine': False, 'parentId': 'cmt_1', 'replyTo': {'userId': 'usr_x1', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'country': 'GH'}},
                {'id': 'cmt_4', 'words': '', 'status': 'removed', 'at': '2026-12-02T09:30:00.000Z', 'person': None, 'mine': False, 'parentId': None, 'replyTo': None},
                {'id': 'cmt_5', 'words': 'Agreed, it is the best part.', 'status': 'shown', 'at': '2026-12-02T09:40:00.000Z', 'person': {'userId': 'usr_x4', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'country': 'PH'}, 'mine': False, 'parentId': 'cmt_4', 'replyTo': None},
                # Private reactions on comments (owner, 2026-12-11; L23): the writer sees a total and kinds from 5, never who.
                {'id': 'cmt_6', 'words': 'We add a little palm oil at the end. Full recipe: example.org/jollof-rice' if self.setup == 'comment-link' else 'We add a little palm oil at the end.', 'status': 'shown', 'at': '2026-12-02T09:50:00.000Z', 'person': {'userId': USER, 'displayName': 'Ama Mensah', 'username': 'ama.mensah', 'country': 'NG'}, 'mine': True, 'editSeconds': 0, 'editsLeft': 0, 'reactions': {'total': 6, 'kinds': {'thank-you': 3, 'learned-something': 2, 'want-to-try': 1}}},
                # A sticker and a video still being checked (owner, 2026-12-11): others see "on its way", never the video.
                {'id': 'cmt_7', 'words': '', 'status': 'shown', 'at': '2026-12-02T10:00:00.000Z', 'person': {'userId': 'usr_x3', 'displayName': 'Ana Souza', 'username': 'ana.souza', 'country': 'BR'}, 'mine': False, 'parentId': None, 'replyTo': None, 'reaction': None, 'attachment': {'kind': 'sticker', 'id': 'thank-you'}},
                {'id': 'cmt_8', 'words': 'This is how we do it at home', 'status': 'shown', 'at': '2026-12-02T10:05:00.000Z', 'person': {'userId': 'usr_x4', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'country': 'GH'}, 'mine': False, 'parentId': None, 'replyTo': None, 'reaction': None, 'attachment': {'kind': 'video', 'id': 'med_c1', 'status': 'checking', 'mine': False, 'seconds': 12}},
                # The YouTube style (owner, 2026-12-17): the creator's own comment with the Creator chip, pinned at the top; words
                # past four lines with Read more and a time that jumps the video; a comment in another language with See in English.
                {'id': 'cmt_10', 'words': 'Thank you all! The trick is at 0:12, low fire and patience. Bring your own pot to the next YuhShi Day.', 'status': 'shown', 'at': '2026-12-02T08:00:00.000Z', 'person': {'userId': 'usr_creator', 'displayName': 'Chioma Mercy', 'username': 'chioma.mercy', 'country': 'NG'}, 'mine': False, 'creator': True, 'parentId': None, 'replyTo': None, 'reaction': None},
                {'id': 'cmt_11', 'words': 'My grandmother cooked it every Sunday. First the onions, slowly, until they are sweet. Then the peppers, blended with tomatoes and a little ginger. Then the stock, and only then the rice, washed three times. Nobody was allowed to lift the lid, and the whole street knew when it was ready.', 'status': 'shown', 'at': '2026-12-02T08:30:00.000Z', 'person': {'userId': 'usr_x5', 'displayName': 'Lin Wei', 'username': 'lin.wei', 'country': 'SG'}, 'mine': False, 'parentId': None, 'replyTo': None, 'reaction': None},
                {'id': 'cmt_12', 'words': "Bonjour ! J'adore ce jollof du quartier, c'est magnifique.", 'status': 'shown', 'at': '2026-12-02T08:45:00.000Z', 'person': {'userId': 'usr_x6', 'displayName': 'Awa Diop', 'username': 'awa.diop', 'country': 'SN'}, 'mine': False, 'lang': 'fr', 'parentId': None, 'replyTo': None, 'reaction': None},
            ] + ([{'id': 'cmt_new', 'words': 'Palm oil at the end, yes. My aunt swears by it.', 'status': 'shown', 'at': '2026-12-17T16:00:00.000Z', 'person': {'userId': 'usr_newreply', 'displayName': 'Efua Owusu', 'username': 'efua.o', 'country': 'GH'}, 'mine': False, 'parentId': 'cmt_1', 'replyTo': None}] if self.picture == 'thread-new-reply' and self.comment_gets > 1 else [])})
        if path.startswith('/v1/videos/') and path.endswith('/taking-part'):
            # Report from a video (owner, 2026-12-11): its creator and the people with comments showing take part.
            who = (parse_qs(urlparse(route.request.url).query).get('username') or [''])[0].lstrip('@').lower()
            return body(200, {'ok': True, 'taking': who in ('amara.ngozi.ada.okafor.eze', 'kofi.b', 'ana.souza')})
        if path == '/v1/videos/available':
            return body(200, {'ok': True, 'available': json.loads(req.post_data or '{}').get('ids', [])})
        if path.startswith('/v1/videos/'):
            return body(201, {'ok': True, 'id': 'fil_1', 'seconds': 7, 'width': 270, 'height': 480, 'bytes': 54918, 'recorded': True})
        if path == '/v1/me/videos':
            mine = lambda i, status, stage, title, **k: {'id': 'vid_M' + i, 'format': k.get('format', 'glints'), 'seconds': 41, 'aspect': 0.563, 'title': title, 'description': None, 'language': 'en', 'country': 'NG', 'creator': None, 'copies': {'main': {'bytes': 4200000, 'height': 720}, 'small': None}, 'comments': 'everyone', 'openToRequests': False, 'postedAt': None, 'visibility': k.get('visibility', 'everyone'), 'holdComments': False, 'status': status, 'stage': stage, 'mayAskAgain': stage == 'removed', 'commentsWaiting': k.get('waiting', 0), 'reactions': k.get('reactions'), 'captions': CAPTIONS if i == '2' else None, 'saveable': i == '2'}
            spot = 'asked' if self.picture == 'mine-spotlight' else None
            return body(200, {'ok': True, 'items': [
                mine('1', 'submitted', 'person', 'Akwaaba: how we welcome guests'),
                {**mine('2', 'posted', None, 'Making kelewele on a Friday night with my cousins in Kumasi', reactions={'total': 14, 'kinds': {'learned-something': 6, 'made-me-smile': 5}}, waiting=2, format='yarns'), 'creator': {'userId': USER, 'displayName': 'Ama Mensah', 'username': 'ama.mensah', 'country': 'GH'}, 'totals': {'reactions': 14, 'comments': 1240, 'commentPeople': 640, 'shares': None, 'saves': 7, 'views': 62400}, 'engagement': {'like': 'appreciated', 'comment': 'lively', 'date': 'still-watched', 'mineral': 'gold'},
                 'description': 'Ripe plantain, ginger and pepper, fried until the edges go dark.', 'topic': 'Street Food', 'hashtags': ['kelewele', 'kumasi', 'fridaynight'], 'translations': {'fr': {'title': 'Kelewele un vendredi soir avec mes cousins à Kumasi', 'description': None, 'by': 'creator'}}},
                {**mine('5', 'posted', None, 'Our street on market day'), 'spotlight': spot},
                mine('3', 'requires-attention', 'removed', None, visibility='connected'),
                mine('4', 'submitted', 'checking', None, visibility='only-me'),
                {**mine('6', 'posted', None, None, format='yarns', visibility='connected'), 'seconds': 6, 'copies': {'main': {'bytes': 0, 'height': 0}, 'small': None}, 'card': {'words': 'Market day in Kumasi. Come early, the kenkey goes fast!', 'card': 'pulse'}},
            ]})
        if path.startswith('/v1/me/videos/') and path.endswith('/versions'):
            return body(200, {'ok': True, 'versions': [
                {'id': 'wv_2', 'savedAt': '2026-12-08T18:30:00.000Z', 'words': {'title': 'Kelewele with my cousins', 'description': None, 'topic': 'Street Food', 'hashtags': ['kelewele']}},
                {'id': 'wv_1', 'savedAt': '2026-12-02T08:00:00.000Z', 'words': {'title': 'Friday night kelewele in Kumasi, the way my auntie taught us', 'description': None, 'topic': None, 'hashtags': []}},
            ]})
        if path.startswith('/v1/profiles/') and not (self.setup or '').startswith('m3-person'):
            return body(200, {'ok': True, 'person': {'userId': 'usr_x1', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'country': 'GH', 'previousUsername': 'kofi.boat', 'changedName': True}, 'self': False, 'private': False, 'closed': False, 'state': 'here', 'away': None, 'keepsUp': False, 'withYou': False, 'asked': False, 'asksYou': False, 'write': 'no', 'call': False, 'languages': ['en'], 'lists': True, 'collections': True, 'videos': True})
        if path.startswith('/v1/people/by-username/'):
            return body(200, {'ok': True, 'keepingUp': False, 'self': False, 'person': {'userId': 'usr_x1', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'country': 'GH', 'previousUsername': 'kofi.boat', 'changedName': True}})
        if path == '/v1/go/people':
            st = self.setup or ''
            people = [] if st == 'go-nobody' else [{'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}, {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR'}]
            return body(200, {'ok': True, 'people': people})
        if path == '/v1/me/points':
            # YuhWallet (registers/points.v1.json): earned points, the week, how to earn and what changed.
            st = self.setup or ''
            sched = [{'id': 'daily-visit', 'points': 10, 'per': 'day'}, {'id': 'weekly-bonus', 'points': 50, 'per': 'week'}, {'id': 'profile-complete', 'points': 100, 'per': 'once', 'done': True}, {'id': 'age-check', 'points': 200, 'per': 'once', 'done': st != 'wallet-age'}, {'id': 'yuhgo-10-minutes', 'points': 20, 'per': '10 minutes', 'dayMax': 200, 'today': 40}, {'id': 'gyuhgo-10-minutes', 'points': 25, 'per': '10 minutes', 'dayMax': 250, 'today': 0}, {'id': 'glint-10-views', 'points': 20, 'per': 'video'}, {'id': 'post-yarn', 'points': 10, 'per': 'video', 'dayMax': 30, 'today': 10}, {'id': 'connect-accepted', 'points': 30, 'per': 'person'}, {'id': 'report-confirmed', 'points': 50, 'per': 'report', 'monthMax': 5}, {'id': 'yuhset-100-views', 'points': 100, 'per': 'video'}, {'id': 'glint-1000-views', 'points': 100, 'per': 'video'}]
            hist = [] if st == 'wallet-age' else [{'id': 'pts_1', 'amount': 5000, 'source': 'welcome', 'rule': 'life-welcome', 'at': '2026-12-16T09:00:00.000Z', 'cashable': False}, {'id': 'pts_2', 'amount': 200, 'source': 'earned', 'rule': 'age-check', 'at': '2026-12-16T09:00:00.000Z', 'cashable': False}, {'id': 'pts_3', 'amount': 40, 'source': 'earned', 'rule': 'yuhgo-10-minutes', 'at': '2026-12-16T09:00:00.000Z', 'cashable': False}, {'id': 'pts_4', 'amount': 10, 'source': 'earned', 'rule': 'daily-visit', 'at': '2026-12-16T09:00:00.000Z', 'cashable': False}]
            if st == 'wallet-cash':
                hist = [{'id': 'pts_9', 'amount': 1530, 'source': 'gift-paid', 'rule': 'gift-received-paid', 'at': '2026-12-16T10:00:00.000Z', 'cashable': True}, {'id': 'pts_8', 'amount': -350, 'source': 'spent', 'rule': 'gift-sent', 'at': '2026-12-16T09:30:00.000Z', 'cashable': False}] + hist
            plan = {'wallet-cash': 'max', 'wallet-cash-closed': 'pro', 'wallet-cash-asked': 'life'}.get(st, 'free')
            cash_out = {'minimumPoints': {'pro': 12000}.get(plan, 10000) if plan != 'free' else None, 'pointsPer10Usd': {'pro': 12000}.get(plan, 10000) if plan != 'free' else None, 'open': st != 'wallet-cash-closed', 'thisMonth': {'points': 12900, 'amountMinor': 1290, 'status': 'requested'} if st == 'wallet-cash-asked' else None}
            return body(200, {'ok': True, 'plan': plan, 'giftChoice': 'cash' if st == 'wallet-cash' else 'points', 'cashOut': cash_out, 'canEarn': st != 'wallet-age', 'spending': 0 if st == 'wallet-age' else 5250, 'cashable': 12900 if st in ('wallet-cash', 'wallet-cash-asked') else 3200 if st == 'wallet-cash-closed' else 0, 'pointsPerUsd': 1000, 'week': {'days': 3 if st == 'wallet-cash' else 2, 'needed': 3, 'earned': st == 'wallet-cash'}, 'schedule': sched, 'history': hist})
        if path == '/v1/kin' or path.startswith('/v1/kin/'):
            # YuhKin (registers/kin.v1.json): the eleven worldwide groups, two members' groups, and your proposals.
            st = self.setup or ''
            ints = ['languages', 'music', 'food', 'education', 'technology', 'arts', 'culture', 'sports', 'hobbies', 'learning', 'collaboration']
            joined = st == 'kin-member'
            groups = [{'id': f'kin_{i}', 'interest': i, 'core': True, 'name': None, 'about': None, 'joined': joined and i == 'music'} for i in ints] + [
                {'id': 'kin_01JD3Z8K7Q2M4N5P6R7S8TKIN1', 'interest': 'music', 'core': False, 'name': 'Afrobeats', 'about': 'From Lagos to the world.', 'joined': False},
                {'id': 'kin_01JD3Z8K7Q2M4N5P6R7S8TKIN2', 'interest': 'hobbies', 'core': False, 'name': 'Chess openings for curious beginners', 'about': None, 'joined': False}]
            if path == '/v1/kin':
                return body(200, {'ok': True, 'groups': groups})
            if path == '/v1/kin/proposals/mine':
                return body(200, {'ok': True, 'proposals': [{'id': 'kin_p1', 'interest': 'food', 'name': 'Spices of the world', 'state': 'waiting', 'reason': None}, {'id': 'kin_p2', 'interest': 'food', 'name': 'Buy gold', 'state': 'declined', 'reason': 'Selling is not what YuhKin is for.'}]})
            kofi = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}
            longp = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR'}
            at = '2026-12-16T09:00:00.000Z'
            if path.endswith('/posts'):
                return body(200, {'ok': True, 'posts': [] if st == 'kin-group' else [{'id': 'kpo_1', 'author': kofi, 'body': 'Highlife or Afrobeats? Tell me your favourite song from home.', 'at': at, 'yours': False}, {'id': 'kpo_2', 'author': longp, 'body': 'Samba school starts in February. Anyone want to learn the surdo with me online?', 'at': at, 'yours': False}]})
            import datetime
            soon = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=2)).strftime('%Y-%m-%dT19:00:00.000Z')
            g = groups[1]
            return body(200, {'ok': True, 'group': g, 'spaces': [] if st == 'kin-group' else [{'id': 'spc_1', 'name': 'Lagos Music Lovers', 'type': 'interest', 'access': 'open'}, {'id': 'spc_2', 'name': 'Drummers everywhere, learning together', 'type': 'interest', 'access': 'approval'}], 'events': [] if st == 'kin-group' else [{'id': 'yev_1', 'title': 'Drum circle', 'startsAt': soon, 'live': False}]})
        if path == '/v1/spaces' or path.startswith('/v1/spaces/'):
            # YuhSpace (registers/spaces.v1.json): what each checked state needs.
            st = self.setup or ''
            ppl = lambda uid, name, user, country: {'userId': uid, 'username': user, 'displayName': name, 'country': country}
            kofi = ppl('usr_go1', 'Kofi Boateng', 'kofi.b', 'GH')
            longp = ppl('usr_go2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze', 'BR')
            visitor = st in ('space-visitor', 'space-join-rules')
            role = None if visitor else 'founder'
            yes = not visitor
            can = {'read': yes, 'post': yes, 'reply': yes, 'chat': yes, 'library': yes, 'events': yes, 'rooms': yes, 'moderate': yes, 'channels': yes, 'invite': yes, 'manage': yes, 'delete': yes}
            sp = {'id': 'spc_1', 'name': 'Accra Weavers and Friends of Kente from Bonwire', 'about': 'For everyone who weaves kente or wants to learn: patterns and their names, where to find good thread, and weaving nights online.', 'type': 'culture', 'access': 'approval', 'places': ['GH', 'TG'], 'languages': ['en', 'fr'], 'rules': ['Be kind and patient with beginners.', 'Credit the weaver when you share a pattern.', 'No selling in discussions; use YuhMarket.'], 'createdAt': '2026-12-01T10:00:00.000Z', 'founder': kofi, 'yourRole': role, 'can': can, 'requested': False, 'invited': False, 'banned': False, 'notify': {'discussions': True, 'events': True} if yes else None}
            if path == '/v1/spaces':
                if st == 'spaces-empty':
                    return body(200, {'ok': True, 'spaces': []})
                return body(200, {'ok': True, 'spaces': [{'id': 'spc_1', 'name': sp['name'], 'type': 'culture', 'access': 'approval', 'places': ['GH'], 'languages': ['en'], 'about': sp['about'], 'yourRole': role}, {'id': 'spc_2', 'name': 'Lagos Tech Learners', 'type': 'learning', 'access': 'open', 'places': [], 'languages': ['en'], 'about': None, 'yourRole': None}, {'id': 'spc_3', 'name': 'Español para todos', 'type': 'language', 'access': 'read-only', 'places': ['MX'], 'languages': ['es'], 'about': None, 'yourRole': 'guest'}]})
            at = '2026-12-16T09:00:00.000Z'
            if path == '/v1/spaces/spc_1':
                return body(200, {'ok': True, 'space': sp})
            if path.endswith('/posts'):
                return body(200, {'ok': True, 'posts': [{'id': 'spp_1', 'author': kofi, 'body': 'Weaving night this Saturday! Bring your own loom if you have one.', 'at': at, 'hidden': False, 'yours': False}, {'id': 'spp_2', 'author': longp, 'body': 'Does anyone know the name of the pattern with the small golden stool repeated in rows down the whole cloth?', 'at': at, 'hidden': False, 'yours': False}]})
            if path.endswith('/discussions'):
                return body(200, {'ok': True, 'discussions': [{'id': 'dsc_1', 'title': 'Best thread for Adinkra?', 'author': kofi, 'at': at, 'lastAt': at, 'pinned': True, 'locked': False, 'hidden': False}, {'id': 'dsc_2', 'title': 'The many names of kente patterns across regions and what they mean', 'author': longp, 'at': at, 'lastAt': at, 'pinned': False, 'locked': True, 'hidden': False}]})
            if '/discussions/' in path:
                return body(200, {'ok': True, 'discussion': {'id': 'dsc_1', 'title': 'Best thread for Adinkra?', 'body': 'I am starting my first Adinkra cloth and wonder which cotton holds the stamp best.', 'author': kofi, 'at': at, 'lastAt': at, 'pinned': True, 'locked': False, 'hidden': False, 'yours': False}, 'replies': [{'id': 'spr_1', 'author': longp, 'body': 'Cotton from Bonwire, washed twice.', 'at': at, 'hidden': False, 'yours': False}, {'id': 'spr_2', 'author': kofi, 'body': 'Silk if you can, but it costs more.', 'at': at, 'hidden': False, 'yours': False}]})
            if path.endswith('/members'):
                return body(200, {'ok': True, 'members': [dict(ppl('usr_1', 'Ama Mensah', 'ama.mensah', 'GH'), role='founder', isYou=True), dict(kofi, role='moderator', isYou=False), dict(longp, role='member', isYou=False)]})
            if path.endswith('/channels'):
                return body(200, {'ok': True, 'canWrite': True, 'canManage': True, 'channels': [{'id': 'chn_gen', 'name': 'General', 'general': True}, {'id': 'chn_2', 'name': 'Twi practice', 'general': False}, {'id': 'chn_3', 'name': 'Kente patterns and their meanings', 'general': False}]})
            if '/channels/' in path and path.endswith('/messages'):
                if 'after=' in route.request.url:
                    return body(200, {'ok': True, 'messages': [], 'last': None})
                return body(200, {'ok': True, 'last': 'msg_3', 'readBy': {'message': 'msg_3', 'name': 'Kofi Boateng', 'others': True}, 'messages': [{'id': 'msg_1', 'author': kofi, 'body': 'Akwaaba, everyone! Weaving night is on Saturday.', 'at': at, 'hidden': False, 'yours': False}, {'id': 'msg_2', 'author': longp, 'body': 'Does anyone have a spare shuttle I could borrow for the weekend workshop in Bonwire?', 'at': at, 'hidden': False, 'yours': False}, {'id': 'msg_3', 'author': ppl('usr_1', 'Ama Mensah', 'ama.mensah', 'GH'), 'body': 'Medaase!', 'at': at, 'hidden': False, 'yours': True}]})
            if path.endswith('/rooms') and route.request.method == 'GET':
                return body(200, {'ok': True, 'canOpen': True, 'rooms': [{'id': 'srm_1', 'title': 'Evening weaving chat', 'openedAt': at, 'openedBy': kofi, 'yours': False}, {'id': 'srm_2', 'title': 'Kente patterns, weaving and meanings', 'openedAt': at, 'openedBy': longp, 'yours': False}]})
            if '/rooms/' in path or path.endswith('/rooms'):
                hostr = st == 'space-room-host'
                pe = lambda p_, isHost=False, you=False: dict(p_, isHost=isHost, isYou=you)
                me1 = ppl('usr_1', 'Ama Mensah', 'ama.mensah', 'GH')
                stage = [pe(me1, True, True)] if hostr else [pe(kofi, True), pe(longp), pe(ppl('usr_go3', 'Priya Raman', 'priya.r', 'IN'))]
                if hostr:
                    stage += [pe(kofi), pe(ppl('usr_go3', 'Priya Raman', 'priya.r', 'IN'))]
                room = {'eventId': 'srm_1', 'roomId': 'srm_1', 'spaceId': 'spc_1', 'title': 'Evening weaving chat', 'live': True, 'youAreHost': hostr, 'youInRoom': True, 'youOnStage': hostr, 'yourHand': False, 'youInvited': False, 'stage': stage, 'hands': [ppl('usr_h1', 'Lars Nilsson', 'lars.n', 'SE')] if hostr else [], 'inRoom': 12 if hostr else None}
                return body(200, {'ok': True, 'room': room})
            if path.endswith('/moderation'):
                return body(200, {'ok': True, 'requests': [{'person': longp, 'at': at}], 'reported': [{'kind': 'post', 'id': 'spp_9', 'text': 'Buy cheap gold thread here, best prices in town, message me now', 'author': longp}], 'messages': [{'id': 'spm_1', 'from': kofi, 'body': 'Can we have a Twi-only discussion each week?', 'at': at}]})
            if path.endswith('/library'):
                return body(200, {'ok': True, 'items': [{'id': 'lib_1', 'title': 'Pattern names', 'note': 'Fathia fata Nkrumah, Sika futuro, Oyokoman.', 'by': kofi, 'at': at, 'yours': False}]})
            if path.endswith('/events'):
                return body(200, {'ok': True, 'events': []})
            return body(200, {'ok': True, 'space': sp})
        if path == '/v1/events' or path.startswith('/v1/events/'):
            # YuhEvents (registers/events.v1.json): what each checked state needs.
            st = self.setup or ''
            import datetime
            soon = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=2)).strftime('%Y-%m-%dT19:00:00.000Z')
            host = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}
            mine = st in ('event-page-host', 'event-room-host', 'event-hands')
            def ev(i, title, extra={}):
                e = {'id': f'yev_{i}', 'title': title, 'about': 'Learn the kente patterns with weavers from Bonwire, then try your own on paper. Bring coloured pencils.', 'topic': 'workshop', 'place': 'GH', 'language': 'en', 'startsAt': soon, 'minutes': 90, 'audience': 'public', 'host': {'userId': 'usr_1', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'} if mine else host, 'youAreHost': mine, 'youAreGoing': st in ('event-page', 'event-room-audience', 'event-room-invited'), 'full': False, 'live': st.startswith('event-room') or st == 'event-hands', 'canOpen': mine, 'cancelled': False, 'ended': False, 'removed': False, 'counts': {'going': 37, 'attended': 0, 'capacity': 100} if mine else None}
                e.update(extra)
                return e
            events = [] if st == 'events-empty' else [ev(1, 'Kente weaving night'), ev(2, 'Jollof rice cook-along for families, its many cousins and the friendly arguments', {'live': True, 'host': {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR'}})]
            if path == '/v1/events':
                return body(200, {'ok': True, 'events': events})
            e = events[0] if events else ev(1, 'Kente weaving night')
            person = lambda uid, name, user, country, isHost=False, you=False: {'userId': uid, 'username': user, 'displayName': name, 'country': country, 'isHost': isHost, 'isYou': you}
            stage = [person('usr_1' if mine else 'usr_go1', 'Ama Mensah' if mine else 'Kofi Boateng', 'ama.mensah' if mine else 'kofi.b', 'GH', True, mine), person('usr_go2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze', 'BR'), person('usr_go3', 'Priya Raman', 'priya.r', 'IN')]
            room = {'eventId': 'yev_1', 'title': e['title'], 'live': True, 'youAreHost': mine, 'youInRoom': True, 'youOnStage': mine, 'yourHand': False, 'youInvited': st == 'event-room-invited', 'stage': stage, 'hands': [person('usr_h1', 'Lars Nilsson', 'lars.n', 'SE'), person('usr_h2', 'Amina Yusuf', 'amina.y', 'NG')] if mine else [], 'inRoom': 41 if mine else None}
            if path.endswith('/room') or path.endswith('/enter') or path.endswith('/start'):
                return body(200, {'ok': True, 'room': room, 'event': e})
            if path.endswith('/pass'):
                return body(503, {'ok': False, 'code': 'unavailable', 'message': 'YuhEvents are not open yet.'})
            return body(200, {'ok': True, 'event': e, 'room': room})
        if path == '/v1/go/ringing':
            # Who rings now (registers/calls.v1.json incoming).
            st = self.setup or ''
            kofi = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH', 'languages': ['en']}
            rung = {'id': 'cal_go1', 'kind': 'go', 'ringing': True, 'youCalled': False, 'answeredAt': None, 'startedAt': '2026-12-16T10:00:00.000Z', 'other': kofi, 'youReady': True, 'theyReady': True, 'youBreak': False, 'theyBreak': False, 'videoSecondsLeft': 3600, 'ended': None, 'makesOffer': False, 'about': None, 'line': 0, 'movedAway': False}
            return body(200, {'ok': True, 'call': rung if st == 'go-incoming' else None, 'invite': {'roomId': 'rom_g1', 'host': kofi, 'others': 3, 'about': None} if st == 'group-incoming' else None, 'moving': None})
        if (path == '/v1/go/rooms' or path.startswith('/v1/go/rooms/')) or (path == '/v1/now/call' and (self.setup or '').startswith('group-')):
            # G-YuhGo (registers/calls.v1.json gyuhgo): one room; who is in it depends on the state being checked.
            st = self.setup or ''
            def person(uid, name, user, country, state='in', host=False, you=False, brk=False):
                return {'userId': uid, 'username': user, 'displayName': name, 'country': country, 'state': state, 'onBreak': brk, 'isHost': host, 'isYou': you}
            me = person('usr_1', 'Ama Mensah', 'ama.mensah', 'GH', host=True, you=True)
            if st == 'group-ringing':
                people = [me, person('usr_go1', 'Kofi Boateng', 'kofi.b', 'GH', 'ringing'), person('usr_go2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze', 'BR', 'ringing')]
            elif st == 'group-ten':
                names = [('Kofi Boateng', 'GH'), ('Ana Souza', 'BR'), ('Priya Raman', 'IN'), ('Wanjiru Kamau', 'KE'), ('Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'BR'), ('Lars Nilsson', 'SE'), ('Amina Yusuf', 'NG'), ('Hiro Tanaka', 'JP'), ('Lucía Pérez', 'MX')]
                people = [me] + [person(f'usr_g{i}', n, n.lower().replace(' ', '.')[:24], c) for i, (n, c) in enumerate(names)]
            else:
                people = [me, person('usr_go1', 'Kofi Boateng', 'kofi.b', 'GH'), person('usr_go2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze', 'BR', brk=True), person('usr_go3', 'Priya Raman', 'priya.r', 'IN', 'ringing')]
            gifts = [{'sendId': 'gsd_9', 'gift': 'heartglow', 'from': 'usr_go1', 'to': ['usr_1'], 'room': True, 'at': '2026-12-16T10:00:06.000Z'}] if st == 'group-gift-moment' else []
            room = {'gifts': gifts, 'id': 'rom_g1', 'kind': 'group', 'startedAt': '2026-12-16T10:00:00.000Z', 'youAreHost': True, 'yourState': 'in', 'answeredAt': None if st == 'group-ringing' else '2026-12-16T10:00:05.000Z', 'youJoinedAt': '2026-12-16T10:00:00.000Z', 'youBreak': False, 'wrapUntil': None, 'videoSecondsLeft': 3600, 'people': people, 'ended': None}
            if path == '/v1/now/call':
                invite = {'roomId': 'rom_g1', 'host': {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}, 'others': 3} if st == 'group-incoming' else None
                return body(200, {'ok': True, 'call': None, 'invite': invite, 'lastCall': None})
            if path.endswith('/end') and req.method == 'POST':
                # End for everyone, seen coming, and taken back.
                sent = json.loads(req.post_data or '{}')
                self.room_ends = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() + 5)) if sent.get('soon') else None
            room['endingAt'] = getattr(self, 'room_ends', None)
            if path.endswith('/pass'):
                return body(503, {'ok': False, 'code': 'unavailable', 'message': 'Group calls are not open yet.'})
            return body(200, {'ok': True, 'room': room})
        if path == '/v1/now/call' and (self.setup or '').startswith('go-'):
            # YuhGo (registers/calls.v1.json): ringing until answered; the one coming in is someone ringing you.
            st = self.setup or ''
            other = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH', 'languages': ['en']}
            ringing = st in ('go-ringing', 'go-incoming')
            go = {'id': 'cal_go1', 'kind': 'go', 'ringing': ringing, 'youCalled': st != 'go-incoming', 'answeredAt': None if ringing else '2026-12-16T10:00:00.000Z', 'startedAt': '2026-12-16T10:00:00.000Z', 'other': other, 'youReady': True, 'theyReady': True, 'youBreak': False, 'theyBreak': st == 'go-they-break', 'videoSecondsLeft': 0 if st == 'go-video-used' else 3600, 'wrapUntil': '2099-01-01T00:04:30.000Z' if st == 'go-wrap' else None, 'ended': None, 'makesOffer': True}
            if st in ('go-weak-soon', 'go-weak-on', 'go-weak-them'):
                # A weak connection (registers/calls.v1.json weakConnection): counting down, or already sound only.
                import datetime
                t = datetime.datetime.now(datetime.timezone.utc) + (datetime.timedelta(seconds=40) if st == 'go-weak-soon' else datetime.timedelta(seconds=-5))
                at = t.strftime('%Y-%m-%dT%H:%M:%S.000Z')
                go['theyWeakFrom'] = at if st in ('go-weak-soon', 'go-weak-them') else None
                go['youWeakFrom'] = at if st == 'go-weak-on' else None
            if st == 'go-wrap':
                # Wrap Up in 5 Minutes, chosen a moment ago (registers/calls.v1.json wrapUp).
                import datetime
                go['wrapUntil'] = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=4, seconds=50)).strftime('%Y-%m-%dT%H:%M:%S.000Z')
            return body(200, {'ok': True, 'call': None if st == 'go-nobody' else go, 'signals': []})
        if path == '/v1/go/calls':
            other = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH', 'languages': ['en']}
            return body(200, {'ok': True, 'call': {'id': 'cal_go1', 'kind': 'go', 'ringing': True, 'youCalled': True, 'answeredAt': None, 'startedAt': '2026-12-16T10:00:00.000Z', 'other': other, 'youReady': True, 'theyReady': True, 'youBreak': False, 'theyBreak': False, 'videoSecondsLeft': 3600, 'ended': None, 'makesOffer': True}})
        if path == '/v1/now' or path.startswith('/v1/now/') or path == '/v1/me/gender':
            st = self.setup or ''
            other = {'userId': 'usr_now1', 'username': 'joao.silva', 'displayName': 'João Pedro da Silva Albuquerque', 'country': 'BR', 'languages': ['pt']}
            call = {'id': 'cal_1', 'startedAt': '2026-12-09T18:00:00.000Z', 'other': other, 'youReady': st in ('now-call-ready', 'now-call-captions', 'now-report', 'now-phrases') or st.startswith('now-yuhcheck'), 'theyReady': st in ('now-call-ready', 'now-call-captions', 'now-report', 'now-phrases') or st.startswith('now-yuhcheck'), 'ended': None, 'makesOffer': True}
            if path == '/v1/now':
                plus = st != 'now-free'
                return body(200, {'ok': True, 'open': st != 'create-live-now-closed', 'preview': True, 'ageChecked': st not in ('now-age', 'create-live-now-age'), 'plus': plus, 'gender': 'woman' if plus else 'man', 'genderMatching': {'open': st != 'create-live-now-nogender', 'womenOnlyFree': plus}, 'callsLeftToday': 14 if st == 'now-free' else None, 'quality': {'wifi': 720 if plus else 360, 'mobile': 360}, 'ads': not plus, 'call': call if st.startswith('now-call') or st.startswith('now-yuhcheck') or st in ('now-report', 'now-phrases') else None})
            if path == '/v1/now/queue' and st in ('create-live-now-call', 'create-live-now-keep-up'):
                return body(200, {'ok': True, 'state': 'matched', 'call': call})
            if path == '/v1/now/queue':
                return body(200, {'ok': True, 'state': 'waiting', 'wants': 'anyone', 'checkAgainMs': 1000, 'sayAfterSeconds': 3})
            if path == '/v1/now/call':
                return body(200, {'ok': True, 'call': call, 'signals': []})
            return body(200, {'ok': True, 'call': call})
        if path.startswith('/v1/gifts/') and path.endswith('/offer'):
            # What Send charges in Nigeria (band C, local methods from $1): Gemspire 70 cents, so a pack of 2.
            # With YuhPoints (owner, 2026-12-16): 700 points; open where Giving is open (gift-points states stand in for that).
            pts = (self.setup or '').startswith('video-gift-points') or (self.setup or '').startswith('group-gift')
            return body(200, {'ok': True, 'gift': path.split('/')[3], 'currency': 'USD', 'owned': 0, 'eachCents': 70, 'pack': 2, 'totalCents': 140, 'points': 700, 'balance': 120 if self.setup == 'video-gift-points-short' else 5250, 'pointsOpen': pts, 'confirm': self.setup == 'video-gift-points-confirm'})
        if path == '/v1/gifts/send':
            if self.setup == 'video-gift-points-confirm' and json.loads(route.request.post_data or '{}').get('confirm') is not True:
                return body(200, {'ok': True, 'sent': False, 'needsConfirm': True, 'points': 20000})
            return body(200, {'ok': True, 'sent': True, 'sendId': 'gsd_1', 'gift': 'gemspire', 'points': 700, 'held': False, 'balance': 4550})
        if path == '/v1/me/mentions':
            # The mention rule while writing: someone nobody keeps up with can't be named (registers/video.v1.json).
            names = [n.lower() for n in (json.loads(req.post_data or '{}').get('names') or [])]
            return body(200, {'ok': True, 'names': [n for n in names if n != 'amara.ngozi.ada.okafor.eze'], 'cannot': [n for n in names if n == 'amara.ngozi.ada.okafor.eze']})
        if path == '/v1/notifications':
            if self.picture == 'home-new':
                return body(200, {'ok': True, 'unread': 0, 'items': []})
            who = lambda n, name, user: {'userId': 'usr_n' + n, 'displayName': name, 'username': user, 'country': None}
            return body(200, {'ok': True, 'unread': 5, 'items': [
                {'id': 'ntf_7', 'kind': 'mention', 'subject': 'vid_V1', 'at': '2026-12-09T09:40:00.000Z', 'unread': True, 'others': 0, 'link': {'videoId': 'vid_V1'}, 'person': who('1', 'Ana Souza', 'ana.souza')},
                {'id': 'ntf_6', 'kind': 'missed-call', 'subject': 'cal_go9', 'at': '2026-12-09T09:30:00.000Z', 'unread': True, 'others': 0, 'link': {}, 'person': who('4', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze')},
                {'id': 'ntf_1', 'kind': 'reply', 'subject': 'cmt_3', 'at': '2026-12-09T09:20:00.000Z', 'unread': True, 'others': 2, 'link': {'videoId': 'vid_V1', 'commentId': 'cmt_3'}, 'person': who('1', 'Ana Souza', 'ana.souza')},
                {'id': 'ntf_2', 'kind': 'turn', 'subject': 'xch_2', 'at': '2026-12-09T08:00:00.000Z', 'unread': True, 'others': 0, 'link': {'exchangeId': 'xch_2'}, 'person': who('2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze')},
                {'id': 'ntf_3', 'kind': 'comments-waiting', 'subject': 'vid_M2', 'at': '2026-12-08T18:00:00.000Z', 'unread': True, 'others': 0, 'link': {'videoId': 'vid_M2'}, 'person': None},
                {'id': 'ntf_4', 'kind': 'stamp', 'subject': 'xch_4:ZA', 'at': '2026-12-01T09:00:00.000Z', 'unread': False, 'others': 0, 'link': {'exchangeId': 'xch_4', 'country': 'ZA'}, 'person': None},
                {'id': 'ntf_5', 'kind': 'mention', 'subject': 'cmt_9', 'at': '2026-11-30T09:00:00.000Z', 'unread': False, 'others': 0, 'link': {'videoId': 'vid_V1', 'commentId': 'cmt_9'}, 'person': who('3', 'Kofi Boateng', 'kofi.b')},
            ]})
        if path == '/v1/me/feedback':
            return body(200, {'ok': True, 'neverAsk': False, 'ratings': [{'service': 'discover', 'stars': 4, 'better': None, 'at': '2026-12-10T08:00:00.000Z'}], 'items': [
                {'id': 'fbk_1', 'service': 'discover', 'kind': 'idea', 'words': 'Let me pin a favourite YuhGlint to the top of my profile so people see it first.', 'status': 'planned', 'reason': None, 'anonymous': False, 'sentAt': '2026-12-10T08:00:00.000Z', 'updatedAt': '2026-12-12T08:00:00.000Z'},
                {'id': 'fbk_2', 'service': 'yuhkin', 'kind': 'missing', 'words': 'A YuhKin group for people learning Twi.', 'status': 'not-planned', 'reason': 'Language groups live in YuhLingo instead.', 'anonymous': False, 'sentAt': '2026-12-11T08:00:00.000Z', 'updatedAt': '2026-12-13T08:00:00.000Z'},
            ]})
        if path == '/v1/me/notification-settings':
            return body(200, {'ok': True, 'settings': {'reply': True, 'mention': True, 'turn': True, 'stamp': False, 'comments-waiting': True}})
        if path == '/v1/drops/available':
            # Drops exist only where a state shows the Drops side itself; everywhere else Discover opens on Glints.
            return body(200, {'ok': True, 'available': self.setup in ('drops',) + YARN_SETUPS})
        if path == '/v1/topics/rising':
            return body(200, {'ok': True, 'rising': ['Carnival Costumes Made By Hand In Street', 'Ramadan Nights']})
        # YuhBlog (B25): the From YuhShi card in Discover, and posts on a place's page and in Help.
        if path == '/v1/blog/card':
            return body(200, {'ok': True, 'post': {'slug': 'how-yuhshi-keeps-calls-safe', 'title': 'How YuhShi keeps calls safe', 'summary': 'What happens when you tap Report in a call.'} if self.setup == 'blog-card' else None})
        if path == '/v1/public/blog':
            q = route.request.url
            posts = []
            if 'country=GH' in q:
                posts = [{'slug': 'yuhhop-opens-in-ghana', 'title': 'YuhHop opens in Ghana', 'summary': 'Meet someone new in another country, from Accra to Tamale.'}]
            elif 'topic=safety' in q:
                posts = [{'slug': 'how-yuhshi-keeps-calls-safe', 'title': 'How YuhShi keeps calls safe', 'summary': 'What happens when you tap Report in a call.'}]
            return body(200, {'ok': True, 'page': 1, 'pages': 1, 'total': len(posts), 'posts': posts, 'topics': []})
        if path == '/v1/me/translation-prefs':
            return body(200, {'ok': True, 'understood': [], 'choices': {}})
        if path == '/v1/me/keep-up-settings':
            # A paused Keep up (RATING, keepup-paused): it comes back by itself.
            paused = {'level': 'choice', 'kinds': {'live': 'now', 'rooms': 'now', 'glints': 'now', 'yarns': 'daily', 'bits': 'daily'}, 'roundUp': 'daily', 'where': ['phone', 'app'], 'liveThroughQuiet': False, 'pausedUntil': '2026-12-24T18:00:00.000Z'}
            return body(200, {'ok': True, 'settings': [{'target': 'person', 'targetId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1', 'setting': paused}] if getattr(self, 'setup', None) == 'keepup-paused' else []})
        if path == '/v1/pub/me':
            # YuhPub (registers/pub.v1.json): Plus with minutes for create-live-pub; the room server not on yet.
            plus = getattr(self, 'setup', None) == 'create-live-pub'
            return body(200, {'ok': True, 'plan': 'ok' if plus else 'needs-plus', 'ageChecked': True, 'minutesLeft': 180 if plus else 0, 'live': None, 'roomsOpen': False})
        if path.startswith('/v1/pub/replays'):
            # YuhPub replays: one of each state the host can see.
            mk = lambda i, title, status, extra={}: dict({'id': f'pub_r{i}', 'title': title, 'startedAt': '2026-12-17T18:00:00.000Z', 'status': status, 'seconds': None, 'until': None, 'rule': None, 'sound': []}, **extra)
            items = [] if (getattr(self, 'setup', None) or '') == 'pub-replays-empty' else [
                mk(1, 'Kente weaving live from Bonwire', 'ready', {'seconds': 2710, 'until': '2027-01-16T18:00:00.000Z', 'sound': [{'from': 80, 'to': 125}]}),
                mk(2, 'Jollof rice and its many friendly arguments, live from three kitchens tonight', 'checking'),
                mk(3, None, 'failed'),
                mk(4, 'Market day', 'removed'),
                mk(5, 'Evening chat', 'ready', {'seconds': 640, 'until': None}),
            ]
            return body(200, {'ok': True, 'replays': items})
        if path == '/v1/pub/live':
            kofi_ = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}
            longp_ = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR'}
            return body(200, {'ok': True, 'live': [{'id': 'pub_1', 'title': 'Kente weaving live from Bonwire', 'startedAt': '2026-12-18T10:00:00.000Z', 'keepingUp': True, 'host': kofi_}, {'id': 'pub_2', 'title': None, 'startedAt': '2026-12-18T10:00:00.000Z', 'keepingUp': True, 'host': longp_}]})
        if path.startswith('/v1/pub/'):
            st = getattr(self, 'setup', None) or ''
            hosting = st in ('pub-host', 'pub-people')
            me_ = {'userId': 'usr_1', 'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'}
            kofi_ = {'userId': 'usr_go1', 'username': 'kofi.b', 'displayName': 'Kofi Boateng', 'country': 'GH'}
            longp_ = {'userId': 'usr_go2', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'BR'}
            if path.endswith('/chat'):
                if route.request.method == 'POST':
                    return body(200, {'ok': True, 'id': 'pch_9'})
                lines = [
                    {'id': 'pch_1', 'userId': 'usr_go3', 'name': 'Priya Raman', 'isHost': False, 'words': 'Watching from Chennai!', 'at': '2026-12-18T10:01:00.000Z'},
                    {'id': 'pch_2', 'userId': 'usr_go2', 'name': longp_['displayName'], 'isHost': False, 'words': 'Which colours mean what in kente? I have always wondered about the gold and green together.', 'at': '2026-12-18T10:02:00.000Z'},
                    {'id': 'pch_3', 'userId': 'usr_go1', 'name': 'Kofi Boateng', 'isHost': True, 'words': 'Gold for wealth, green for growth.', 'at': '2026-12-18T10:03:00.000Z'},
                ]
                return body(200, {'ok': True, 'lines': lines if '?after=' not in route.request.url else []})
            if path.endswith('/pass'):
                return body(503, {'ok': False, 'code': 'unavailable', 'message': 'YuhPub is not open yet. Try again soon.'})
            view = {'id': 'pub_1', 'title': 'Kente weaving live from Bonwire', 'host': me_ if hosting else kofi_, 'youAreHost': hosting, 'startedAt': '2026-12-18T10:00:00.000Z', 'live': True, 'ended': None, 'link': 'https://yuhshi.com/live/k7m2p9qa',
                    'onScreen': [me_, longp_] if hosting else [kofi_], 'youOnScreen': hosting, 'youInvited': st == 'pub-invited',
                    'watchers': [dict(kofi_, invited=False), {'userId': 'usr_go3', 'username': 'priya.r', 'displayName': 'Priya Raman', 'country': 'IN', 'invited': True}] if hosting else None,
                    'counts': {'watching': 37, 'minutesLeft': 4, 'warn': True} if hosting else None}
            return body(200, {'ok': True, 'pub': view})
        if path == '/v1/me/keep-up' and (getattr(self, 'setup', None) or '').startswith('home'):
            # YuhHome for someone settled in: keeping up with 6 (5 or more), so Meet someone now sits at the end.
            mk_ = lambda i, n, u, c: {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VK' + i, 'displayName': n, 'username': u, 'country': c}
            return body(200, {'ok': True, 'withYou': 12, 'keepingUpWith': [mk_('1', 'Ana Souza', 'ana.souza', 'BR'), mk_('2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze', 'PH'), mk_('3', 'Kofi Boateng', 'kofi.b', 'GH'), mk_('4', 'Priya', 'priya.k', 'IN'), mk_('5', 'Sofía Ramírez', 'sofia.r', 'MX'), mk_('6', 'Chioma Mercy', 'chiomamercy', 'NG')]})
        if path == '/v1/me/keep-up':
            return body(200, {'ok': True, 'withYou': 12, 'keepingUpWith': [{'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1', 'displayName': 'Ana Souza', 'username': 'ana.souza', 'country': 'BR'}, {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA2', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'country': 'PH'}]})
        if path == '/v1/me/video-history':
            return body(200, {'ok': True, 'paused': False, 'days': 90, 'items': [{'id': 'vid_H1', 'format': 'glints', 'seconds': 30, 'aspect': 0.563, 'title': 'Frevo dancers in Recife', 'creator': {'userId': 'usr_x', 'displayName': 'Ana Souza', 'username': 'ana.souza', 'country': 'BR'}, 'copies': {'main': {'bytes': 1, 'height': 720}, 'small': None}}]})
        if path.startswith('/v1/exchanges/') and path.endswith('/video'):
            return body(202, {'ok': True, 'id': 'med_9', 'status': 'checking', 'seconds': 4})
        if path.startswith('/v1/exchanges/') and '/video/' in path:
            return route.fulfill(status=200, content_type='video/mp4', body=open(os.path.join(HERE, 'fixtures', 'portrait-vp9.mp4'), 'rb').read())
        if path.startswith('/v1/exchanges/') and '/photos/' in path:
            return route.fulfill(status=200, content_type='image/jpeg', body=open(os.path.join(HERE, '..', '..', '..', 'packages', 'scan', 'test', 'fixtures', 'cover-with-number.jpg'), 'rb').read())
        if path == '/v1/meet':
            p2 = lambda i, n, u, c, langs, ints, intro: {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8TMEET' + i, 'displayName': n, 'username': u, 'country': c, 'languages': langs, 'interests': ints, 'intro': intro}
            return body(200, {'ok': True, 'youAreShown': True, 'people': [] if self.picture == 'home-new' else [
                p2('1', 'Ana Souza', 'ana.souza', 'BR', ['pt', 'en'], ['food', 'music'], 'I cook moqueca on Sundays and love learning Yorùbá greetings.'),
                p2('2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze', 'PH', ['tl', 'en'], ['languages', 'learning', 'culture', 'technology', 'arts', 'sports'], None),
                p2('3', 'Kwame', 'kwame.a', 'NG', ['en'], [], 'Lagos-born, learning Spanish one word at a time.'),
            ]})
        if path == '/v1/me/meet':
            if req.method == 'PUT':
                return body(200, {'ok': True})
            return body(200, {'ok': True, 'visible': self.picture != 'home-new', 'interests': ['food', 'languages'], 'intro': 'Jollof every Sunday.'})
        if path == '/v1/spotlight':
            return body(200, {'ok': True, 'available': self.picture != 'home-new'})
        if path == '/v1/friends' and self.picture == 'home-new':
            return body(200, {'ok': True, 'friends': []})
        if path == '/v1/friends':
            return body(200, {'ok': True, 'friends': [{'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1', 'displayName': 'Ana Souza', 'username': 'ana.souza', 'country': 'BR'}]})
        if path == '/v1/passport':
            return body(200, {'ok': True, 'covers': ['plain', 'teal', 'coral', 'amber', 'blue', 'violet'], 'cover': 'plain', 'memories': {}, 'moments': [] if self.picture in ('no-stamps', 'home-new') else [{'id': 'xch_1', 'at': '2026-12-01T10:00:00.000Z', 'hues': [0, 1], 'countries': ['GH', 'ZA'], 'name': 'Thandi Nkosi', 'card': {'possible': True, 'word': None, 'chosenBy': None, 'mine': False, 'both': False}}], 'stamps': [] if self.picture in ('no-stamps', 'home-new') else [{'country': 'BR', 'kind': 'cultural-exchange', 'awardedAt': '2026-11-20T10:00:00.000Z'}, {'country': 'ZA', 'kind': 'cultural-exchange', 'awardedAt': '2026-12-01T10:00:00.000Z'}, {'country': 'BR', 'kind': 'yuhhop', 'awardedAt': '2026-12-16T10:00:00.000Z'}, {'country': 'GH', 'kind': 'yuhgo', 'awardedAt': '2026-12-17T10:00:00.000Z'}]})
        if path == '/v1/me/lock-key':
            return body(200, {'ok': True, 'key': 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA'})
        if path == '/v1/ops':
            return body(503, {'ok': False, 'code': 'unavailable', 'message': 'Busy', 'retryable': True})
        if self.security_fails and path in ('/v1/sessions',):
            return body(500, {'ok': False, 'code': 'internal', 'message': 'x'})
        if path == '/v1/sessions':
            return body(200, {'ok': True, 'sessions': [
                {'id': 'ses_1', 'deviceName': 'Chrome on Android', 'method': 'email-link', 'signedInAt': '2026-12-01T10:00:00.000Z', 'current': True},
                {'id': 'ses_2', 'deviceName': 'Safari on iOS with a very long device name that wraps', 'method': 'passkey', 'signedInAt': '2026-11-20T10:00:00.000Z', 'current': False},
            ]})
        if path == '/v1/me/outside':
            return body(200, {'ok': True, 'connected': [{'provider': 'google', 'addedAt': '2026-11-30T10:00:00.000Z'}]})
        if path == '/v1/me/names':
            return body(200, {'ok': True, 'realName': 'Ama Serwaa Mensah', 'displayName': 'Ama Mensah'})
        if path == '/v1/usernames/check':
            name = req.url.split('name=')[-1]
            if name.startswith('ama'):
                return body(200, {'ok': True, 'free': False, 'reason': 'taken', 'message': 'x', 'suggestions': ['ama_mensah', 'ama.serwaa', 'ama2026']})
            return body(200, {'ok': True, 'free': True, 'username': name})
        if path == '/v1/blocks':
            return body(200, {'ok': True, 'blocked': [
                {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0X', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'blockedAt': '2026-11-30T10:00:00.000Z'},
                {'userId': 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0Y', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'blockedAt': '2026-11-29T10:00:00.000Z'},
            ]})
        if path == '/v1/reports':
            return body(200, {'ok': True, 'reports': [
                {'id': 'rpt_1', 'reason': 'scam', 'subjectKind': 'person', 'status': 'decided', 'outcome': 'limit', 'createdAt': '2026-11-30T10:00:00.000Z', 'decidedAt': '2026-11-30T12:00:00.000Z', 'decisionId': 'dcs_1', 'appealUntil': '2099-01-01T00:00:00.000Z'},
                {'id': 'rpt_2', 'reason': 'self-harm', 'subjectKind': 'person', 'status': 'open', 'createdAt': '2026-12-01T09:00:00.000Z'},
                {'id': 'rpt_3', 'reason': 'harassment', 'subjectKind': 'person', 'status': 'decided', 'outcome': 'no-breach', 'createdAt': '2026-11-28T10:00:00.000Z', 'decidedAt': '2026-11-28T12:00:00.000Z', 'decisionId': 'dcs_3', 'appealUntil': '2099-01-01T00:00:00.000Z', 'appeal': {'status': 'open'}},
            ]})
        if path == '/v1/me/decisions':
            return body(200, {'ok': True, 'decisions': [
                {'id': 'dcs_2', 'outcome': 'limit', 'words': '', 'rule': 'stay-on-yuhshi', 'decidedAt': '2026-11-30T12:00:00.000Z', 'until': '2026-12-07T12:00:00.000Z', 'appealUntil': '2099-01-01T00:00:00.000Z'},
                {'id': 'dcs_5', 'outcome': 'content-removed', 'words': '', 'rule': 'intellectual-property', 'decidedAt': '2026-11-29T12:00:00.000Z', 'appealUntil': '2099-01-01T00:00:00.000Z'},
                {'id': 'dcs_4', 'outcome': 'reminder', 'words': '', 'rule': 'no-harassment', 'decidedAt': '2026-11-20T12:00:00.000Z', 'appealUntil': '2026-12-20T12:00:00.000Z', 'appeal': {'status': 'decided', 'outcome': 'upheld'}},
            ], 'standing': 'paused', 'counts': {}, 'off': [], 'limit': {'outcome': 'limit', 'until': '2026-12-07T12:00:00.000Z'}})
        if path.startswith('/v1/people/') and path.endswith('/picture'):
            spec = {'head': 'human', 'background': 'fusion', 'wings': 'leaf-pair', 'ring': 'orbit', 'sparks': 'many', 'pattern': 'dots'}
            if self.picture == 'initials':
                return body(200, {'ok': True, 'chosen': 'initials', 'shows': 'initials', 'avatar': None, 'cover': {'chosen': 'none', 'shows': 'none', 'spec': None}})
            cover = {'chosen': 'yuhshi', 'shows': 'yuhshi', 'spec': {'base': 'fusion', 'paths': 'double', 'sparks': 'many', 'pattern': 'rays'}}
            if self.picture == 'cover-none':
                cover = {'chosen': 'none', 'shows': 'none', 'spec': None}
            return body(200, {'ok': True, 'chosen': 'photo' if self.picture == 'photo-held' else 'avatar', 'shows': 'avatar', 'avatar': spec, 'cover': cover})
        if path == '/v1/me/photos':
            photos = [{'id': 'pho_1', 'kind': 'profile', 'status': 'held', 'reason': None, 'rule': 'adults-only'}] if self.picture == 'photo-held' else []
            if self.picture == 'cover-refused':
                photos = [{'id': 'pho_2', 'kind': 'cover', 'status': 'refused', 'reason': 'contact-details', 'rule': 'stay-on-yuhshi'}]
            return body(200, {'ok': True, 'photos': photos, 'settings': {'profile': 'connected', 'cover': 'connected'}})
        if path == '/v1/age-check/methods':
            return body(200, {'ok': True, 'methods': ['face-estimate-on-device', 'mobile-network', 'licensed-id']})
        if path == '/v1/age-check':
            return body(201, {'ok': True, 'checkId': 'agc_1', 'next': {'kind': 'on-device'}})
        if path.startswith('/v1/age-check/') and path.endswith('/finish'):
            if self.age == 'not-passed':
                return body(200, {'ok': True, 'passed': False, 'status': 'not-passed', 'message': 'x'})
            return body(202, {'ok': True, 'passed': False, 'status': 'pending', 'message': 'x'})
        if path == '/v1/passkeys':
            return body(200, {'ok': True, 'passkeys': [{'id': 'pk1', 'name': 'Pixel 8', 'addedAt': '2026-11-29T10:00:00.000Z'}]})
        return body(404, {'ok': False, 'code': 'notFound', 'message': 'Not found'})


SEED_OUTBOX = """
async ([user]) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('yuhshi.db', 1); r.onupgradeneeded = () => { for (const t of ['outbox','drafts','data','media']) r.result.createObjectStore(t); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const put = (t, k, v) => new Promise((res) => { const tx = db.transaction(t, 'readwrite'); tx.objectStore(t).put(v, k); tx.oncomplete = res; });
  const base = { ownerId: user, priority: 'essential', payload: { text: 'Akwaaba' }, createdAt: '2026-12-01T09:00:00.000Z', occurredAt: '2026-12-01T09:00:00.000Z', attempts: 1, bytes: 400, type: 'phrase.saved', kind: 'phrase.saved', subject: 'phr_1' };
  await put('outbox', 'op_1', { ...base, opId: 'op_1', state: 'saved-locally' });
  await put('outbox', 'op_2', { ...base, opId: 'op_2', state: 'needs-attention', message: 'Finish the age check before contacting people.' });
  await put('drafts', 'd1', { id: 'd1', ownerId: user, kind: 'message', body: { text: 'half' }, savedAt: '2026-12-01T09:00:00.000Z', bytes: 200 });
  db.close();
}
"""

# Captions in two languages: the video's own line (Yoruba) and the viewer's (English), which is the one shown (one
# language, two lines at most), long enough to wrap; one key word.
# Hashtags under the title (owner, 2026-12-11): more than the few shown, so the +N and the full list are both checked.
# At most 5 (owner, 2026-12-11), in their own section of the details.
HASHTAGS = ['womenempowerment', 'strongwomen', 'womenofpower', 'womeninspiringwomen', 'beautyandstrength']

CAPTIONS = {'tracks': [
    {'lang': 'yo', 'made': 'creator', 'cues': [{'s': 0, 'e': 6.9, 't': 'Ìsàlẹ̀ ìkòkò ni gbogbo ènìyàn fẹ́ràn jùlọ, ẹ wò ó bí ó ti dùn tó'}]},
    {'lang': 'en', 'made': 'creator', 'cues': [{'s': 0, 'e': 6.9, 't': 'The bottom of the pot is everyone’s favourite part, look how good it is', 'k': [7]}]},
]}


def born(page, year, taps=4):
    """Chooses 4 July of a year in the birth date's calendar: its field, the year, the month, the day."""
    for x in ('menu', f'y-{year}', 'm-7', f'{year}-07-04')[:taps]:
        while x.startswith('y-') and not page.get_by_test_id(f'birth-date-{x}').count():
            page.get_by_test_id('birth-date-next').click()
        page.get_by_test_id(f'birth-date-{x}').click()




def create_live(page):
    """Chooses Live in Create with its key. The picture stands a moment before the keys are heard, so a key pressed in that
    moment is pressed again, as a person would."""
    live = page.get_by_test_id('create-live')
    for _ in range(20):
        if live.count():
            break
        page.keyboard.press('4')
        page.wait_for_timeout(500)
    live.wait_for()


STATES = [
    # name, path, signed in, setup
    ('signin', '/signin', False, None),
    ('signin-check', '/signin', False, 'email'),
    ('signin-language', '/signin', False, 'language'),
    ('signin-code-wrong', '/signin', False, 'code-wrong'),
    ('signin-phone', '/signin', False, 'phone'),
    ('signin-password', '/signin', False, 'password'),
    ('signin-device', '/signin', False, 'device'),
    ('signin-qr', '/signin', False, 'qr'),
    ('signin-two-step', '/signin#twostep=tsk_1&app=1&keys=1', False, None),
    ('signin-two-step-wrong', '/signin#twostep=tsk_1&app=1&keys=0', False, 'two-step-wrong'),
    ('recover', '/recover', False, None),
    ('recover-waiting', '/recover', False, 'recover-friends'),
    ('signup-language', '/welcome', 'signup', None),
    ('signup-birth', '/welcome', 'signup', 'signup-birth'),
    *((f'signup-birth-{x}', '/welcome', 'signup', f'signup-birth-{x}') for x in ('years', 'months', 'days', 'chosen')),
    ('signup-under18', '/welcome', 'signup', 'signup-under18'),
    ('signup-safe', '/welcome', 'signup', 'signup-safe'),
    ('signup-way', '/welcome', 'signup', 'signup-way'),
    ('signup-codes', '/welcome', 'signup', 'signup-codes'),
    ('signup-agree', '/welcome', 'signup', 'signup-agree'),
    ('security-full', '/settings/security', 'full', None),
    ('security-codes', '/settings/security', 'full', 'security-codes'),
    ('security-confirm', '/settings/security', 'full', 'security-confirm'),
    ('security-pause', '/settings/security', 'full', 'security-pause'),
    ('security-add-phone', '/settings/security', True, 'security-add-phone'),
    ('security-two-step-setup', '/settings/security', True, 'two-step-setup'),
    ('security-confirm-none', '/settings/security', True, 'confirm-none'),
    ('security-two-step-on', '/settings/security', 'full', 'two-step-section'),
    ('profile-reminder', '/profile', 'reminder', None),
    ('world-reminder', '/world', 'reminder', None),
    # HOME (owner, 2026-12-19, LOCKED): YuhHome, its states and its families full screen.
    ('home', '/home', True, 'home'),
    # Replay and play next (owner, 2026-12-23): "Still watching?" with the video paused.
    ('still-watching', '/discover', True, 'still-watching'),
    # YuhShi Lite's mark (owner approved, 2026-12-23): the Lite tag at the wordmark's foot, here and on sign-in.
    ('home-lite', '/home', True, 'home-lite'),
    ('home-ring', '/home', True, 'home-ring'),
    ('signin-lite', '/signin', False, 'signin-lite'),
    ('home-new-person', '/home', True, 'home-newperson'),
    ('home-scrolled', '/home', True, 'home-scroll'),
    # YuhShi Day's card between YuhHome's own rows (owner, 2026-12-24).
    ('home-day', '/home', True, 'home-day'),
    ('home-end', '/home', True, 'home-end'),
    ('home-why', '/home', True, 'home-why'),
    ('home-errors', '/home', True, 'home-errors'),
    ('home-offline', '/home', True, 'offline'),
    ('home-live', '/home/live', True, None),
    ('home-save', '/home/save', True, None),
    ('home-lessons', '/home/lessons', True, None),
    ('world', '/world', True, None),
    ('profile', '/profile', True, None),
    ('settings', '/settings', True, None),
    ('display', '/settings/display', True, None),
    ('language', '/settings/language', True, None),
    # Show all 248 and 122 (owner, 2026-12-10): both long drop-downs open, with search and readiness labels.
    ('language-list', '/settings/language', True, 'language-list'),
    ('country-list', '/settings/language', True, 'country-list'),
    ('country-search', '/settings/language', True, 'country-search'),
    # Menu order (owner, 2026-12-18, LOCKED): long lists A–Z with letter headers and the jump row; a tap goes to the letter.
    ('country-list-jump', '/settings/language', True, 'country-list-jump'),
    ('now-languages', '/now', True, 'now-languages'),
    ('security', '/settings/security', True, None),
    ('security-error', '/settings/security', 'fail', None),
    ('storage', '/settings/storage', True, 'seed'),
    ('sign-out', '/settings/sign-out', True, 'seed'),
    ('offline', '/discover', True, 'offline'),
    ('not-found', '/nowhere', True, None),
    ('names', '/profile/names', True, None),
    ('names-pronunciation', '/profile/names', True, 'names-bottom'),
    ('username-taken', '/profile/username', True, 'username'),
    ('username-undo', '/profile/username', True, None),
    ('quick-hide', '/world', True, 'quick-hide'),
    ('settings-footer', '/settings', True, 'scroll-end'),
    ('settings-signs', '/settings', True, 'settings-signs'),
    ('safety', '/settings/safety', True, None),
    ('report-errors', '/settings/safety/report', True, 'report-empty'),
    ('report-urgent', '/settings/safety/report', True, 'report'),
    ('report-sent', '/settings/safety/report', True, 'report-send'),
    ('report-reasons', '/settings/safety/report', True, 'report-pick'),
    ('blocked', '/settings/safety/blocked', True, None),
    ('blocked-confirm', '/settings/safety/blocked', True, 'unblock'),
    ('my-reports', '/settings/safety/reports', True, None),
    ('decisions', '/settings/safety/decisions', True, None),
    ('appeal-open', '/settings/safety/decisions', True, 'appeal'),
    ('blocked-offline', '/settings/safety/blocked', True, 'offline'),
    ('help', '/settings/safety/help', True, None),
    # YuhBlog: the From YuhShi card in Discover, before a set plays.
    ('discover-blog-card', '/discover', True, 'blog-card'),
    ('help-offline', '/settings/safety/help', True, 'offline'),
    ('help-no-entry', '/settings/safety/help', True, 'country-FR'),
    ('signin-help', '/signin', False, 'help'),
    ('signin-legal', '/signin', False, 'legal'),
    ('legal', '/settings/safety/legal', True, 'legal-kind'),
    ('legal-missing', '/settings/safety/legal', True, 'legal-empty'),
    ('legal-sent', '/settings/safety/legal', True, 'legal-send'),
    ('rights', '/settings/safety/rights', True, None),
    ('rights-empty', '/settings/safety/rights', True, 'rights-empty'),
    ('rights-missing', '/settings/safety/rights', True, 'rights-missing'),
    ('counter-open', '/settings/safety/decisions', True, 'counter'),
    ('jump', '/settings', True, 'jump'),
    ('jump-dark', '/settings', True, 'jump-dark'),
    ('all-places', '/home', True, 'all-places'),
    ('all-places-end', '/home', True, 'all-places-end'),
    ('editor', '/yuhshi', True, 'editor'),
    ('editor-light', '/yuhshi', True, 'editor-light'),
    ('editor-filters', '/yuhshi', True, 'editor-filters'),
    ('editor-text', '/yuhshi', True, 'editor-text'),
    ('editor-blur', '/yuhshi', True, 'editor-blur'),
    ('discover', '/discover', True, None),
    ('discover-set', '/discover', True, 'video-set'),
    ('discover-guide', '/discover', True, 'video-guide'),
    ('discover-guide-sheet', '/discover', True, 'video-guide-sheet'),
    ('discover-bits', '/discover', True, 'video-bits'),
    ('discover-swipe-everywhere', '/discover', True, 'swipe-everywhere'),
    # Rule "instant-video" (owner, 2026-12-30): halfway through a swipe, with the next video already at the edge.
    ('discover-swipe-half', '/discover', True, 'swipe-half'),
    ('discover-wide-page', '/discover', True, 'video-wide'),
    # Owner, 2026-12-23: the details fade while it plays and come back with a tap, and the knob can be pulled.
    ('discover-wide-scrub', '/discover', True, 'video-wide-scrub'),
    ('discover-wide-page-long', '/discover', True, 'video-wide-long'),
    ('discover-sideways', '/discover', True, 'sideways'),
    # NEW UPDATE (owner, 2026-12-18): Discover's Watch section, wide videos as a list with a row of Glints.
    ('discover-watch', '/discover', True, 'watch-feed'),
    ('discover-mine-tabs', '/discover/mine', True, None),
    # The mini player (YouTube's): a playing wide video goes on small above the bottom bar on another tab.
    # The floating player (owner, 2026-12-23): a wide video and an upright one in the window, its buttons after a tap,
    # and the window made larger with its handle. At 1280 it is the computer's in-app window.
    ('float-wide', '/discover', True, 'mini-player'),
    ('float-upright', '/discover', True, 'float-upright'),
    ('float-buttons', '/discover', True, 'float-buttons'),
    ('float-large', '/discover', True, 'float-large'),
    # Computers on Chrome and Edge: the video in its own window above other windows, with YuhShi's buttons.
    ('float-desktop', '/discover', True, 'float-desktop'),
    ('yarn-archive', '/profile/yarns', True, None),
    ('yarn-archive-empty', '/profile/yarns', True, 'yarn-archive-empty'),
    ('discover-hidden', '/discover', True, 'video-hidden'),
    # Discover opens on Drops (owner, 2026-12-08); the other video states are on Glints.
    ('discover-drops', '/discover', True, 'drops'),
    # The YuhYarn player (owner, 2026-12-23): every YuhYarn opens in its own story player, never the YuhGlint player.
    ('yarn-player', '/discover', True, 'strip-person'),
    ('yarn-wide', '/discover', True, 'yarn-wide'),
    ('yarn-held', '/discover', True, 'yarn-held'),
    ('yarn-more', '/discover', True, 'yarn-more'),
    # YuhComments on a YuhYarn: typed in, the box is whole; the keyboard put away, everything stands as before.
    ('yarn-comments', '/discover', True, 'yarn-comments'),
    ('yarn-end', '/discover', True, 'yarn-end'),
    # The next person (owner, 2026-12-24): Up next for the last seconds, and the hop from flag to flag.
    ('yarn-up-next', '/discover', True, 'yarn-up-next'),
    ('yarn-hop', '/discover', True, 'yarn-hop'),
    # The strip's rings: Fusion for new, grey for watched, coral for Live.
    ('strip-rings', '/discover', True, 'strip-rings'),
    # Text YuhYarns (MVP2 decision 5): a short one on Fusion, and the longest (500 characters) on Amber.
    ('yarn-text', '/discover', True, 'strip-text'),
    ('yarn-text-long', '/discover', True, 'strip-text-long'),
    ('discover-market', '/market', True, None),
    ('discover-search', '/discover', True, 'search-country'),
    ('world', '/world', True, None),
    ('world-new', '/world', True, 'home-new'),
    # Scrolled past the greeting: the top bar's title shows again (decision 11).
    ('world-scrolled', '/world', True, 'scroll-end'),
    ('world-passport', '/world/passport', True, None),
    # Discover's sections (MVP2, owner 2026-12-16).
    ('discover-exchanges', '/discover/exchanges', True, None),
    ('discover-exchanges-empty', '/discover/exchanges', True, 'home-new'),
    ('discover-invites', '/discover/invites', True, None),
    ('discover-invites-empty', '/discover/invites', True, 'home-new'),
    ('discover-connect', '/discover/connect', True, None),
    ('discover-meet', '/discover/meet', True, None),
    ('discover-meet-empty', '/discover/meet', True, 'home-new'),
    ('discover-meet-profile', '/discover/meet/profile', True, None),
    ('discover-meet-profile-off', '/discover/meet/profile', True, 'home-new'),
    ('discover-interests', '/discover/interests', True, None),
    # YuhWallet (MVP2 section 9; owner 2026-12-16): your points, before the age check, and with points from paid gifts.
    ('wallet', '/profile/wallet', True, 'wallet'),
    ('wallet-age', '/profile/wallet', True, 'wallet-age'),
    ('wallet-cash', '/profile/wallet', True, 'wallet-cash'),
    # Gifts you receive and cash-out (owner, 2026-12-16): Pro closed in the country, a request this month.
    ('wallet-cash-closed', '/profile/wallet', True, 'wallet-cash-closed'),
    ('wallet-cash-asked', '/profile/wallet', True, 'wallet-cash-asked'),
    # YuhKin (MVP2; owner 2026-12-16): a group before joining, a member's group with posts, spaces and events, and the proposal form.
    ('kin-group', '/discover/interests', True, 'kin-group'),
    ('kin-member', '/discover/interests', True, 'kin-member'),
    ('kin-propose', '/discover/interests', True, 'kin-propose'),
    ('discover-missions', '/discover/missions', True, None),
    ('discover-spotlight', '/discover/spotlight', True, None),
    ('discover-spotlight-empty', '/discover/spotlight', True, 'home-new'),
    ('discover-mine-spotlight', '/discover/mine', True, 'mine-spotlight'),
    ('world-countries', '/world/countries', True, None),
    ('world-countries-end', '/world/countries', True, 'scroll-end'),
    # World's sections (MVP2, owner 2026-12-16).
    ('world-country', '/world/countries', True, 'country-page'),
    ('world-country-territory', '/world/countries', True, 'territory-page'),
    ('world-roots', '/world/roots', True, None),
    ('world-lingo', '/world/lingo', True, None),
    ('world-daily', '/world/daily', True, None),
    ('world-discoveries', '/world/discoveries', True, None),
    ('keepups', '/keepups', True, None),
    ('keepups-new', '/keepups', True, 'home-new'),
    ('discover-comments', '/discover', True, 'video-comments'),
    # A removed comment with replies keeps a grey picture, so its line runs from it (owner, 2026-12-17: "Why is this cut half way?").
    ('discover-comments-removed-thread', '/discover', True, 'removed-thread'),
    ('discover-comment-edit', '/discover', True, 'comment-edit'),
    ('discover-thread', '/discover', True, 'thread-open'),
    # A reply joining a thread: its elbow in the replier's colour and the spark, caught mid-flash.
    ('discover-thread-new-reply', '/discover', True, 'thread-new-reply'),
    ('discover-mention', '/discover', True, 'mention-person'),
    ('discover-reply', '/discover', True, 'thread-reply'),
    ('discover-comment-undo', '/discover', True, 'comment-undo'),
    ('discover-comment-typing', '/discover', True, 'comment-typing'),
    ('discover-comment-time', '/discover', True, 'comment-time'),
    ('discover-comment-react', '/discover', True, 'comment-react'),
    ('discover-comment-react-more', '/discover', True, 'comment-react-more'),
    ('discover-similar-line', '/discover', True, 'similar-line'),
    ('discover-similar-none', '/discover', True, 'similar-none'),
    ('discover-comment-link', '/discover', True, 'comment-link'),
    ('discover-comment-link-writing', '/discover', True, 'comment-link-writing'),
    ('discover-comment-attach', '/discover', True, 'comment-attach'),
    ('discover-comment-stickers', '/discover', True, 'comment-stickers'),
    ('discover-comment-emoji', '/discover', True, 'comment-emoji'),
    ('discover-comment-sticker-shown', '/discover', True, 'comment-sticker-shown'),
    ('discover-comments-search', '/discover', True, 'comments-search'),
    # The same on a short screen: a phone's browser inside another app (the Claude app's preview), where the page is
    # never told about the keyboard (owner's screenshot, 2026-12-17: the search box cut in half).
    ('discover-comments-search-short', '/discover', True, 'comments-search-short'),
    ('discover-comments-gifs', '/discover', True, 'comments-gifs'),
    ('discover-comments-order', '/discover', True, 'comments-order'),
    ('discover-end', '/discover', True, 'video-end'),
    ('discover-react', '/discover', True, 'video-react'),
    # The reaction seal (owner, 2026-12-10, option A): caught while it shows, in the lower third.
    ('discover-reacted', '/discover', True, 'video-reacted'),
    ('discover-react-more', '/discover', True, 'video-react-more'),
    ('discover-more', '/discover', True, 'video-more'),
    ('discover-share', '/discover', True, 'video-share'),
    # Save to a list (owner, 2026-12-17): YuhSave opens Save to; New list with Public or Private.
    ('discover-save-to', '/discover', True, 'save-to'),
    ('discover-saved-later', '/discover', True, 'saved-later'),
    ('discover-save-new', '/discover', True, 'save-to-new'),
    ('profile-list-settings', '/profile', True, 'list-settings'),
    ('discover-gift', '/discover', True, 'video-gift'),
    ('discover-gift-treasures', '/discover', True, 'video-gift-treasures'),
    # Send, pinned under the gifts (owner, 2026-12-10), and its honest note while Giving is closed.
    ('discover-gift-send', '/discover', True, 'video-gift-send'),
    # Send YuhGift with YuhPoints (owner, 2026-12-16): enough points, not enough, sent, and the $20 confirm.
    ('discover-gift-points', '/discover', True, 'video-gift-points'),
    ('discover-gift-points-short', '/discover', True, 'video-gift-points-short'),
    ('discover-gift-points-sent', '/discover', True, 'video-gift-points-sent'),
    ('discover-gift-points-confirm', '/discover', True, 'video-gift-points-confirm'),
    ('discover-mine-watch', '/discover/mine', True, 'mine-watch'),
    ('discover-keeping', '/discover', True, 'video-keeping'),
    ('discover-controls', '/discover', True, 'video-controls'),
    ('discover-circle', '/discover', True, 'video-circle'),
    # Sound first (owner, 2026-12-10): a browser that refuses sound before the first tap plays muted with "Tap for sound".
    ('discover-sound-blocked', '/discover', True, 'video-sound-blocked'),
    # Player tap, hold and More (owner, 2026-12-10): symbols only, the circle on every phone, More answering in place.
    ('discover-tap-paused', '/discover', True, 'video-tap-paused'),
    ('discover-tap-pulse', '/discover', True, 'video-tap-pulse'),
    ('discover-hold-ff', '/discover', True, 'video-hold-ff'),
    ('discover-circle-aim', '/discover', True, 'video-circle-aim'),
    ('discover-circle-speeds', '/discover', True, 'video-circle-speeds'),
    # Notices, the circle over any picture and volume (owner, 2026-12-11): one small line for the prompt timing; Sound held
    # and slid in the circle; a slide along the rail's edge; the Sound button where there is no touch.
    ('discover-prompt', '/discover', True, 'video-prompt'),
    ('discover-circle-volume', '/discover', True, 'video-circle-volume'),
    ('discover-more-answered', '/discover', True, 'video-more-answered'),
    # Report on a video (owner, 2026-12-11): who first (the creator or somebody else), the creator filled in, and
    # somebody not taking part pointed to Report someone in Safety.
    ('discover-report-who', '/discover', True, 'video-report-who'),
    ('discover-report-creator', '/discover', True, 'video-report-creator'),
    ('discover-report-elsewhere', '/discover', True, 'video-report-elsewhere'),
    ('discover-locked', '/discover', True, 'video-locked'),
    ('discover-download', '/discover', True, 'video-download'),
    ('discover-downloads', '/discover', True, 'video-downloads'),
    ('discover-post', '/discover/post', True, None),
    # ＋ Create as a camera (owner, 2026-12-09): opened from ＋ over Discover; a fake camera in the checks' browser.
    ('create-yuhshi', '/discover', True, 'create-yuhshi'),
    # Writing a text YuhYarn from Yarn mode, short and at the 500-character limit, and its post screen.
    ('create-text', '/discover', True, 'create-text'),
    ('create-text-long', '/discover', True, 'create-text-long'),
    ('create-text-post', '/discover', True, 'create-text-post'),
    # An @name that can't be used (nobody keeps up either way): said under the box, Next waits.
    ('create-text-mention', '/discover', True, 'create-text-mention'),
    ('create-yuhshi-add-topic', '/discover', True, 'create-yuhshi-add-topic'),
    ('create-glint', '/discover', True, 'create-glint'),
    ('create-glint-labels', '/discover', True, 'create-glint-labels'),
    ('create-recording', '/discover', True, 'create-recording'),
    ('create-clips', '/discover', True, 'create-clips'),
    ('create-countdown', '/discover', True, 'create-countdown'),
    ('create-idea', '/discover', True, 'create-idea'),
    ('create-offline', '/discover', True, 'create-offline'),
    ('create-low-space', '/discover', True, 'create-low-space'),
    ('create-ready', '/discover', True, 'create-ready'),
    ('create-ready-hashtag-notice', '/discover', True, 'create-ready-hashtag-notice'),
    ('create-lesson', '/discover', True, 'create-lesson'),
    ('create-live', '/discover', True, 'create-live'),
    ('create-live-audience', '/discover', True, 'create-live-audience'),
    ('create-live-offline', '/discover', True, 'create-live-offline'),
    ('create-live-people', '/discover', True, 'create-live-people'),
    ('create-live-now', '/discover', True, 'create-live-now'),
    ('create-live-now-direct', '/discover', True, 'create-live-now-direct'),
    # The YuhHop call runs inside ＋ (owner, 2026-12-10), with Keep up once both are ready.
    ('create-live-now-call', '/discover', True, 'create-live-now-call'),
    ('create-live-now-keep-up', '/discover', True, 'create-live-now-keep-up'),
    ('create-live-now-choices', '/discover', True, 'create-live-now-choices'),
    # Keyboard (owner, 2026-12-10): with Search languages focused and the keyboard open, the field stays in view above it.
    ('create-live-now-keyboard', '/discover', True, 'create-live-now-keyboard'),
    ('create-live-now-nogender', '/discover', True, 'create-live-now-nogender'),
    ('now-confirm', '/now', True, 'now-confirm'),
    ('create-live-now-age', '/discover', True, 'create-live-now-age'),
    ('create-live-now-closed', '/discover', True, 'create-live-now-closed'),
    ('create-live-pub', '/discover', True, 'create-live-pub'),
    ('create-upload', '/discover', True, 'create-upload'),
    ('create-upload-multi', '/discover', True, 'create-upload-multi'),
    ('create-upload-steps', '/discover', True, 'create-upload-steps'),
    ('create-upload-too-long', '/discover', True, 'create-upload-too-long'),
    ('create-camera-off', '/discover', True, 'create-camera-off'),
    ('create-more', '/discover', True, 'create-more'),
    ('create-sound', '/discover', True, 'create-sound'),
    # Next on one uploaded video opens the editor over the camera, never hidden behind it.
    ('create-upload-edit', '/discover', True, 'create-upload-edit'),
    ('discover-post-chosen', '/discover/post', True, 'post-chosen'),
    ('discover-post-except', '/discover/post', True, 'post-except'),
    ('discover-post-default', '/discover/post', True, 'post-default'),
    ('discover-post-music', '/discover/post', True, 'post-music'),
    ('discover-post-captions', '/discover/post', True, 'post-captions'),
    ('discover-post-saveable', '/discover/post', True, 'post-saveable'),
    ('discover-post-light', '/discover/post', True, 'post-light'),
    ('discover-mine-save', '/discover/mine', True, 'mine-save'),
    ('discover-mine-manage', '/discover/mine', True, 'mine-manage'),
    ('discover-mine-share', '/discover/mine', True, 'mine-share'),
    ('discover-mine-shared', '/discover/mine', True, 'mine-shared'),
    ('discover-post-caption-start', '/discover/post', True, 'post-caption-start'),
    # YuhStudio (NEW UPDATE, 2026-12-18): the thumbnail's suggested moments, and changing it later from Your videos.
    ('discover-post-thumbnail', '/discover/post', True, 'post-thumbnail'),
    # A YuhYarn's own choices before it is posted: who can reply, and the Ask sticker.
    ('discover-post-yarn', '/discover/post', True, 'post-yarn'),
    ('discover-post-yarn-who', '/discover/post', True, 'post-yarn-who'),
    ('discover-post-yarn-ask', '/discover/post', True, 'post-yarn-ask'),
    ('discover-mine-thumbnail', '/discover/mine', True, 'mine-thumbnail'),
    ('discover-captions', '/discover', True, 'video-captions'),
    # The title line over the video and its details (owner, 2026-12-11): YuhLike, YuhViews, YuhComment, YuhDate (words and a
    # mineral for everyone, the strongest levels on V1 so the longest words and the glow are checked), the full description.
    ('discover-title', '/discover', True, 'video-title'),
    ('discover-details', '/discover', True, 'video-details'),
    # Keep up tapped (owner, 2026-12-17): the button changes to a quiet Keeping up, like YouTube's Subscribed.
    ('discover-details-keeping', '/discover', True, 'video-details-keeping'),
    ('discover-details-end', '/discover', True, 'video-details-end'),
    # Keep up settings (RATING, rule 40): the line after a new Keep up, the shared sheet behind "Keeping up", My choice.
    ('discover-keepup-sheet', '/discover', True, 'keepup-sheet'),
    ('discover-keepup-choice', '/discover', True, 'keepup-choice'),
    ('keepups-settings', '/keepups', True, 'keepup-paused'),
    # RATING (rule 39): the shared "Translated from French · See original · Rate" line and its rating sheet.
    ('discover-translated', '/discover', True, 'translated-line'),
    ('discover-translation-sheet', '/discover', True, 'translation-sheet'),
    ('discover-translation-low', '/discover', True, 'translation-low'),
    ('discover-translation-both', '/discover', True, 'translation-both'),
    # RATING, the rest: tap a word with its culture note, Improved on the line, My phrases, your own words.
    ('discover-translation-word', '/discover', True, 'translation-word'),
    ('discover-translation-improved', '/discover', True, 'translation-improved'),
    ('phrasebook-mine', '/phrasebook', True, None),
    ('phrasebook-empty', '/phrasebook', True, 'phrases-empty'),
    ('language-your-words', '/settings/language', True, 'your-words'),
    ('discover-caption-language', '/discover', True, 'video-caption-language'),
    ('discover-caption-language-open', '/discover', True, 'video-caption-language-open'),
    ('discover-mine-captions', '/discover/mine', True, 'mine-captions'),
    ('discover-mine-caption-keys', '/discover/mine', True, 'mine-caption-keys'),
    ('discover-mine-words', '/discover/mine', True, 'mine-words'),
    ('discover-mine-versions', '/discover/mine', True, 'mine-versions'),
    ('discover-mine-translations', '/discover/mine', True, 'mine-translations'),
    ('discover-mine-choose', '/discover/mine', True, 'mine-choose'),
    ('discover-mine-bulk', '/discover/mine', True, 'mine-bulk'),
    ('discover-mine', '/discover/mine', True, None),
    ('discover-mine-end', '/discover/mine', True, 'scroll-end'),
    ('settings-video', '/settings/video', True, None),
    ('settings-video-end', '/settings/video', True, 'scroll-end'),
    # Stopping Keep up waits for Undo (owner, 2026-12-17).
    ('settings-video-keep-undo', '/settings/video', True, 'keep-undo'),
    ('yuhshi', '/yuhshi', True, None),
    ('yuhshi-end', '/yuhshi', True, 'scroll-end'),
    ('yuhshi-turn', '/yuhshi', True, 'turn-empty'),
    ('turns-typing', '/yuhshi', True, 'turns-typing'),
    ('yuhshi-turn-fix', '/yuhshi', True, 'turn-fix'),
    ('yuhshi-turn-remove', '/yuhshi', True, 'turn-remove'),
    ('now', '/now', True, 'now'),
    ('now-free', '/now', True, 'now-free'),
    ('now-age', '/now', True, 'now-age'),
    ('now-finding', '/now', True, 'now-finding'),
    ('now-call', '/now', True, 'now-call'),
    # YuhCheck (MVP2 6.6, owner 2026-12-16): the pill at 2 minutes (the preview runs call time 20 times faster), its
    # choices after No, and a topic card; never over Leave, Report, Block, Mic, Camera or Sound.
    ('now-yuhcheck', '/now', True, 'now-yuhcheck'),
    ('now-yuhcheck-choices', '/now', True, 'now-yuhcheck-choices'),
    ('now-yuhcheck-topic', '/now', True, 'now-yuhcheck-topic'),
    # YuhGo (owner 2026-12-08, MVP2; "YuhGo first", 2026-12-16): choosing the person, ringing, the call, a break, the
    # other's break, Free video used up, nobody to call, and a call coming in.
    ('go-people', '/discover', True, 'go-people'),
    ('go-nobody', '/discover', True, 'go-nobody'),
    ('go-ringing', '/discover', True, 'go-ringing'),
    ('go-call', '/discover', True, 'go-call'),
    ('go-break', '/discover', True, 'go-break'),
    ('go-they-break', '/discover', True, 'go-they-break'),
    ('go-video-used', '/discover', True, 'go-video-used'),
    ('go-wrap', '/discover', True, 'go-wrap'),
    ('go-incoming', '/discover', True, 'go-incoming'),
    # A weak connection: both told first (a countdown), then sound only; Video again for the side that was weak.
    ('go-weak-soon', '/discover', True, 'go-weak-soon'),
    ('go-weak-on', '/discover', True, 'go-weak-on'),
    ('go-weak-them', '/discover', True, 'go-weak-them'),
    # G-YuhGo (owner 2026-12-16: "Own LiveKit server (Recommended)"): choosing people, ringing, the call in Grid and
    # Overlay, a full room of 10, one person's sheet, Report, and a group call coming in.
    ('group-people', '/discover', True, 'group-people'),
    ('group-ringing', '/discover', True, 'group-ringing'),
    ('group-call', '/discover', True, 'group-call'),
    ('group-overlay', '/discover', True, 'group-overlay'),
    ('group-ten', '/discover', True, 'group-ten'),
    ('group-person', '/discover', True, 'group-person'),
    ('group-report', '/discover', True, 'group-report'),
    ('group-incoming', '/discover', True, 'group-incoming'),
    # Send YuhGift in G-YuhGo: the room with the split said first, one person, and the moment everyone sees.
    ('group-gift', '/discover', True, 'group-gift'),
    ('group-gift-person', '/discover', True, 'group-gift-person'),
    ('group-gift-moment', '/discover', True, 'group-gift-moment'),
    # YuhEvents (MVP2; owner 2026-12-16: "Event room", "Free events first", "Any adult, 100; Extras 1,000"): the list,
    # nothing yet, an event you're going to, one you host, the host form, and the room as audience, host, invited and
    # with the raised hands open.
    # YuhSpace part 1 (MVP2 5.5; owner 2026-12-16): the list and nothing yet, a visitor and the rules to agree to, the
    # section drop-down, and Home, Feed (with the docked bar), Discussions, a discussion, Members, About, Membership,
    # Moderation, Settings and the create form.
    ('spaces-list', '/world/spaces', True, 'spaces-list'),
    ('spaces-empty', '/world/spaces', True, 'spaces-empty'),
    ('space-visitor', '/world/spaces', True, 'space-visitor'),
    ('space-join-rules', '/world/spaces', True, 'space-join-rules'),
    ('space-sections', '/world/spaces', True, 'space-sections'),
    ('space-home', '/world/spaces', True, 'space-home'),
    ('space-feed', '/world/spaces', True, 'space-feed'),
    ('space-discussions', '/world/spaces', True, 'space-discussions'),
    ('space-thread', '/world/spaces', True, 'space-thread'),
    ('space-chat', '/world/spaces', True, 'space-chat'),
    ('space-chat-manage', '/world/spaces', True, 'space-chat-manage'),
    ('chat-panel', '/world/spaces', True, 'chat-panel'),
    ('space-rooms', '/world/spaces', True, 'space-rooms'),
    ('space-room-host', '/world/spaces', True, 'space-room-host'),
    ('space-room-listener', '/world/spaces', True, 'space-room-listener'),
    ('space-members', '/world/spaces', True, 'space-members'),
    ('space-about', '/world/spaces', True, 'space-about'),
    ('space-membership', '/world/spaces', True, 'space-membership'),
    ('space-moderation', '/world/spaces', True, 'space-moderation'),
    ('space-settings', '/world/spaces', True, 'space-settings'),
    ('space-new', '/world/spaces', True, 'space-new'),
    ('events-list', '/world/events', True, 'events-list'),
    ('events-empty', '/world/events', True, 'events-empty'),
    ('event-page', '/world/events', True, 'event-page'),
    ('event-page-host', '/world/events', True, 'event-page-host'),
    ('event-host-form', '/world/events', True, 'event-host-form'),
    ('event-room-audience', '/world/events', True, 'event-room-audience'),
    ('event-room-host', '/world/events', True, 'event-room-host'),
    ('event-room-invited', '/world/events', True, 'event-room-invited'),
    ('event-hands', '/world/events', True, 'event-hands'),
    # YuhPub (rule 48): watching from Keep ups, asked on screen, and hosting (numbers only for the host).
    ('pub-replays', '/profile/replays', True, 'pub-replays'),
    ('pub-replays-empty', '/profile/replays', True, 'pub-replays-empty'),
    ('pub-replay-open', '/profile/replays', True, 'pub-replay-open'),
    ('pub-viewer', '/keepups', True, 'pub-viewer'),
    ('pub-invited', '/keepups', True, 'pub-invited'),
    ('pub-host', '/keepups', True, 'pub-host'),
    ('pub-people', '/keepups', True, 'pub-people'),
    ('now-call-ready', '/now', True, 'now-call-ready'),
    # The floating player (owner, 2026-12-23): a call keeps going in the window, with Mute, Leave and the time.
    ('float-call', '/now', True, 'now-call-ready'),
    # A Live in the window: a viewer has the time and Leave, and no Mute (they send no sound).
    ('float-live', '/keepups', True, 'pub-viewer'),
    # Live captions (registers/calls.v1.json liveCaptions): their words over the call, above the tools.
    ('now-call-captions', '/now', True, 'now-call-captions'),
    ('now-report', '/now', True, 'now-report'),
    ('now-phrases', '/now', True, 'now-phrases'),
    ('notifications', '/notifications', True, None),
    ('notifications-empty', '/notifications', True, 'home-new'),
    ('notifications-thread', '/notifications', True, 'note-thread'),
    ('notification-settings', '/settings/notifications', True, None),
    # YuhFeedback (B26, LOCKED): the sheet's two parts, and your own list with its statuses.
    ('feedback-mine', '/settings/feedback', True, None),
    ('feedback-sheet', '/settings/feedback', True, 'feedback-sheet'),
    ('feedback-rate', '/settings/feedback', True, 'feedback-rate'),
    ('feedback-broken', '/market', True, 'feedback-broken'),
    ('yuhshi-video', '/yuhshi', True, 'video-added'),
    ('yuhshi-attach', '/yuhshi', True, 'turn-attach'),
    ('yuhshi-cards', '/yuhshi', True, 'turn-cards'),
    ('yuhshi-card-chosen', '/yuhshi', True, 'turn-card-chosen'),
    ('yuhshi-video-save', '/yuhshi', True, 'video-save'),
    ('video-editor', '/yuhshi', True, 'video-editor'),
    ('video-editor-cant', '/yuhshi', True, 'video-cant'),
    ('video-editor-parts', '/yuhshi', True, 'video-editor-parts'),
    ('video-editor-trim-zoomed', '/yuhshi', True, 'video-editor-trim-zoomed'),
    ('video-editor-speed', '/yuhshi', True, 'video-editor-speed'),
    ('video-editor-filters', '/yuhshi', True, 'video-editor-filters'),
    ('video-editor-text', '/yuhshi', True, 'video-editor-text'),
    ('video-editor-sound', '/yuhshi', True, 'video-editor-sound'),
    ('video-editor-joined', '/yuhshi', True, 'video-editor-joined'),
    ('video-editor-crop', '/yuhshi', True, 'video-editor-crop'),
    ('video-editor-cropped', '/yuhshi', True, 'video-editor-cropped'),
    ('video-editor-turned', '/yuhshi', True, 'video-editor-turned'),
    ('video-editor-library', '/yuhshi', True, 'video-editor-library'),
    ('video-editor-sound-added', '/yuhshi', True, 'video-editor-sound-added'),
    ('video-editor-sound-check', '/yuhshi', True, 'video-editor-sound-check'),
    ('video-editor-sound-check-fixed', '/yuhshi', True, 'video-editor-sound-check-fixed'),
    ('video-editor-muted', '/yuhshi', True, 'video-editor-muted'),
    ('video-editor-enhanced', '/yuhshi', True, 'video-editor-enhanced'),
    ('video-editor-hdr', '/yuhshi', True, 'video-editor-hdr'),
    ('yuhshi-country', '/yuhshi', True, 'no-country'),
    ('yuhshi-feedback', '/yuhshi', True, 'feedback'),
    # Report from a YuhShi names the other person and asks nothing (owner, 2026-12-11).
    ('yuhshi-feedback-report', '/yuhshi', True, 'feedback-report'),
    ('yuhshi-languages', '/yuhshi', True, 'languages'),
    # All 122 to add from, in one drop-down with search (owner, 2026-12-10).
    ('yuhshi-languages-add', '/yuhshi', True, 'languages-add'),
    ('passport', '/world', True, None),
    # The passport itself: one row per country, each way it was stamped (a YuhShi, a YuhHop or a YuhGo call).
    ('passport-stamps', '/world/passport', True, None),
    ('jump-none', '/settings', True, 'jump-none'),
    # menu-order: a request in plain words opens the right place, the matching letters in bold.
    ('jump-request', '/settings', True, 'jump-request'),
    ('age-choose', '/settings/age-check', True, None),
    ('age-choose-first', '/settings/age-check', True, 'age-start'),
    ('age-waiting', '/settings/age-check', True, 'age-on-device'),
    ('age-not-passed', '/settings/age-check#check=agc_1', True, 'age-not-passed'),
    ('age-done', '/settings/age-check', True, 'age-done'),
    ('age-offline', '/settings/age-check', True, 'offline'),
    ('picture', '/profile/picture', True, None),
    ('picture-photo-held', '/profile/picture', True, 'photo-held'),
    ('picture-initials', '/profile/picture', True, 'initials'),
    ('picture-offline', '/profile/picture', True, 'offline'),
    ('avatar-maker', '/profile/avatar', True, None),
    ('avatar-maker-end', '/profile/avatar', True, 'scroll-end'),
    ('cover', '/profile/cover', True, None),
    ('cover-none', '/profile/cover', True, 'cover-none'),
    ('cover-refused', '/profile/cover', True, 'cover-refused'),
    ('cover-end', '/profile/cover', True, 'scroll-end'),
    ('profile-cover-none', '/profile', True, 'cover-none'),
]

# The build sessions' own states (checks/lanes), so this file never changes for them.
for lane in LANES:
    STATES += lane.STATES

CHECK = r"""
() => {
  const problems = [];
  const doc = document.scrollingElement;
  if (doc.scrollWidth > doc.clientWidth + 1) {
    let widest = null;
    for (const el of document.querySelectorAll('#root *')) { const r = el.getBoundingClientRect(); if (r.right > doc.clientWidth + 1 && (!widest || r.width < widest.w)) widest = { w: r.width, t: (el.getAttribute('data-testid') || el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30) }; }
    problems.push('page scrolls sideways' + (widest ? ' (at ' + widest.t + ')' : ''));
  }
  for (const el of document.querySelectorAll('#root *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || el.closest('[aria-hidden="true"]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // A swipeable row (tools, filters, tabs: owner, 2026-12-09) runs past the edge on purpose; it scrolls inside itself.
    if (el.closest('[data-part="scroll-row"]')) continue;
    // Fully off screen on purpose (a skip link until it gets focus) is fine; partly off screen is not.
    const parked = r.right <= 0 || r.left >= window.innerWidth;
    if (!parked && (r.right > window.innerWidth + 1 || r.left < -1)) {
      if (el.children.length === 0 && el.textContent.trim()) problems.push('outside the screen: ' + el.textContent.trim().slice(0, 40));
    }
    // Squeezed: words broken into one or two letters per line because their box is too narrow.
    if (el.children.length === 0 && el.textContent.trim().length > 3 && r.width < parseFloat(cs.fontSize) * 1.6 && r.height > parseFloat(cs.fontSize) * 2.5) problems.push('squeezed: ' + el.textContent.trim().slice(0, 30));
    // Screen-reader-only text (clipped to 1 px on purpose) is not a layout problem.
    const srOnly = r.width <= 1 || r.height <= 1 || cs.clip.startsWith('rect') || cs.clipPath === 'inset(50%)';
    if (!srOnly && el.children.length === 0 && el.textContent.trim() && (cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis')) {
      // Real clipping hides at least part of a letter: more than 4 px, not a line-height rounding.
      // Words stopped at four lines with Read more under them (YuhComments, owner 2026-12-17) are clamped on purpose.
      // A link card's words are the page's own, stopped with … like Facebook's (registers/link-previews.v1.json).
      if (!el.closest('[data-part="read-more"]') && !el.closest('[data-part="link-preview"]') && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 4)) problems.push('cut off: ' + el.textContent.trim().slice(0, 40));
    }
  }
  // Words broken mid-word: a word longer than three letters drawn on two lines.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const el = node.parentElement;
    if (!el || el.closest('[aria-hidden="true"]') || el.getClientRects().length === 0 || el.closest('details:not([open]) > :not(summary)') || getComputedStyle(el).visibility === 'hidden') continue;
    // Punctuation is not part of a word, the Arabic comma and the direction marks round a name included (Firefox may put
    // a comma after a Latin name in Arabic on the next line, as it does after any word). A soft hyphen is a place where a
    // very long name may be divided, with a hyphen drawn.
    const re = /[^\s·/@.,،()\-_\u00AD\u200B\u2060\u2066-\u2069]{4,}/g;
    let m;
    while ((m = re.exec(node.textContent))) {
      const range = document.createRange();
      range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
      // On two lines, not only measured apart: in Firefox the Arabic and the Latin letters of one word (وYuhGlints) have
      // tops a pixel or two from each other on the same line. A real second line starts at least half a letter lower.
      let bits = [...range.getClientRects()].filter((q) => q.width > 0);
      // The hyphen drawn at the end of the line above belongs to a soft hyphen, not to this part of the word.
      if (bits.length > 1 && node.textContent[m.index - 1] === '\u00AD' && bits[0].width < bits[0].height / 2) bits = bits.slice(1);
      const high = Math.min(...bits.map((q) => q.top)), low = Math.max(...bits.map((q) => q.top));
      // On a 180 px wide view a pretend language's longest words can't fit any line, as a long German word can't: it may turn there.
      if (innerWidth <= 200 && /^(en-X[AB]|ar-XB)$/.test(localStorage.getItem('yuh_lang') ?? '') && m[0].length >= 9) continue;
      // Nor does any screen this narrow owe a line to a made-up word of 19 letters or more.
      if (innerWidth < 480 && /^(en-X[AB]|ar-XB)$/.test(localStorage.getItem('yuh_lang') ?? '') && m[0].length >= 19) continue;
      if (bits.length > 1 && low - high > Math.min(...bits.map((q) => q.height)) / 2) problems.push('word broken: ' + m[0].slice(0, 30) + ' ' + bits.map((q) => `${Math.round(q.left)},${Math.round(q.top)} ${Math.round(q.width)}x${Math.round(q.height)}`).join(' | '));
    }
  }
  // A writing bar is never cut (owner's screenshot, 2026-12-23: the box cut at the top of its sheet): nothing that
  // clips above it may start below its top.
  for (const bar of document.querySelectorAll('[data-part="composer"]')) {
    const b = bar.getBoundingClientRect();
    if (!b.height) continue;
    for (let n = bar.parentElement; n; n = n.parentElement) {
      const o = getComputedStyle(n);
      // In a page that scrolls, a bar scrolled out of sight is not cut; the box being typed in must still show whole.
      if (/auto|scroll/.test(o.overflowY)) {
        const f = bar.contains(document.activeElement) && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName) ? document.activeElement.getBoundingClientRect() : null;
        if (f && n.getBoundingClientRect().top > f.top + 1) problems.push('the box being typed in is cut at the top by ' + Math.round(n.getBoundingClientRect().top - f.top) + ' px');
        break;
      }
      if ((o.overflowY !== 'visible' || o.overflowX !== 'visible') && n.getBoundingClientRect().top > b.top + 1) { problems.push('the writing bar is cut at the top by ' + (n.dataset.testid || n.dataset.part || n.tagName) + ' (' + Math.round(n.getBoundingClientRect().top - b.top) + ' px)'); break; }
    }
  }
  // An open panel (emoji, stickers, GIFs) shows whole on the screen: never pushed off its foot.
  for (const el of document.querySelectorAll('[data-part="composer-panel"]')) {
    const b = el.getBoundingClientRect();
    if (b.height && !el.closest('[data-part="scroll-row"]') && b.bottom > window.innerHeight + 1) {
      let scrolls = false; for (let n = el.parentElement; n; n = n.parentElement) if (/auto|scroll/.test(getComputedStyle(n).overflowY)) scrolls = true;
      if (!scrolls) problems.push('the writing panel runs off the bottom of the screen by ' + Math.round(b.bottom - window.innerHeight) + ' px');
    }
  }
  // Nothing may cover the tab bar: the middle of every tab must belong to the tab bar.
  // Quick hide covers everything on purpose, the tab bar included, and so does an open modal dialog ("Confirm it's you").
  for (const tab of document.querySelector('[data-testid="neutral-screen"], [role="dialog"][aria-modal="true"]') ? [] : document.querySelectorAll('[data-testid="tab-bar"] [role="tab"]')) {
    const q = tab.getBoundingClientRect();
    const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
    if (hit && !hit.closest('[data-testid="tab-bar"]')) problems.push('covers the tab bar: ' + (hit.textContent || hit.tagName).trim().slice(0, 30));
  }
  // One standard sheet height, YouTube's (owner, 2026-12-11: "none goes above that height"): no sheet or pop-up panel
  // reaches above the line under a full-width 16:9 video (upright) or a third of the way down (sideways, computers),
  // unless the room under the line is shorter than parts.sheet.minHeight (a keyboard sideways). Side panels sit beside
  // the video instead.
  {
    const W = window.innerWidth, H = window.innerHeight;
    const line = W < H ? W * 9 / 16 : H / 3;
    for (const el of document.querySelectorAll('[data-part="sheet"]')) {
      const q = el.getBoundingClientRect();
      // YuhComments under the pushed-up video (owner, 2026-12-17, YouTube) start where the video ends, never higher than
      // its smallest share (14%, with the emoji and sticker panel open).
      const at = Number(el.getAttribute('data-top-line'));
      if (at) {
        // As everywhere, a sheet squeezed by the keyboard may keep its smallest height (parts.sheet.minHeight) to show the field.
        if (q.height && (at < H * 0.14 - 2 || q.top < at - 2) && q.height > 240 + 2) problems.push('sheet above the pushed-up video: ' + (el.getAttribute('aria-label') || 'sheet').slice(0, 30) + ` (top ${Math.round(q.top)}, line ${at}, height ${Math.round(q.height)}, screen ${H})`);
        continue;
      }
      if (q.height && q.top < line - 2 && q.height > 240 + 2) problems.push('sheet above the standard height: ' + (el.getAttribute('aria-label') || 'sheet').slice(0, 30));
      // It opens over the whole app and covers the bottom bar, like Facebook's (owner, 2026-12-11), down to the
      // keyboard while one is up or expected (rule "keyboard": the room it is in ends where the keyboard starts).
      const room = el.closest('[data-part="keyboard-room"]');
      const kb = room ? parseFloat(getComputedStyle(room).paddingBottom) || 0 : 0;
      if (q.height && q.bottom < H - kb - 2) problems.push('sheet leaves the bottom bar showing: ' + (el.getAttribute('aria-label') || 'sheet').slice(0, 30));
    }
    // A centred pop-up ("Confirm it's you") is never taller than a sheet may be.
    for (const el of document.querySelectorAll('[data-testid="confirm-sheet"]')) {
      const q = el.getBoundingClientRect();
      if (q.height > Math.max(H - line, 240) + 2) problems.push('pop-up taller than the standard height');
    }
  }
  // Proportion, not only breakage (owner, 2026-12-02): the top bar is one row, and in the compact layout
  // (below 360 CSS px: small phones, browser zoom, very large text) cards keep at least 88% of the width.
  const title = [...document.querySelectorAll('[data-testid="screen-title"]')].find((e) => e.getBoundingClientRect().height > 0);
  // Only what shows: a screen kept behind another tab has a hidden top bar with no height (M5, 2026-12-24).
  const ends = [...document.querySelectorAll('[data-testid="sync-pill"], [data-testid="quick-hide"]')].filter((e) => e.getBoundingClientRect().height > 0);
  if (title && ends.length) {
    const t = title.getBoundingClientRect();
    for (const e of ends) { const q = e.getBoundingClientRect(); if (q.height && q.top >= t.bottom - 2) problems.push('top bar: status dropped under the title'); }
    const mids = ends.map((e) => { const q = e.getBoundingClientRect(); return q.top + q.height / 2; });
    if (mids.length > 1 && Math.max(...mids) - Math.min(...mids) > 4) problems.push('top bar: status and Quick hide not on one line');
  }
  // The staff console and the public site mark their top bars (data-part="top-bar"): the controls stay on one row,
  // and only the title (data-part="top-bar-title") may take a row of its own below them in the compact layout.
  for (const bar of document.querySelectorAll('[data-part="top-bar"]')) {
    const kids = [...bar.children].filter((e) => { const q = e.getBoundingClientRect(); return q.width && q.height; });
    const titleEl = kids.find((e) => e.matches('[data-part="top-bar-title"]'));
    const rects = kids.filter((e) => e !== titleEl).map((e) => e.getBoundingClientRect());
    const mids = rects.map((q) => q.top + q.height / 2);
    if (mids.length > 1 && Math.max(...mids) - Math.min(...mids) > 4) problems.push('top bar on two rows');
    if (titleEl) { const t = titleEl.getBoundingClientRect(); if (rects.some((q) => q.top >= t.bottom - 2)) problems.push('top bar: a control dropped under the title'); }
  }
  if (window.innerWidth < 360) {
    // Cards are marked by @yuhshi/ui (data-part="card"); fields and buttons inside a card are naturally narrower.
    for (const el of document.querySelectorAll('[data-part="card"]')) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const boxed = r.width > 0;
      if (boxed && r.width > window.innerWidth * 0.5 && r.width < window.innerWidth * 0.88 && !el.closest('[data-testid="tab-bar"]')) problems.push('card too narrow for compact layout: ' + Math.round(r.width / window.innerWidth * 100) + '% of the width');
      if (boxed && r.width > window.innerWidth * 0.5) {
        const inside = r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        if (inside < window.innerWidth * 0.8 && parseFloat(cs.paddingLeft) > 8) problems.push('card padding too wide for compact layout');
      }
    }
  }
  return [...new Set(problems)].slice(0, 10);
}
"""


SHEET_STATE = """(v) => {
  const q = (id) => document.querySelector(`[data-testid="${id}"]`);
  const box = q(`comment-words-${v}`);
  const field = box && (box.matches('input,textarea') ? box : box.querySelector('input,textarea'));
  const send = q(`comment-send-${v}`);
  const sheet = q('sheet-talk');
  const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height)]; };
  return JSON.stringify({
    words: field ? field.value : null, active: document.activeElement && (document.activeElement.getAttribute('data-testid') || document.activeElement.tagName),
    sendDisabled: send ? send.getAttribute('aria-disabled') : null, tabBar: !!q('tab-bar'), sheet: r(sheet), list: r(q(`comments-${v}`)), view: window.innerHeight,
    text: sheet ? sheet.innerText.replace(/\\s+/g, ' ').slice(0, 400) : null,
  });
}"""


PICKER_STATE = """() => {
  const r = (id) => { const e = document.querySelector(`[data-testid="${id}"]`); if (!e) return null; const q = e.getBoundingClientRect(); return [Math.round(q.top), Math.round(q.height), Math.round(q.width), getComputedStyle(e).display]; };
  return JSON.stringify({ panel: r('comment-panel-vid_V1'), picker: r('comment-picker-vid_V1'), grid: r('comment-picker-vid_V1-grid'), tools: r('comment-attach-vid_V1'), box: r('comment-words-vid_V1'), view: [innerWidth, innerHeight], active: document.activeElement && document.activeElement.getAttribute('data-testid') });
}"""


def open_details(page):
    """The title over a video opens in place first when words are left out ("… more"), then the details."""
    title = page.get_by_test_id('video-title').first
    title.click()
    try:
        page.get_by_test_id('sheet-details').wait_for(timeout=1500)
    except Exception:
        title.click()


YARN_SETUPS = ('strip-person', 'strip-text', 'strip-text-long', 'yarn-wide', 'yarn-held', 'yarn-more', 'yarn-comments', 'yarn-end', 'yarn-up-next', 'yarn-hop', 'strip-rings')


SHEETS_STILL = '''() => new Promise((done) => {
  const where = () => [...document.querySelectorAll('[data-part="sheet"]')].map((e) => { const q = e.getBoundingClientRect(); return [q.top, q.height].map(Math.round).join() }).join(';');
  if (!where()) return done();
  let last = where(), still = 0, left = 40;
  const t = setInterval(() => { const now = where(); still = now === last ? still + 1 : 0; last = now; if (still >= 6 || !--left) { clearInterval(t); done(); } }, 50);
})'''


def settled(page, test_id):
    """Waits until something has stopped moving before it is tapped: a writing bar rises onto the keyboard's place over
    about 200 ms (rule 35), and a tap on a slow machine could land beside it."""
    page.get_by_test_id(test_id).first.wait_for()
    last, still = None, 0
    for _ in range(100):
        box = page.get_by_test_id(test_id).first.bounding_box()
        still = still + 1 if box and box == last else 0
        # Longer than the writing bar's own second look at whether it fits (parts.composer.fitCheckMs plus motion.maxShift,
        # 330 ms): pressed before that, a bar on a very short screen could move under the finger (WebKit, 2026-12-24).
        if still >= 7:
            return
        last = box
        page.wait_for_timeout(60)
    raise AssertionError(f'{test_id} never stopped moving')


# Where the run is, so a step that stops says which state and size it was in and what the page last said (rule 32).
NOW = {}
# What this run has checked, and which states the browser's own page process died in (headless WebKit, now and then, while a
# video starts). Such a state is looked at again in a new browser and the run goes on from there; one it dies in three times,
# or more than six in one run, fails: then it is not the browser's own mishap.
DONE = set()
# Firefox says so when a page is left while its letters are still coming (NS_BINDING_ABORTED): the leaving, not a fault.
# Letters that really can't be had come with another number.
LEFT_EARLY = re.compile(r'downloadable font: download failed .*status=2152398850')
REPORT = []
CRASHED = []


def close_blocked(page):
    """Closes YuhShi's card about the camera as a person would. It may be gone by itself between being seen and the tap."""
    with contextlib.suppress(Exception):
        page.get_by_test_id('permission-blocked-close').click(timeout=2000)



@contextlib.contextmanager
def stop_note():
    """A step that stops is pictured and its words printed while the browser is still open: after the browser has
    closed there is no page left to look at, and the stop stays a mystery (rule 32)."""
    try:
        yield
    except Exception:
        if NOW:
            print(f"L20 stopped in: {NOW['name']} {NOW['width']} {NOW['scheme']} {NOW['lang']} x{NOW['zoom']}; console: {NOW['recent']}; errors: {NOW['errors'][-5:]}", flush=True)
            try:
                os.makedirs(OUT, exist_ok=True)
                NOW['page'].screenshot(path=os.path.join(OUT, f"stopped-{NOW['name']}-{NOW['width']}-{NOW['scheme']}-{NOW['lang']}-x{NOW['zoom']}.png"))
                print('L20 page text:', NOW['page'].evaluate("() => document.body.innerText.slice(0, 1200)"), flush=True)
                print('L20 page marks:', NOW['page'].evaluate("() => [...document.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid')).slice(0, 80).join(' ')"), flush=True)
                print('L20 page end:', NOW['page'].evaluate("() => [...document.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid')).slice(-50).join(' ') + ' | in the fields: ' + JSON.stringify([...document.querySelectorAll('input, textarea')].map((e) => [e.getAttribute('data-testid'), e.value.slice(0, 60)])) + ' | focus: ' + (document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName)"), flush=True)
            except Exception as e:
                print('L20 could not picture the page:', e, flush=True)
        raise


def checks():
    httpd = serve()
    base = f'http://127.0.0.1:{httpd.server_address[1]}'
    report = REPORT
    with sync_playwright() as p, stop_note():
        # A fake camera and microphone (a moving test picture), allowed without asking, for the ＋ Create states.
        # Videos start with sound (owner, 2026-12-10): the states show a browser that allows it, as most do after the
        # first tap; the refusal before that tap ("Tap for sound") is its own state, 'video-sound-blocked'.
        # Every browser engine (owner, 2026-12-17: "work perfectly on all devices and browsers"): Chromium (Chrome, Edge,
        # Android, Samsung Internet), WebKit (Safari on iPhone, iPad and Mac) and Firefox, by L20_BROWSER.
        engine = os.environ.get('L20_BROWSER', 'chromium')
        if engine == 'webkit':
            browser = p.webkit.launch()
        elif engine == 'firefox':
            browser = p.firefox.launch(firefox_user_prefs={'media.navigator.streams.fake': True, 'media.navigator.permission.disabled': True, 'media.autoplay.default': 0})
        else:
            browser = p.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'])
        combos = []
        for width in (360, 390, 768, 1280):
            for scheme in ('light', 'dark'):
                combos.append((width, scheme, 'en', 1))
        for width in (360, 1280):
            combos.append((width, 'light', 'ar', 1))
            combos.append((width, 'dark', 'ar', 1))
        for width in (360, 390, 768):
            combos.append((width, 'light', 'en', 2))
        combos.append((390, 'light', 'ar', 2))
        if os.environ.get('L20_CI'):
            # CI: the most fragile sizes of every state; the full matrix runs before each screen PR.
            combos = [(360, 'light', 'en', 1), (360, 'light', 'en', 2), (390, 'dark', 'ar', 1), (768, 'light', 'en', 1), (1280, 'dark', 'en', 1)]
        # L20_LANG=long, tall, rtl or all: the pretend languages (packages/i18n/src/pseudo.ts) instead, so a screen is known to
        # hold before a real long, tall or right-to-left language is written.
        pretend = {'long': ['en-XA'], 'tall': ['en-XB'], 'rtl': ['ar-XB'], 'all': ['en-XA', 'en-XB', 'ar-XB']}.get(os.environ.get('L20_LANG', ''))
        if pretend:
            combos = [(width, scheme, code, zoom) for code in pretend for width, scheme, zoom in ((360, 'light', 1), (1280, 'dark', 1), (360, 'light', 2))]
        only = os.environ.get('L20_ONLY')
        if only:
            combos = [c for c in combos if any(f'{c[0]}-{c[1]}-{c[2]}-x{c[3]}'.find(o) >= 0 for o in only.split(','))]
        # L20_STATES takes name prefixes; with L20_EXACT=1 whole names only (to split a full run across processes).
        exact = os.environ.get('L20_EXACT') == '1'
        states = [st for st in STATES if not os.environ.get('L20_STATES') or any((st[0] == x) if exact else st[0].startswith(x) for x in os.environ['L20_STATES'].split(','))]
        # Firefox on GitHub's machines has no H.264 encoder, so YuhEdit says there that it can't edit and never opens. The
        # states inside it run in the other engines.
        if os.environ.get('L20_BROWSER') == 'firefox':
            inside_editor = ('m2-music', 'm2-music-added', 'm2-music-none', 'm2-day-video', 'draw-video', 'draw-video-blur', 'draw-template-video')
            states = [st for st in states if st[0] not in inside_editor]
        if pretend:
            # These look for words a person would type or read, which a pretend language has no meaning for.
            states = [st for st in states if st[3] not in ('similar-none', 'video-save', 'jump-dark', 'jump-request', 'search-country')]
        # L20_SHARD=i/n: this run checks every n-th state from i, so CI can share the states across n machines.
        shard = os.environ.get('L20_SHARD')
        if shard:
            i, n = (int(v) for v in shard.split('/'))
            states = states[i::n]
        for width, scheme, lang, zoom in combos:
            for name, path, signed, setup in states:
                if (name, width, scheme, lang, zoom) in DONE:
                    continue
                # 200% text is browser zoom: half as many CSS pixels across, drawn at twice the density.
                # Phones and tablets are touch devices (sheets swipe, no Close); 1280 px is a computer with a mouse (Close shows).
                ctx = browser.new_context(viewport={'width': width // zoom, 'height': 800 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce', has_touch=width < 1024)
                page = stays_for_fonts(ctx.new_page())
                # Say which state and size a browser crash happened in, so a crash is never a mystery (rule 32).
                recent = []
                page.on('console', lambda m, r=recent: (r.append(f'{m.type}: {m.text[:200]}'), r.__delitem__(slice(0, max(0, len(r) - 8)))))
                page.on('crash', lambda _p, n=name, w=width, sc=scheme, lg=lang, z=zoom, r=recent: (CRASHED.append((n, w, sc, lg, z)), print(f'L20 page crashed: {n} {w} {sc} {lg} x{z}; last console lines: {r}', flush=True)))
                errors = []
                # Safari's notice that it doesn't know interactive-widget (kept for Chrome on Android, rule 23) is the
                # browser's own note, not an error in the page.
                # A screen that can't be loaded is what notice-not-here is about; React says it caught that.
                page.on('console', lambda m, st=setup: errors.append(m.text) if m.type == 'error' and 'interactive-widget' not in m.text and not LEFT_EARLY.search(m.text) and not (st == 'notice-not-here' and ('Loading module' in m.text or 'Failed to load resource' in m.text)) else None)
                page.on('pageerror', lambda e: errors.append(str(e)))
                api = FakeApi(signed_in=bool(signed), security_fails=(signed == 'fail'), signup=(signed == 'signup'), security={'full': 'full', 'reminder': 'reminder'}.get(str(signed), 'some'), age='done' if (setup or '').startswith('create-') or ((setup or '').startswith('now') and setup != 'now-age') else {'age-done': 'done', 'age-not-passed': 'not-passed'}.get(setup or '', 'needed'), picture={'photo-held': 'photo-held', 'initials': 'initials', 'cover-none': 'cover-none', 'cover-refused': 'cover-refused', 'no-country': 'no-country', 'home-new': 'home-new', 'mine-spotlight': 'mine-spotlight', 'thread-new-reply': 'thread-new-reply'}.get(setup or '', 'avatar'))
                api.setup = setup
                page.route('**/v1/**', api.handle)
                page.add_init_script(f"localStorage.setItem('yuh_lang', '{lang}'); localStorage.setItem('yuh_country', '{'FR' if setup == 'country-FR' else 'NG'}');")
                # What the browser and this person already said about the camera and microphone (rule "permissions"): yes, so every
                # call and camera state opens as before; M1's own states look at the asking.
                # Which pictures are drawn on a canvas (Firefox gives their tracks no name of their own).
                page.add_init_script("(() => { const P = HTMLCanvasElement.prototype, was = P.captureStream; if (was) P.captureStream = function (...a) { const s = was.apply(this, a); s.getVideoTracks().forEach((t) => { t.yuhDrawn = true; }); return s; }; })();")
                page.add_init_script("window.__yuhPermissions = { camera: 'granted', microphone: 'granted', keep: 'granted', said: 'yes' };")
                # A browser without a camera (WebKit here; L20_NO_CAMERA=1 tries the same in Chromium): YuhShi's card about it opens
                # over a call, and is closed as a person would before the next tap. The states about that card look at it instead.
                if os.environ.get('L20_NO_CAMERA'):
                    page.add_init_script("navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'));")
                if not str(setup).startswith('m1-perm'):
                    page.add_locator_handler(page.get_by_test_id('permission-blocked'), lambda pg=page: close_blocked(pg), no_wait_after=True)
                if setup in ('mini-player', 'float-upright', 'float-buttons', 'float-large'):
                    # These states look at the in-app window; the computer window has its own state (float-desktop).
                    page.add_init_script("try { Object.defineProperty(window, 'documentPictureInPicture', { value: undefined, configurable: true }); } catch (e) {}")
                if setup != 'video-guide':
                    side = 'drops' if setup in ('drops',) + YARN_SETUPS else 'watch' if setup == 'watch-feed' else 'glints'
                    seen = ", lite: 'on'" if (setup or '').endswith('-lite') else ''
                    # Replay and play next is off in these checks (a video moving on by itself would change the screen under a
                    # check); its own state turns it on.
                    auto = '' if setup == 'still-watching' else ', autoNext: false'
                    page.add_init_script(f"localStorage.setItem('yuh_prefs', JSON.stringify({{ gestureGuideSeen: true, discoverSide: '{side}'{seen}{auto} }}));")
                else:
                    page.add_init_script("localStorage.setItem('yuh_prefs', JSON.stringify({ discoverSide: 'glints', autoNext: false }));")
                if setup == 'still-watching':
                    page.add_init_script("localStorage.setItem('yuh_still_after', 'now');")
                if setup == 'seed':
                    page.goto(base + '/signin')
                    page.evaluate(SEED_OUTBOX, [USER])
                if setup == 'offline':
                    ctx.set_offline(False)
                if setup == 'create-camera-off':
                    page.add_init_script("navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));")
                if setup == 'create-low-space':
                    page.add_init_script("navigator.storage.estimate = () => Promise.resolve({ quota: 30000000, usage: 0 });")
                if setup == 'video-sound-blocked':
                    # What a browser does before the person's first tap: play() with sound is refused, muted play() is not.
                    page.add_init_script("""(() => {
                      const play = HTMLMediaElement.prototype.play;
                      HTMLMediaElement.prototype.play = function () {
                        if (!this.muted && !navigator.userActivation.hasBeenActive) return Promise.reject(new DOMException('sound refused', 'NotAllowedError'));
                        return play.call(this);
                      };
                    })();""")
                if (setup or '').startswith('now'):
                    page.route('**/demo-video.mp4', lambda r: r.fulfill(status=200, content_type='video/mp4', body=open(os.path.join(HERE, 'fixtures', 'portrait-vp9.mp4'), 'rb').read()))
                NOW.update(name=name, width=width, scheme=scheme, lang=lang, zoom=zoom, recent=recent, errors=errors, page=page)
                page.goto(base + path)
                page.wait_for_timeout(900)
                if setup == 'offline':
                    ctx.set_offline(True)
                    page.evaluate("window.dispatchEvent(new Event('offline'))")
                    page.wait_for_timeout(300)
                if setup == 'email':
                    page.get_by_test_id('email').fill('ama@example.com')
                    page.get_by_test_id('continue-email').click()
                    page.wait_for_timeout(500)
                if setup == 'code-wrong':
                    page.get_by_test_id('email').fill('ama@example.com')
                    page.get_by_test_id('continue-email').click()
                    page.wait_for_timeout(400)
                    page.get_by_test_id('code').fill('111111')
                    page.get_by_test_id('code-continue').click()
                    page.wait_for_timeout(400)
                if setup == 'phone':
                    page.get_by_test_id('channel-phone').click()
                    page.wait_for_timeout(200)
                if setup == 'password':
                    page.get_by_test_id('continue-password').click()
                    page.wait_for_timeout(300)
                    page.get_by_test_id('password-who').fill('amara.ngozi.ada.okafor.eze')
                    page.get_by_test_id('password').fill('wrong password here')
                    page.get_by_test_id('password-continue').click()
                    page.wait_for_timeout(400)
                if setup == 'device':
                    page.get_by_test_id('continue-other-device').click()
                    page.wait_for_timeout(300)
                    page.get_by_test_id('device-who').fill('ama.mensah')
                    page.get_by_test_id('device-ask').click()
                    page.wait_for_timeout(500)
                if setup == 'qr':
                    page.get_by_test_id('continue-qr').click()
                    page.wait_for_timeout(600)
                if setup == 'recover-friends':
                    open_menu(page)
                    page.get_by_role('radio').nth(2).click()
                    page.get_by_test_id('recover-who').fill('ama.mensah')
                    page.get_by_test_id('recover-start').click()
                    page.wait_for_timeout(600)
                if setup and setup.startswith('signup-'):
                    order = ['signup-birth', 'signup-safe', 'signup-way', 'signup-codes', 'signup-agree']
                    target = 'signup-safe' if setup == 'signup-under18' else 'signup-birth' if setup.startswith('signup-birth') else setup
                    page.get_by_test_id('signup-next').click()
                    page.wait_for_timeout(300)
                    if setup.startswith('signup-birth-'):
                        born(page, 1996, {'years': 1, 'months': 2, 'days': 3, 'chosen': 4}[setup.split('-')[-1]])
                    elif setup == 'signup-under18':
                        born(page, 2012)
                        page.get_by_test_id('signup-next').click()
                        page.wait_for_timeout(400)
                    elif order.index(target) > 0:
                        born(page, 1996)
                        page.get_by_test_id('signup-next').click()
                        page.wait_for_timeout(300)
                        page.get_by_test_id('real-name').fill('Ama Serwaa Mensah')
                        page.get_by_test_id('signup-next').click()
                        page.wait_for_timeout(300)
                        page.locator('input[data-testid="signup-username"]').fill('serwaa.m')
                        page.wait_for_timeout(900)
                        page.get_by_test_id('signup-next').click()
                        page.wait_for_timeout(300)
                        page.get_by_test_id('display-name').fill('Ama')
                        page.get_by_test_id('signup-next').click()
                        page.wait_for_timeout(400)
                        if order.index(target) > 1:
                            page.get_by_test_id('safe-later').click()
                            page.wait_for_timeout(300)
                        if order.index(target) > 2:
                            page.get_by_test_id('signup-password').fill('river lantern copper meadow')
                            page.get_by_test_id('signup-password-save').click()
                            page.wait_for_timeout(600)
                        if order.index(target) > 3:
                            page.get_by_test_id('codes-saved').click()
                            page.get_by_test_id('signup-next').click()
                            page.wait_for_timeout(300)
                if setup == 'security-codes':
                    page.get_by_test_id('codes-new').click()
                    page.wait_for_timeout(500)
                if setup == 'security-confirm':
                    page.get_by_test_id('approve-apr_2').click()
                    page.wait_for_timeout(600)
                if setup == 'two-step-wrong':
                    page.get_by_test_id('two-step-code').fill('111111')
                    page.get_by_test_id('two-step-continue').click()
                    page.wait_for_timeout(400)
                if setup == 'two-step-section':
                    page.get_by_test_id('two-step-section').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup in ('two-step-setup', 'confirm-none'):
                    page.get_by_test_id('two-step-app-start').click()
                    page.wait_for_timeout(700)
                if setup == 'security-pause':
                    page.get_by_test_id('pause').click()
                    page.wait_for_timeout(300)
                if setup == 'security-add-phone':
                    page.get_by_test_id('fix-add-phone').click()
                    page.wait_for_timeout(300)
                if setup == 'username':
                    page.get_by_test_id('handle').fill('amamensah')
                    page.wait_for_timeout(900)
                if setup == 'quick-hide':
                    page.get_by_test_id('quick-hide').click()
                    page.wait_for_timeout(300)
                if setup == 'language-list':
                    page.get_by_test_id('language-menu').click()
                    page.get_by_test_id('language-search').wait_for()
                    page.wait_for_timeout(300)
                if setup in ('country-list', 'country-search', 'country-list-jump'):
                    page.get_by_test_id('country-menu').click()
                    page.get_by_test_id('country-search').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'country-list-jump':
                    # Small screens and large text fold the letters into "Jump to letter" first.
                    if page.get_by_test_id('country-jump-open').count():
                        page.get_by_test_id('country-jump-open').click()
                    # A letter in the reader's own alphabet (Arabic has no K): the middle of the row.
                    letters = page.locator('[data-testid^="country-jump-"]:not([data-testid="country-jump-open"])')
                    letters.nth(letters.count() // 2).click()
                    page.wait_for_timeout(300)
                if setup == 'country-search':
                    page.get_by_test_id('country-search').fill('island')
                    page.wait_for_timeout(300)
                if setup == 'now-languages':
                    page.get_by_test_id('now-start').click()
                    page.get_by_test_id('now-choices-learning-menu').click()
                    page.get_by_test_id('now-choices-learning-search').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'scroll-end':
                    page.evaluate("document.querySelectorAll('div').forEach(d => { if (d.scrollHeight > d.clientHeight + 10) d.scrollTop = d.scrollHeight; })")
                    page.wait_for_timeout(300)
                if setup in ('home-scroll', 'home-end'):
                    # YuhHome folds its top and slides the tiles away going down; at the end, You're all caught up.
                    page.get_by_test_id('home-scroll').wait_for()
                    page.wait_for_timeout(600)
                    for y in (300, 700, 1100) if setup == 'home-scroll' else (99999,):
                        page.evaluate(f"(() => {{ const s = document.querySelector('[data-testid=home-scroll]'); s.scrollTop = {y}; s.dispatchEvent(new Event('scroll')); }})()")
                        page.wait_for_timeout(150)
                    page.wait_for_timeout(400)
                if setup == 'home-ring':
                    # The slow brand ring round the emblem, only on YuhShi Day.
                    page.clock.install(time='2027-10-09T09:38:00Z')
                    page.reload()
                    page.get_by_test_id('yuhshi-day-ring').first.wait_for()
                    page.wait_for_timeout(1500)
                if setup == 'home-day':
                    # The clock is on the Day itself and keeps running, so YuhHome's rows come in as they do for people.
                    page.clock.install(time='2027-10-09T09:38:00Z')
                    page.reload()
                    page.get_by_test_id('day-card').first.wait_for()
                    page.wait_for_timeout(1500)
                    page.evaluate("(() => { const s = document.querySelector('[data-testid=home-scroll]'); const c = document.querySelector('[data-testid=day-card]'); s.scrollTop += c.getBoundingClientRect().top - s.getBoundingClientRect().top - 220; s.dispatchEvent(new Event('scroll')); })()")
                    page.wait_for_timeout(500)
                if setup == 'still-watching':
                    page.get_by_test_id('still-watching-keep').wait_for(timeout=20000)
                    page.wait_for_timeout(400)
                if setup == 'home-why':
                    page.locator('[data-testid^="home-more-"]').first.click()
                    page.get_by_test_id('home-not-interested').wait_for()
                    page.wait_for_timeout(400)
                if setup in ('report', 'report-send'):
                    page.get_by_test_id('report-username').fill('@kofi.b')
                    page.get_by_test_id('report-why').click()
                    page.get_by_test_id('report-reasons').wait_for()
                    open_menu(page)
                    page.get_by_role('radio', name='Someone may hurt themselves', exact=False).first.click() if lang == 'en' else page.get_by_role('radio').nth(3).click()
                    page.wait_for_timeout(200)
                if setup in ('report', 'report-send'):
                    page.get_by_test_id('report-reasons').wait_for(state='detached')
                if setup == 'report-pick':
                    page.get_by_test_id('report-why').click()
                    page.get_by_test_id('report-reasons').wait_for()
                    page.wait_for_timeout(500)
                if setup == 'report-send':
                    page.get_by_test_id('report-send').click()
                    page.wait_for_timeout(500)
                if setup == 'report-empty':
                    page.get_by_test_id('report-send').click()
                    page.wait_for_timeout(300)
                if setup == 'unblock':
                    page.get_by_test_id('unblock-usr_01JD3Z8K7Q2M4N5P6R7S8T9V0X').click()
                    page.wait_for_timeout(200)
                if setup == 'appeal':
                    page.get_by_test_id('decision-dcs_2').click()
                    page.get_by_test_id('appeal-dcs_2').click()
                    page.wait_for_timeout(200)
                if setup == 'help':
                    page.get_by_test_id('signin-help-row').click()
                    page.wait_for_timeout(500)
                if setup == 'legal':
                    page.get_by_test_id('signin-legal-row').click()
                    page.wait_for_timeout(500)
                    open_menu(page)
                    page.get_by_role('radio').first.click()
                    page.wait_for_timeout(200)
                if setup in ('legal-kind', 'legal-empty', 'legal-send'):
                    open_menu(page)
                    page.get_by_role('radio').first.click()
                    page.wait_for_timeout(200)
                if setup == 'rights-missing':
                    page.get_by_test_id('rights-send').click()
                    page.wait_for_timeout(300)
                if setup == 'legal-empty':
                    page.get_by_test_id('legal-send').click()
                    page.wait_for_timeout(300)
                if setup == 'legal-send':
                    for f, v in (('work', 'My photo of Lagos harbour, posted on my site in 2025'), ('where', '@kofi.b, the third photo'), ('name', 'Ama Mensah'), ('email', 'ama@example.com'), ('signature', 'Ama Mensah')):
                        page.get_by_test_id('legal-' + f).fill(v)
                    page.get_by_test_id('legal-goodFaith').click()
                    page.get_by_test_id('legal-accurate').click()
                    page.get_by_test_id('legal-send').click()
                    page.wait_for_timeout(500)
                if setup and setup.startswith('editor'):
                    page.evaluate("""() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d');
                      const g = x.createLinearGradient(0, 0, 1200, 900); g.addColorStop(0, '#d7bd96'); g.addColorStop(1, '#3a312a'); x.fillStyle = g; x.fillRect(0, 0, 1200, 900);
                      x.fillStyle = '#f6ede4'; x.beginPath(); x.arc(600, 420, 220, 0, 7); x.fill(); void window.yuhshiEditPhoto(c.toDataURL('image/jpeg'), 'exchange'); }""")
                    page.wait_for_timeout(1200)
                    tool = {'editor-light': 'light', 'editor-filters': 'filters', 'editor-text': 'text', 'editor-blur': 'blur'}.get(setup)
                    if tool:
                        page.get_by_test_id('editor-tools-' + tool).click()
                        page.wait_for_timeout(200)
                    if setup == 'editor-light':
                        # Light: a tab chooses the setting, the slider sets it (keys, as a keyboard user would).
                        page.get_by_test_id('editor-light-tabs-warmth').click()
                        page.get_by_test_id('editor-light-warmth-track').focus()
                        page.keyboard.press('ArrowRight')
                        page.keyboard.press('ArrowRight')
                        page.get_by_test_id('editor-light-tabs-vignette').click()
                        page.get_by_test_id('editor-light-vignette-track').focus()
                        page.keyboard.press('ArrowRight')
                    if setup == 'editor-filters':
                        page.get_by_test_id('editor-filters-fusion').click()
                    if setup == 'editor-text':
                        # Text on the picture (B11): Add text types straight onto the picture; Escape finishes, and the
                        # words stay chosen with their style, colours and, on a video, when they show.
                        page.get_by_test_id('editor-add-text').click()
                        page.get_by_test_id('text-layer-typing').fill('Ẹ káàárọ̀ from Lagos')
                        page.keyboard.press('Escape')
                        page.get_by_test_id('text-tools-chosen').wait_for()
                    if setup == 'editor-blur':
                        page.get_by_test_id('editor-add-blur').click()
                    page.wait_for_timeout(400)
                if setup in ('feedback', 'feedback-report'):
                    page.get_by_test_id('feedback-xch_4').scroll_into_view_if_needed()
                    page.get_by_test_id('feedback-safety-concern-xch_4').click()
                    page.wait_for_timeout(200)
                if setup == 'feedback-report':
                    page.get_by_test_id('feedback-send-xch_4').click()
                    page.get_by_test_id('feedback-report-xch_4').click()
                    page.get_by_test_id('report-named').wait_for()
                    page.wait_for_timeout(400)
                if setup in ('languages', 'languages-add'):
                    open_menu(page, 'yuhshi-meet')
                    page.get_by_test_id('yuhshi-meet-shared-language').click()  # by its id: the list is A-Z in each language
                    page.wait_for_timeout(300)
                    page.get_by_test_id('languages').scroll_into_view_if_needed()
                if setup in ('country-page', 'territory-page'):
                    # A YuhAtlas page: a country, and a small territory (the same page for every place).
                    page.get_by_test_id('countries-query').fill('Ghana' if setup == 'country-page' else 'Pitcairn')
                    page.get_by_test_id('country-GH' if setup == 'country-page' else 'country-PN').click()
                    page.get_by_test_id('country-name').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'languages-add':
                    page.get_by_test_id('languages-add-menu').click()
                    page.get_by_test_id('languages-add-search').wait_for()
                    page.wait_for_timeout(300)
                if setup and setup.startswith('video-editor'):
                    # An iPhone-style HDR (HLG) recording for the HDR state, a dim one for Enhance, the ordinary clip for the rest.
                    clip = {'video-editor-hdr': 'hdr-hlg.mp4', 'video-editor-enhanced': 'dim.mp4'}.get(setup, 'portrait-vp9.mp4')
                    clip_bytes = open(os.path.join(HERE, 'fixtures', clip), 'rb').read()
                    page.route('**/l20-video.mp4', lambda r, *_: r.fulfill(status=200, content_type='video/mp4', body=clip_bytes))
                    if setup == 'video-editor-joined':
                        # Two WebM camera clips joined into one MP4 on the device, then the editor (owner, 2026-12-15).
                        for part in ('a', 'b'):
                            data = open(os.path.join(HERE, 'fixtures', f'clip-{part}.webm'), 'rb').read()
                            page.route(f'**/l20-clip-{part}.webm', lambda r, *_, d=data: r.fulfill(status=200, content_type='video/webm', body=d))
                        page.evaluate("() => Promise.all(['a', 'b'].map((p) => fetch('/l20-clip-' + p + '.webm').then((r) => r.blob()))).then((bs) => window.yuhshiJoinClips(bs)).then((j) => { void window.yuhshiEditVideo(j.blob); })")
                    elif setup.startswith('video-editor-sound-check'):
                        # The copyright check (registers/rights.v1.json): the editor opens with two matching sections marked.
                        page.evaluate("() => fetch('/l20-video.mp4').then((r) => r.blob()).then((b) => { void window.yuhshiEditVideo(b, { marks: [{ from: 0.5, to: 1.5, song: 'sng_1', title: 'Sunlight over Bamenda', artist: 'Ama K', kind: 'registered' }, { from: 2, to: 2.8, song: 'sng_2', title: 'Harmattan', artist: 'The Kumasi Strings', kind: 'reported' }] }); })")
                    else:
                        page.evaluate("() => fetch('/l20-video.mp4').then((r) => r.blob()).then((b) => { void window.yuhshiEditVideo(b); })")
                    page.get_by_test_id('video-editor-tools').wait_for()
                    page.wait_for_timeout(600)
                    tool = {'video-editor-speed': 'speed', 'video-editor-filters': 'filters', 'video-editor-text': 'text', 'video-editor-sound': 'sound', 'video-editor-crop': 'crop', 'video-editor-cropped': 'crop', 'video-editor-turned': 'crop', 'video-editor-library': 'sound', 'video-editor-sound-added': 'sound'}.get(setup)
                    if setup == 'video-editor-sound-check-fixed':
                        page.get_by_test_id('sound-check-0-mute').click()
                        page.wait_for_timeout(300)
                    if setup.startswith('video-editor-sound-check'):
                        page.get_by_test_id('sound-check').scroll_into_view_if_needed()
                    if setup == 'video-editor-parts':
                        page.get_by_test_id('video-editor-tools-parts').click()
                        page.get_by_test_id('video-editor-forward').click()
                        page.get_by_test_id('video-editor-forward').click()
                        page.wait_for_timeout(300)
                        page.get_by_test_id('video-editor-split').click()
                        page.get_by_test_id('video-part-0-later').scroll_into_view_if_needed()
                    if setup == 'video-editor-trim-zoomed':
                        # Trim polish (owner, 2026-12-15): the strip zoomed four times, the playing line two frames on, and the sound wave.
                        page.get_by_test_id('video-editor-tools-parts').click()
                        page.wait_for_timeout(300)
                        page.get_by_test_id('video-trim-strip').hover()
                        page.keyboard.down('Control')
                        page.mouse.wheel(0, -280)
                        page.keyboard.up('Control')
                        page.get_by_test_id('video-frame-forward').click()
                        page.get_by_test_id('video-frame-forward').click()
                        page.wait_for_timeout(600)
                    if tool:
                        page.get_by_test_id('video-editor-tools-' + tool).click()
                        page.wait_for_timeout(200)
                    if setup == 'video-editor-speed':
                        page.get_by_test_id('video-speed-track').focus()
                        page.keyboard.press('ArrowRight')
                        page.keyboard.press('ArrowRight')
                    if setup == 'video-editor-filters':
                        page.get_by_test_id('video-filters-horizon').click()
                    if setup in ('video-editor-crop', 'video-editor-cropped'):
                        # Trim, crop and sound (owner, 2026-12-09): the shape drop-down, then the frame over the whole picture.
                        open_menu(page, 'video-crop-shape')
                        page.get_by_test_id('video-crop-shape').get_by_role('radio').nth(2).click()
                        page.wait_for_timeout(300)
                    if setup == 'video-editor-turned':
                        # Turn and flip (owner, 2026-12-15): a quarter turn right and a mirror, then a shape.
                        page.get_by_test_id('video-turn-right').click()
                        page.get_by_test_id('video-flip').click()
                        page.wait_for_timeout(300)
                        open_menu(page, 'video-crop-shape')
                        page.get_by_test_id('video-crop-shape').get_by_role('radio').nth(2).click()
                        page.wait_for_timeout(300)
                    if setup == 'video-editor-cropped':
                        page.get_by_test_id('video-editor-tools-light').click()
                        page.wait_for_timeout(500)
                    if setup in ('video-editor-library', 'video-editor-sound-added'):
                        page.get_by_test_id('video-sound-library').click()
                        page.get_by_test_id('video-library-golden-hour').wait_for()
                        page.wait_for_timeout(400)
                    if setup == 'video-editor-sound-added':
                        page.get_by_test_id('video-library-golden-hour').click()
                        page.get_by_test_id('video-volume-added').wait_for()
                        page.wait_for_timeout(500)
                    if setup == 'video-editor-muted':
                        page.get_by_test_id('video-editor-tools-mute').click()
                        page.wait_for_timeout(200)
                    if setup == 'video-editor-text':
                        # Text on the picture (B11): Add text types straight onto the picture; Escape finishes, and the
                        # words stay chosen with their style, colours and, on a video, when they show.
                        page.get_by_test_id('editor-add-text').click()
                        page.get_by_test_id('text-layer-typing').fill('Ẹ káàárọ̀ from Lagos')
                        page.keyboard.press('Escape')
                        page.get_by_test_id('text-tools-chosen').wait_for()
                    if setup in ('video-editor-enhanced', 'video-editor-hdr'):
                        page.get_by_test_id('video-editor-tools-enhance').click()
                        page.wait_for_timeout(300)
                        page.wait_for_function("() => !document.querySelector('[data-testid=video-editor-tools-enhance][aria-disabled=true]')", timeout=15000)
                        page.wait_for_timeout(400)
                    page.wait_for_timeout(500)
                if setup and (setup.startswith('video-') or setup == 'search-country') and setup != 'video-guide' and path == '/discover':
                    page.get_by_test_id('watch-vid_V1').wait_for()
                    page.wait_for_timeout(400)
                if setup == 'video-guide':
                    # The gestures are taught by one short line that leaves by itself; nothing ever covers the video.
                    page.get_by_test_id('watch-vid_V1').wait_for()
                    page.wait_for_timeout(2600)
                    if page.get_by_test_id('viewer-guide').count():
                        raise AssertionError('the guide covers the video')
                if setup == 'video-guide-sheet':
                    page.get_by_test_id('video-more').first.click()
                    row = page.get_by_test_id('video-how-to-watch')
                    if row.count():
                        row.click()
                        page.get_by_test_id('sheet-guide').wait_for()
                        page.wait_for_timeout(400)
                if setup == 'video-hidden':
                    spot = page.evaluate(FREE_POINT, [0.1, 0.9])
                    if spot:
                        page.mouse.click(*spot)
                        page.wait_for_timeout(80)
                        page.mouse.click(*spot)
                    else:
                        # No open video to tap (very little room): the keyboard's H does the same.
                        page.keyboard.press('h')
                    page.get_by_test_id('viewer-show').wait_for()
                if setup in YARN_SETUPS:
                    # From Drops (nothing playing, the strip is shown at every size): a person's YuhYarns open in the
                    # YuhYarn player, never the YuhGlint player.
                    page.get_by_test_id('yarn-usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1').scroll_into_view_if_needed()
                    if setup != 'strip-rings':
                        page.get_by_test_id('yarn-usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1').click()
                        page.get_by_test_id('yarn-card').wait_for()
                        if setup in ('strip-text', 'strip-text-long'):
                            page.get_by_test_id('yarn-text-words').wait_for()
                        page.wait_for_timeout(600)
                        card = page.get_by_test_id('yarn-card').bounding_box()
                        if setup == 'yarn-comments':
                            page.get_by_test_id('yarn-comment').click()
                            page.locator('[data-part=composer]').first.wait_for()
                            page.wait_for_timeout(700)
                        if setup == 'yarn-more':
                            page.get_by_test_id('yarn-more').click()
                            page.get_by_test_id('yarn-sheet-more').wait_for()
                            page.wait_for_timeout(400)
                        if setup == 'yarn-end':
                            # Three taps on the end side: Ana's second YuhYarn, then the next person (the round of
                            # everyone kept up with), then "You're up to date" with today's trail of flags.
                            for _ in range(3):
                                page.mouse.click(card['x'] + card['width'] * (0.2 if lang.startswith('ar') else 0.8), card['y'] + card['height'] / 2)
                                page.wait_for_timeout(350)
                            page.get_by_test_id('yarn-end').wait_for()
                            page.get_by_test_id('yarn-trail').wait_for()
                        if setup == 'yarn-up-next':
                            # Ana's last YuhYarn, a second from its end: Up next names Amara, with Later only when
                            # someone else is left.
                            page.mouse.click(card['x'] + card['width'] * (0.2 if lang.startswith('ar') else 0.8), card['y'] + card['height'] / 2)
                            page.wait_for_timeout(400)
                            seg = page.get_by_test_id('yarn-progress-2').bounding_box()
                            page.mouse.click(seg['x'] + seg['width'] * (0.08 if lang.startswith('ar') else 0.92), seg['y'] + seg['height'] / 2)
                            page.get_by_test_id('yarn-up-next').wait_for(timeout=4000)
                        if setup == 'yarn-hop':
                            # N: the next person; Brazil to the Philippines hops from flag to flag.
                            page.keyboard.press('n')
                            page.get_by_test_id('yarn-hop').wait_for(timeout=2000)
                            page.wait_for_timeout(150)
                        if setup == 'yarn-held':
                            # Held: everything hides and it waits, until the finger lets go (the picture is taken while held).
                            page.mouse.move(card['x'] + card['width'] / 2, card['y'] + card['height'] / 2)
                            page.mouse.down()
                            page.wait_for_timeout(500)
                if setup and setup.startswith('create-'):
                    if setup in ('create-offline', 'create-live-offline'):
                        ctx.set_offline(True)
                        page.evaluate("window.dispatchEvent(new Event('offline'))")
                    page.get_by_test_id('tab-create').click()
                    page.get_by_test_id('create').wait_for()
                    page.wait_for_timeout(600)
                    mode_key = {'create-lesson': '5'}.get(setup, '4' if setup.startswith('create-live') else '3' if setup.startswith('create-yuhshi') else '2' if setup.startswith('create-text') else '1')
                    if mode_key != '3':
                        page.keyboard.press(mode_key)
                    page.wait_for_timeout(400 if setup == 'create-glint-labels' else 300)
                    if setup in ('create-glint', 'create-recording', 'create-clips', 'create-ready', 'create-ready-hashtag-notice', 'create-countdown', 'create-idea', 'create-low-space', 'create-offline'):
                        # The rail's words fade after 2.5 s; these states show the camera as people mostly see it.
                        page.wait_for_timeout(2600)
                    if setup.startswith('create-text'):
                        # Text from the rail when the camera is on, or the pill shown without a camera.
                        page.wait_for_timeout(300)
                        page.get_by_test_id('create-text' if page.get_by_test_id('create-text').count() else 'create-text-nocamera').click()
                        page.get_by_test_id('text-yarn-words').wait_for()
                        page.get_by_test_id('text-yarn-words').fill('Harmattan morning in Kano with @amara.ngozi.ada.okafor.eze' if setup == 'create-text-mention' else 'Harmattan morning in Kano: the street smells of fresh kosai.' if setup != 'create-text-long' else ('Long words like internationalisation still fit on the card. ' * 9)[:500].strip())
                        page.get_by_test_id('text-yarn-colour-human' if setup != 'create-text-long' else 'text-yarn-colour-universe').click()
                        page.wait_for_timeout(300)
                        if setup == 'create-text-mention':
                            page.get_by_test_id('text-yarn-words-error').wait_for(timeout=8000)
                        if setup == 'create-text-post':
                            page.get_by_test_id('create-text-next').click()
                            page.get_by_test_id('post-text-card-words').wait_for()
                            page.wait_for_timeout(400)
                    if setup == 'create-yuhshi-add-topic':
                        page.get_by_test_id('create-yuhshi-topic-add').scroll_into_view_if_needed()
                        page.get_by_test_id('create-yuhshi-topic-add').click()
                        page.get_by_test_id('create-yuhshi-topic-words').fill('street  FOOD of lagos')
                        page.wait_for_timeout(200)
                    if setup in ('create-recording', 'create-clips', 'create-ready', 'create-ready-hashtag-notice'):
                        page.get_by_test_id('create-record').click()
                        page.wait_for_timeout(1600)
                        if setup != 'create-recording':
                            page.get_by_test_id('create-record').click()
                            page.get_by_test_id('create-undo').wait_for()
                            page.wait_for_timeout(300)
                    if setup in ('create-ready', 'create-ready-hashtag-notice'):
                        page.get_by_test_id('create-next').click()
                        page.get_by_test_id('create-ready').wait_for()
                        page.get_by_test_id('create-topic-street-food').click()
                        page.wait_for_timeout(300)
                    if setup == 'create-ready-hashtag-notice':
                        page.get_by_test_id('create-caption').fill('Sunday rice with the family #Jollof #Lagos')
                        page.get_by_test_id('create-hashtag-notice').wait_for()
                        page.get_by_test_id('create-hashtag-notice').scroll_into_view_if_needed()
                        page.wait_for_timeout(200)
                    if setup == 'create-countdown':
                        if page.get_by_test_id('create-timer').count():
                            page.get_by_test_id('create-timer').click()
                        else:
                            # Little room: the rail keeps Flip and More, and More holds the timer.
                            page.get_by_test_id('create-more').click()
                            open_menu(page, 'create-more-timer')
                            page.get_by_test_id('create-more-timer').get_by_role('radio').nth(1).click()
                            page.keyboard.press('Escape')
                            page.wait_for_timeout(400)
                        page.get_by_test_id('create-record').click()
                        page.get_by_test_id('create-countdown').wait_for()
                        page.wait_for_timeout(200)
                    if setup == 'create-more':
                        page.get_by_test_id('create-more').click()
                        page.get_by_test_id('create-more-speed').wait_for()
                        page.wait_for_timeout(300)
                    if setup == 'create-sound':
                        page.get_by_test_id('create-sound-open').click()
                        page.get_by_test_id('create-sound-golden-hour').wait_for()
                        page.wait_for_timeout(400)
                    if setup == 'create-idea':
                        page.get_by_test_id('create-idea').click()
                        page.wait_for_timeout(200)
                    if setup == 'create-low-space':
                        page.get_by_test_id('create-status-space').wait_for()
                    if setup in ('create-live-audience', 'create-live-pub'):
                        open_menu(page, 'create-live-way')
                        page.get_by_test_id('create-live-way').get_by_role('radio').nth(1).click()
                        page.wait_for_timeout(200)
                    if setup == 'create-live-audience':
                        open_menu(page, 'create-live-audience')
                        page.get_by_test_id('create-live-audience').get_by_role('radio').nth(2).click()
                        page.get_by_test_id('create-live-schedule').click()
                        page.get_by_test_id('create-live-locked').wait_for()
                        page.wait_for_timeout(200)
                    if setup == 'create-live-now':
                        open_menu(page, 'create-live-way')
                        page.get_by_test_id('create-live-way').get_by_role('radio').nth(0).click()
                        page.get_by_test_id('create-live-now').scroll_into_view_if_needed()
                        page.wait_for_timeout(400)
                    if setup == 'create-live-now-direct':
                        # YuhHop from ＋ (owner, 2026-12-10): finding someone stays inside the Go live box.
                        page.get_by_test_id('create-live-now').click()
                        page.get_by_test_id('create-live-now-finding').wait_for()
                        page.wait_for_timeout(400)
                    if setup in ('create-live-now-call', 'create-live-now-keep-up'):
                        page.get_by_test_id('create-live-now').click()
                        page.get_by_test_id('now-call').wait_for()
                        page.wait_for_timeout(600)
                    if setup == 'create-live-now-keep-up':
                        page.get_by_test_id('now-ready').click()
                        page.get_by_test_id('now-keep-up').wait_for(timeout=5000)
                        page.get_by_test_id('now-keep-up').click()
                        # Keep up opens Alerts (owner, 2026-12-23); one tap chooses and closes it.
                        page.get_by_test_id('keepup-alerts').wait_for()
                        page.get_by_test_id('keepup-alerts-essentials').click()
                        page.get_by_test_id('keepup-sheet').wait_for(state='detached')
                        page.wait_for_timeout(400)
                    if setup in ('create-live-now-choices', 'create-live-now-nogender', 'create-live-now-keyboard'):
                        # The choices inside the box, asked every time (with and without the gender switch).
                        page.get_by_test_id('create-live-now-choices').wait_for()
                        page.get_by_test_id('create-live-now-choices').scroll_into_view_if_needed()
                        page.wait_for_timeout(400)
                    if setup == 'create-live-now-keyboard':
                        # The Live panel's language search (the owner's report): focus it, then the keyboard takes the
                        # bottom 300 points and the page gets shorter, as on Android; the field must come back into view.
                        open_menu(page, 'create-live-now-choices-learning')
                        search = page.get_by_test_id('create-live-now-choices-learning-search')
                        search.wait_for()
                        search.focus()
                        page.wait_for_timeout(300)
                        page.set_viewport_size({'width': width // zoom, 'height': (800 - 300) // zoom})
                        page.wait_for_timeout(500)
                    if setup in ('create-live-now-age', 'create-live-now-closed'):
                        page.get_by_test_id(setup + '-note').wait_for()
                        page.get_by_test_id(setup + '-note').scroll_into_view_if_needed()
                        page.wait_for_timeout(300)
                    if setup == 'create-live-people':
                        open_menu(page, 'create-live-way')
                        page.get_by_test_id('create-live-way').get_by_role('radio').nth(3).click()
                        page.get_by_test_id('create-live-people').click()
                        page.get_by_test_id('create-people-limit').wait_for()
                        page.wait_for_timeout(400)
                    if setup.startswith('create-upload'):
                        files = {'create-upload-edit': ['portrait-vp9.mp4'], 'create-upload-multi': ['glint.webm', 'glint.webm', 'portrait-vp9.mp4'], 'create-upload-steps': ['long-12min.webm'], 'create-upload-too-long': ['long-31min.webm']}.get(setup, ['glint.webm'])
                        with page.expect_file_chooser() as fc:
                            page.get_by_test_id('create-upload-open').click()
                        fc.value.set_files([os.path.join(HERE, 'fixtures', f) for f in files])
                        page.get_by_test_id('create-upload').wait_for()
                        page.wait_for_timeout(600)
                    if setup == 'create-upload-edit':
                        page.get_by_test_id('create-upload-next').click()
                        page.get_by_test_id('video-editor').wait_for()
                        page.wait_for_timeout(800)
                    if setup == 'create-upload-steps':
                        page.get_by_test_id('create-upload-post-as').scroll_into_view_if_needed()
                    if setup == 'create-upload-too-long':
                        page.get_by_test_id('create-upload-trim').scroll_into_view_if_needed()
                    if setup == 'create-camera-off':
                        page.get_by_test_id('create-camera-off').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'search-country':
                    page.get_by_test_id('viewer-search').click()
                    page.get_by_test_id('jump-query').fill('Bra' if lang == 'en' else 'البر')
                    page.wait_for_timeout(400)
                if setup == 'video-captions':
                    page.get_by_test_id('video-captions').wait_for()
                    page.wait_for_timeout(300)
                if setup in ('video-caption-language', 'video-caption-language-open'):
                    # Caption language while watching (owner, 2026-12-11): every language, the video's own first.
                    page.get_by_test_id('video-more').click()
                    page.get_by_test_id('sheet-more').wait_for()
                    page.get_by_test_id('video-caption-language-menu').scroll_into_view_if_needed()
                    if setup == 'video-caption-language-open':
                        open_menu(page, 'video-caption-language')
                        page.get_by_test_id('video-caption-language-search').wait_for()
                    page.wait_for_timeout(400)
                if setup == 'video-title':
                    page.get_by_test_id('video-title').wait_for()
                    page.wait_for_timeout(400)
                if setup in ('video-details', 'video-details-end', 'video-details-keeping'):
                    open_details(page)
                    page.get_by_test_id('sheet-details').wait_for()
                    if setup == 'video-details-end':
                        page.get_by_test_id('details-about').scroll_into_view_if_needed()
                    if setup == 'video-details-keeping':
                        page.get_by_test_id('details-keep-up').click()
                        page.get_by_test_id('keepup-alerts').wait_for()
                        page.get_by_test_id('keepup-alerts-essentials').click()
                        page.get_by_test_id('keepup-sheet').wait_for(state='detached')
                    page.wait_for_timeout(500)
                if setup in ('mine-captions', 'mine-caption-keys', 'mine-share', 'mine-shared', 'mine-save', 'mine-manage', 'mine-words', 'mine-versions', 'mine-translations', 'mine-thumbnail'):
                    page.get_by_test_id('mine-manage-vid_M2').scroll_into_view_if_needed()
                    page.get_by_test_id('mine-manage-vid_M2').click()
                    page.get_by_test_id('mine-sheet-vid_M2').wait_for()
                    page.wait_for_timeout(500)
                if setup == 'mine-thumbnail':
                    page.get_by_test_id('mine-thumbnail-vid_M2').click()
                    page.get_by_test_id('mine-thumbnail-picker-vid_M2').wait_for()
                    page.get_by_test_id('mine-thumbnail-picker-vid_M2-mode').get_by_role('radio').nth(1).click()
                    page.get_by_test_id('mine-thumbnail-picker-vid_M2-frames').wait_for()
                    page.wait_for_timeout(400)
                if setup in ('mine-words', 'mine-versions', 'mine-translations'):
                    page.get_by_test_id('mine-edit-words-vid_M2').click()
                    page.get_by_test_id('mine-title-vid_M2').wait_for()
                    page.wait_for_timeout(400)
                if setup == 'mine-versions':
                    page.get_by_test_id('mine-words-tabs-vid_M2-earlier').click()
                    page.get_by_test_id('version-wv_2').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'mine-translations':
                    page.get_by_test_id('mine-words-tabs-vid_M2-translations').click()
                    page.get_by_test_id('mine-translation-title-vid_M2').wait_for()
                    page.wait_for_timeout(300)
                if setup in ('mine-choose', 'mine-bulk'):
                    page.get_by_test_id('mine-choose').click()
                    page.get_by_test_id('mine-pick-vid_M2').click()
                    page.get_by_test_id('mine-pick-vid_M1').click()
                    page.wait_for_timeout(300)
                if setup == 'mine-bulk':
                    page.get_by_test_id('mine-bulk').click()
                    page.get_by_test_id('bulk-apply').wait_for()
                    page.wait_for_timeout(500)
                if setup == 'names-bottom':
                    page.get_by_test_id('pronunciation').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup in ('turn-fix', 'turn-remove'):
                    page.get_by_test_id('turn-fix-xch_3-share' if setup == 'turn-fix' else 'turn-remove-xch_3-share').scroll_into_view_if_needed()
                    page.get_by_test_id('turn-fix-xch_3-share' if setup == 'turn-fix' else 'turn-remove-xch_3-share').click()
                    page.get_by_test_id('turn-fix-words-xch_3-share' if setup == 'turn-fix' else 'turn-remove-yes-xch_3-share').scroll_into_view_if_needed()
                    page.wait_for_timeout(400)
                if setup in ('now-finding', 'now-confirm'):
                    # Asked every time (owner, 2026-12-10): Start shows the choices; Meet someone now connects.
                    page.get_by_test_id('now-start').click()
                    page.get_by_test_id('now-choices').wait_for()
                if setup == 'now-confirm':
                    page.wait_for_timeout(400)
                if setup == 'now-finding':
                    page.get_by_test_id('now-confirm-start').click()
                    page.get_by_test_id('now-finding').wait_for()
                    page.wait_for_timeout(400)
                if setup in ('now-call', 'now-call-ready', 'now-report', 'now-phrases'):
                    page.get_by_test_id('now-tools').wait_for()
                    page.wait_for_timeout(600)
                    if name == 'float-call':
                        small_player(page)
                        page.get_by_test_id('now-window').wait_for()
                        page.wait_for_timeout(500)
                if setup == 'pub-replay-open':
                    page.get_by_test_id('pub-replay-pub_r1').click()
                    page.get_by_test_id('pub-replay-sheet').wait_for()
                    page.get_by_test_id('pub-replay-sound').wait_for()
                    page.wait_for_timeout(500)
                if setup in ('pub-viewer', 'pub-invited', 'pub-host', 'pub-people'):
                    page.get_by_test_id('keepups-pub-pub_1').click()
                    page.get_by_test_id('pub-room').wait_for()
                    page.get_by_test_id('pub-chat').wait_for(state='attached')
                    if setup == 'pub-people':
                        page.get_by_test_id('pub-people').click()
                        page.get_by_test_id('pub-people-sheet').wait_for()
                    page.wait_for_timeout(600)
                    if name == 'float-live':
                        page.get_by_test_id('pub-small').click()
                        page.get_by_test_id('pub-window').wait_for()
                        page.wait_for_timeout(500)
                if setup == 'now-call-captions':
                    page.get_by_test_id('now-tools').wait_for()
                    page.get_by_test_id('call-captions-lines').wait_for(timeout=10000)
                    page.wait_for_timeout(400)
                if (setup or '').startswith('now-yuhcheck'):
                    page.get_by_test_id('now-tools').wait_for()
                    page.get_by_test_id('yuhcheck').wait_for(timeout=15000)
                    if setup != 'now-yuhcheck':
                        page.get_by_test_id('yuhcheck-no').click()
                        page.get_by_test_id('yuhcheck-choices').wait_for()
                    if setup == 'now-yuhcheck-topic':
                        page.get_by_test_id('yuhcheck-change-topic').click()
                        page.get_by_test_id('yuhcheck-card').wait_for()
                    page.wait_for_timeout(500)
                if (setup or '').startswith('go-') and setup != 'go-incoming':
                    page.get_by_test_id('tab-create').click()
                    page.get_by_test_id('create').wait_for()
                    create_live(page)
                    open_menu(page, 'create-live-way')
                    page.get_by_test_id('create-live-way').get_by_role('radio').nth(2).click()
                    page.get_by_test_id('create-live-people').click()
                    page.get_by_test_id('create-people').wait_for()
                    if setup == 'go-nobody':
                        page.get_by_test_id('create-people-nobody').wait_for()
                    elif setup != 'go-people':
                        page.get_by_test_id('go-call-usr_go1').click()
                        page.get_by_test_id('go-call-now').click()
                        page.get_by_test_id('now-call').wait_for()
                        if setup == 'go-ringing':
                            page.get_by_test_id('go-ringing').wait_for()
                        else:
                            page.get_by_test_id('call-toggles').wait_for(timeout=8000)
                        if setup == 'go-break':
                            page.get_by_test_id('yuhcheck').wait_for(timeout=15000)
                            page.get_by_test_id('yuhcheck-no').click()
                            page.get_by_test_id('yuhcheck-take-break').click()
                            page.get_by_test_id('call-break').wait_for()
                        if setup == 'go-they-break':
                            page.get_by_test_id('call-they-break').wait_for(timeout=8000)
                        if setup == 'go-video-used':
                            page.get_by_test_id('go-video-used').wait_for(timeout=8000)
                        if setup == 'go-wrap':
                            page.get_by_test_id('call-wrap').wait_for(timeout=8000)
                        if setup == 'go-weak-soon':
                            page.get_by_test_id('call-weak-soon').wait_for(timeout=8000)
                        if setup in ('go-weak-on', 'go-weak-them'):
                            page.get_by_test_id('call-weak-on').wait_for(timeout=8000)
                    page.wait_for_timeout(600)
                if setup == 'go-incoming':
                    page.get_by_test_id('go-incoming').wait_for(timeout=10000)
                    page.wait_for_timeout(600)
                if (setup or '').startswith('group-') and setup != 'group-incoming':
                    page.get_by_test_id('tab-create').click()
                    page.get_by_test_id('create').wait_for()
                    create_live(page)
                    open_menu(page, 'create-live-way')
                    page.get_by_test_id('create-live-way').get_by_role('radio').nth(3).click()
                    page.get_by_test_id('create-live-people').click()
                    page.get_by_test_id('create-people-limit').wait_for()
                    if setup != 'group-people':
                        page.get_by_test_id('group-choose-usr_go1').click()
                        page.get_by_test_id('group-choose-usr_go2').click()
                        page.get_by_test_id('group-call-start').click()
                        page.get_by_test_id('group-call').wait_for()
                        page.get_by_test_id('group-ringing' if setup == 'group-ringing' else 'group-tile-usr_go1' if setup != 'group-ten' else 'group-tile-usr_g8').wait_for(timeout=8000)
                        if setup == 'group-overlay':
                            # On small screens and large text Layout sits in More.
                            if page.get_by_test_id('group-layout').count() == 0:
                                page.get_by_test_id('group-more').click()
                                page.get_by_test_id('group-more-sheet').wait_for()
                            page.get_by_test_id('group-layout').click()
                            page.get_by_test_id('group-strip').wait_for()
                        if setup == 'group-person':
                            page.get_by_test_id('group-tile-usr_go1').click()
                            page.get_by_test_id('group-person-sheet').wait_for()
                        if setup == 'group-report':
                            page.get_by_test_id('now-report').click()
                            page.get_by_test_id('now-report-sheet').wait_for()
                        if setup in ('group-gift', 'group-gift-person'):
                            page.get_by_test_id('group-gift').click()
                            page.get_by_test_id('group-gift-sheet').wait_for()
                            if setup == 'group-gift-person':
                                page.get_by_test_id('group-gift-to-usr_go1').click()
                            page.get_by_test_id('gift-wingmedal').scroll_into_view_if_needed()
                            page.get_by_test_id('gift-wingmedal').click()
                            page.get_by_test_id('gift-send-under').wait_for()
                        if setup == 'group-gift-moment':
                            page.get_by_test_id('play-prompt-text').wait_for(timeout=8000)
                    else:
                        page.get_by_test_id('group-choose-usr_go1').click()
                    page.wait_for_timeout(600)
                if setup == 'group-incoming':
                    page.get_by_test_id('go-incoming').wait_for(timeout=10000)
                    page.wait_for_timeout(600)
                if (setup or '').startswith('wallet'):
                    page.get_by_test_id('wallet-rule-glint-1000-views').wait_for()
                    page.wait_for_timeout(400)
                if (setup or '').startswith('kin'):
                    if setup == 'kin-propose':
                        page.get_by_test_id('kin-propose').click()
                        page.get_by_test_id('kin-propose-name').wait_for()
                    else:
                        page.get_by_test_id('interest-music').click()
                        page.get_by_test_id('kin-no-posts' if setup == 'kin-group' else 'kin-post-kpo_2').wait_for()
                    page.wait_for_timeout(600)
                if (setup or '').startswith('space') or setup == 'chat-panel':
                    if setup == 'spaces-empty':
                        page.get_by_test_id('spaces-none').wait_for()
                    elif setup == 'spaces-list':
                        page.get_by_test_id('space-spc_3').wait_for()
                    elif setup == 'space-new':
                        page.get_by_test_id('spaces-create').click()
                        page.get_by_test_id('new-space-name').wait_for()
                    else:
                        page.get_by_test_id('space-spc_1').click()
                        page.get_by_test_id('space-name').wait_for()
                        marks = {'space-feed': ('feed', 'space-post-spp_2'), 'space-discussions': ('discussions', 'space-discussion-dsc_2'), 'space-thread': ('discussions', 'space-discussion-dsc_1'), 'space-members': ('members', 'space-member-usr_go2'), 'space-about': ('about', 'space-about-since'), 'space-membership': ('membership', 'space-request-usr_go2'), 'space-moderation': ('moderation', 'space-message-spm_1'), 'space-settings': ('settings', 'space-delete'), 'space-chat': ('chat', 'space-message-msg_3'), 'space-chat-manage': ('chat', 'space-message-msg_3'), 'chat-panel': ('chat', 'space-message-msg_3'), 'space-rooms': ('rooms', 'space-room-srm_2'), 'space-room-host': ('rooms', 'space-room-new'), 'space-room-listener': ('rooms', 'space-room-srm_1')}
                        if setup == 'space-join-rules':
                            page.get_by_test_id('space-join').click()
                            page.get_by_test_id('space-agree').wait_for()
                        elif setup == 'space-sections':
                            page.get_by_test_id('space-section-menu').click()
                            page.get_by_test_id('space-section-moderation').wait_for()
                        elif setup in marks:
                            sec, mark = marks[setup]
                            settled(page, 'space-section-menu')
                            page.get_by_test_id('space-section-menu').click()
                            settled(page, f'space-section-{sec}')
                            page.get_by_test_id(f'space-section-{sec}').click()
                            # Firefox, twice in CI (M1 read the stopped page, 2026-12-24): the sections list was still open and
                            # the section never changed, so the tap in the list's first moment was lost. The check says so in
                            # its log and taps once more, so the lost tap is counted and not hidden; its cause in the app is open.
                            page.wait_for_timeout(700)
                            if page.get_by_test_id(f'space-section-{sec}').is_visible():
                                print(f'L20 note: the tap on space-section-{sec} was lost ({name} {width} {scheme} {lang} x{zoom}); tapping again', flush=True)
                                page.get_by_test_id(f'space-section-{sec}').click()
                            page.get_by_test_id(mark).wait_for()
                            if setup == 'space-chat':
                                # Your newest message says who read it, by one name (rule "signs").
                                page.get_by_test_id('space-sign').scroll_into_view_if_needed()
                                page.wait_for_timeout(200)
                            if setup == 'chat-panel':
                                # The same picker wherever people write (owner, 2026-12-17): Spaces chat opens it too.
                                settled(page, 'space-chat-emoji')
                                page.get_by_test_id('space-chat-emoji').click()
                                page.get_by_test_id('space-chat-emojis-grid').wait_for()
                                page.wait_for_timeout(400)
                            if setup == 'space-chat-manage':
                                page.get_by_test_id('space-channels-manage').click()
                                page.get_by_test_id('space-channel-name').wait_for()
                            if setup == 'space-room-host':
                                page.get_by_test_id('space-room-new').click()
                                page.get_by_test_id('space-room-title').fill('Evening weaving chat')
                                page.get_by_test_id('space-room-open').click()
                                page.get_by_test_id('event-tile-usr_go3').wait_for(timeout=8000)
                            if setup == 'space-room-listener':
                                page.get_by_test_id('space-room-srm_1').click()
                                page.get_by_test_id('event-tile-usr_go3').wait_for(timeout=8000)
                            if setup == 'space-thread':
                                page.get_by_test_id('space-discussion-dsc_1').click()
                                page.get_by_test_id('thread-reply-spr_2').wait_for()
                    page.wait_for_timeout(600)
                if (setup or '').startswith('event') and setup != 'events-list':
                    if setup == 'events-empty':
                        page.get_by_test_id('events-none').wait_for()
                    elif setup == 'event-host-form':
                        page.get_by_test_id('events-host').click()
                        page.get_by_test_id('host-title').wait_for()
                    else:
                        page.get_by_test_id('event-yev_1').click()
                        page.get_by_test_id('event-zone').wait_for()
                        if setup.startswith('event-room') or setup == 'event-hands':
                            page.get_by_test_id('event-open' if setup in ('event-room-host', 'event-hands') else 'event-join').click()
                            page.get_by_test_id('event-tile-usr_go3').wait_for(timeout=8000)
                            if setup == 'event-room-invited':
                                page.get_by_test_id('event-invited').wait_for()
                            if setup == 'event-hands':
                                page.get_by_test_id('event-hands').click()
                                page.get_by_test_id('event-hands-sheet').wait_for()
                    page.wait_for_timeout(600)
                if setup == 'events-list':
                    page.get_by_test_id('event-yev_2').wait_for()
                    page.wait_for_timeout(400)
                if setup in ('now-report', 'now-phrases'):
                    page.get_by_test_id(setup).click()
                    page.get_by_test_id(setup + '-sheet').wait_for()
                    page.wait_for_timeout(600)
                if setup == 'feedback-broken':
                    # "Something's not working" opens Write to us with the topic and the words already there.
                    page.keyboard.press('Alt+Shift+F')
                    page.get_by_test_id('feedback-words').fill('The preview of my download stays grey after I tap Play.')
                    page.get_by_test_id('feedback-not-working').scroll_into_view_if_needed()
                    page.get_by_test_id('feedback-not-working').click()
                    page.get_by_test_id('support-write-screen').wait_for()
                    page.get_by_text('stays grey').first.wait_for()
                    page.wait_for_timeout(600)
                if setup in ('feedback-sheet', 'feedback-rate'):
                    page.get_by_test_id('feedback-open-suggest' if setup == 'feedback-sheet' else 'feedback-open-rate').click()
                    page.get_by_test_id('feedback-sheet').wait_for()
                    if setup == 'feedback-rate':
                        page.get_by_test_id('feedback-star-4').click()
                    page.wait_for_timeout(500)
                if setup == 'swipe-everywhere' and width < 1024:
                    # A swipe moves the feed wherever it starts on the video (owner, 2026-12-17: "swipe to move to next
                    # YuhBit instead pausing"): the empty middle, the name and title, the rail's buttons, low and high.
                    # A real finger (touch events, as a phone sends them), not a mouse drag.
                    page.get_by_test_id('watch-vid_V1').wait_for()
                    page.wait_for_timeout(600)
                    cdp = ctx.new_cdp_session(page)

                    def finger(x, y0, y1):
                        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y0}]})
                        for i in range(1, 9):
                            page.wait_for_timeout(16)
                            cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y0 + (y1 - y0) * i / 8}]})
                        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})

                    box = page.get_by_test_id('watch-vid_V1').bounding_box()
                    starts = {'middle': (0.5, 0.45)}
                    for tid in ('video-name', 'video-title', 'video-save', 'video-comments'):
                        el = page.get_by_test_id(tid)
                        if el.count() and el.first.is_visible():
                            b = el.first.bounding_box()
                            # Only where a finger can reach it: its middle shows (not scrolled away or under a bar).
                            if not page.evaluate("([id, x, y]) => { const h = document.elementFromPoint(x, y); return !!h && !!h.closest('[data-testid=\"' + id + '\"]'); }", [tid, b['x'] + b['width'] / 2, b['y'] + b['height'] / 2]):
                                continue
                            starts[tid] = ((b['x'] + b['width'] / 2 - box['x']) / box['width'], (b['y'] + b['height'] / 2 - box['y']) / box['height'])
                    for where, (fx, fy) in starts.items():
                        x, y = box['x'] + box['width'] * fx, box['y'] + box['height'] * fy
                        reach = min(box['height'] * 0.4, y - box['y'] - 4)
                        finger(x, y, y - reach)
                        try:
                            page.get_by_test_id('watch-vid_V2').wait_for(timeout=2000)
                        except Exception:
                            errors.append(f'swipe: a swipe up from {where} did not move to the next video')
                            continue
                        if page.locator('[data-testid^="sheet-"]').count():
                            errors.append(f'swipe: a swipe from {where} opened a sheet')
                            page.keyboard.press('Escape')
                        page.wait_for_timeout(400)
                        finger(box['x'] + box['width'] * 0.5, box['y'] + box['height'] * 0.3, box['y'] + box['height'] * 0.7)
                        page.get_by_test_id('watch-vid_V1').wait_for(timeout=3000)
                        page.wait_for_timeout(400)
                    if page.evaluate("() => [...document.querySelectorAll('video')].some((v) => v.paused && v.currentTime > 0)"):
                        errors.append('swipe: a swipe paused the video')
                if setup == 'swipe-half':
                    # The next video comes with the finger, and the player that got it ready is the one that plays it: the
                    # same <video>, at once, with no waiting ring and nothing fetched again.
                    page.get_by_test_id('watch-vid_V1').wait_for()
                    page.locator('[data-testid="video-player-vid_V2"] video').wait_for(state='attached')
                    page.wait_for_function("() => { const v = document.querySelector('[data-testid=\"video-player-vid_V2\"] video'); return v && v.readyState >= 2; }")
                    page.evaluate('''() => {
                      const v = document.querySelector('[data-testid="video-player-vid_V2"] video');
                      v.dataset.kept = '1';
                      window.__ring = 0;
                      new MutationObserver(() => { if (document.querySelector('[data-testid="play-waiting"]')) window.__ring++; }).observe(document.body, { childList: true, subtree: true });
                    }''')
                    if width < 1024:
                        box = page.get_by_test_id('watch-vid_V1').bounding_box()
                        x, y = box['x'] + box['width'] * 0.45, box['y'] + box['height'] * 0.6
                        cdp = ctx.new_cdp_session(page)
                        touch = lambda kind, at=None: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if at is None else [{'x': x, 'y': at}]})

                        def drag(share):
                            touch('touchStart', y)
                            for i in range(1, 9):
                                page.wait_for_timeout(16)
                                touch('touchMove', y - box['height'] * share * i / 8)
                        drag(0.4)
                        edge = page.get_by_test_id('peek-of-vid_V2')
                        # The last step of the finger may still be on its way on a busy machine.
                        for _ in range(20):
                            if not edge.count() or abs(edge.bounding_box()['y'] - box['y'] - box['height'] * 0.6) <= 12:
                                break
                            page.wait_for_timeout(50)
                        if edge.count():
                            top = edge.bounding_box()['y'] - box['y']
                            # Taken over from a button the finger started on, the swipe counts from there: up to one step less.
                            if not -12 <= top - box['height'] * 0.6 <= box['height'] * 0.05 + 12:
                                errors.append(f'swipe: the next video is at {top:.0f}, not at the edge of the swipe')
                        elif not page.get_by_test_id('watch-page-vid_V1').count():
                            errors.append('swipe: nothing comes with the finger')
                        touch('touchEnd')
                    else:
                        page.keyboard.press('ArrowDown')
                    page.get_by_test_id('watch-vid_V2').wait_for()
                    page.wait_for_function("() => { const v = document.querySelector('[data-testid=\"watch-vid_V2\"] video'); return v && !v.paused && v.currentTime > 0; }", timeout=3000)
                    if not page.evaluate("() => document.querySelector('[data-testid=\"watch-vid_V2\"] video').dataset.kept === '1'"):
                        errors.append('swipe: the next video got a new player')
                    if page.evaluate('() => window.__ring'):
                        errors.append('swipe: the waiting ring showed for a video that was ready')
                    if page.evaluate("() => [...document.querySelectorAll('video')].filter((v) => !v.paused).length") != 1:
                        errors.append('swipe: more than one video plays')
                    page.wait_for_timeout(300)
                    if width < 1024:
                        # And the picture for the eye: held halfway back.
                        box = page.get_by_test_id('watch-vid_V2').bounding_box()
                        y = box['y'] + box['height'] * 0.3
                        touch('touchStart', y)
                        for i in range(1, 9):
                            page.wait_for_timeout(16)
                            touch('touchMove', y + box['height'] * 0.4 * i / 8)
                        page.wait_for_timeout(100)
                if setup == 'video-bits':
                    page.get_by_test_id('watch-vid_V1').wait_for()
                    page.keyboard.press('ArrowDown')
                    page.get_by_test_id('watch-vid_V2').wait_for()
                    page.wait_for_timeout(700)
                if setup == 'note-thread':
                    page.get_by_test_id('note-ntf_1').click()
                    page.get_by_test_id('notifications-thread').wait_for()
                    page.get_by_test_id('comment-cmt_1').wait_for()
                    page.wait_for_timeout(500)
                if setup == 'mention-person':
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('thread-toggle-cmt_1').click()
                    page.get_by_test_id('mention-kofi.b').first.click()
                    page.get_by_test_id('person-keep-up').wait_for()
                    page.wait_for_timeout(400)
                if setup in ('translated-line', 'translation-sheet', 'translation-low', 'translation-both', 'translation-word', 'translation-improved'):
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comment-translate-cmt_12').scroll_into_view_if_needed()
                    page.get_by_test_id('comment-translate-cmt_12').click()
                    page.get_by_test_id('comment-translated-cmt_12').wait_for()
                    page.get_by_test_id('comment-translated-cmt_12').scroll_into_view_if_needed()
                    if setup not in ('translated-line', 'translation-improved'):
                        page.get_by_test_id('comment-translated-cmt_12-rate').click()
                        page.get_by_test_id('translation-sheet').wait_for()
                    if setup == 'translation-low':
                        page.get_by_test_id('translation-stars-2').click()
                        page.get_by_test_id('translation-reason-unnatural').click()
                    if setup == 'translation-both':
                        page.get_by_test_id('translation-both').click()
                    if setup == 'translation-word':
                        page.get_by_test_id('tap-word-quartier').scroll_into_view_if_needed()
                        page.get_by_test_id('tap-word-quartier').click()
                        page.get_by_test_id('tap-word-meaning').wait_for()
                        page.get_by_test_id('tap-word-meaning').scroll_into_view_if_needed()
                    page.wait_for_timeout(500)
                if setup == 'your-words':
                    page.get_by_test_id('your-words').wait_for()
                    page.get_by_test_id('your-words').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup in ('keepup-sheet', 'keepup-choice'):
                    open_details(page)
                    page.get_by_test_id('sheet-details').wait_for()
                    # Keep up applies at once and opens Alerts: the short list, The essentials ticked.
                    page.get_by_test_id('details-keep-up').click()
                    page.get_by_test_id('keepup-sheet').wait_for()
                    page.get_by_test_id('keepup-alerts').wait_for()
                    if setup == 'keepup-choice':
                        # My choice opens every detail: each kind with its own timing, scrolled to.
                        page.get_by_test_id('keepup-alerts-choice').click()
                        page.get_by_test_id('keepup-kinds').scroll_into_view_if_needed()
                    page.wait_for_timeout(500)
                if setup == 'keepup-paused':
                    page.get_by_test_id('keepup-settings-usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1').click()
                    page.get_by_test_id('keepup-sheet').wait_for()
                    page.wait_for_timeout(500)
                if setup == 'removed-thread':
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('thread-toggle-cmt_4').click()
                    page.get_by_test_id('thread-removed-avatar').scroll_into_view_if_needed()
                    page.wait_for_timeout(400)
                if setup == 'thread-new-reply':
                    # Someone replies while you read: "1 new YuhComment" comes with the next poll; showing it lands the reply
                    # in the replier's colour with the spark, caught while it twinkles.
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('thread-toggle-cmt_1').click()
                    page.get_by_test_id('comments-new-vid_V1').click(timeout=25000)
                    # Every reply rests with its spark; the new one twinkles for about two seconds first (owner, 2026-12-17).
                    spark = page.locator('[data-testid="thread-join-spark"][data-spark="twinkling"]').first
                    spark.wait_for(state='attached', timeout=5000)
                    spark.scroll_into_view_if_needed()
                    page.wait_for_timeout(150)
                if setup in ('thread-open', 'thread-reply'):
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('thread-toggle-cmt_1').click()
                    page.get_by_test_id('replying-to-cmt_3').wait_for()
                if setup == 'thread-open':
                    page.get_by_test_id('thread-cmt_1').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'thread-reply':
                    page.get_by_test_id('reply-cmt_3').click()
                    page.get_by_test_id('replying-vid_V1').scroll_into_view_if_needed()
                    page.wait_for_timeout(400)
                if setup in ('comment-edit', 'comment-undo'):
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comment-more-cmt_2').wait_for()
                if setup == 'comment-edit':
                    # Edit sits in the comment's "…" menu (YouTube's layout, owner 2026-12-17).
                    page.get_by_test_id('comment-more-cmt_2').click()
                    page.get_by_test_id('comment-edit-cmt_2').click()
                    page.get_by_test_id('comment-edit-words-cmt_2').scroll_into_view_if_needed()
                    page.wait_for_timeout(400)
                if setup == 'comment-undo':
                    page.get_by_test_id('comment-words-vid_V1').fill('Jollof or waakye tonight?')
                    page.get_by_test_id('comment-send-vid_V1').click()
                    try:
                        page.get_by_test_id('comment-undo-vid_V1-undo').wait_for(timeout=8000)
                    except Exception:
                        # Say what the screen held when Undo never came, so the log alone shows why.
                        print(f'comment-undo at {width}px: ' + page.evaluate(SHEET_STATE, 'vid_V1'), flush=True)
                        raise
                    page.get_by_test_id('comment-undo-vid_V1-undo').scroll_into_view_if_needed()
                    page.wait_for_timeout(400)
                if setup == 'mine-caption-keys':
                    page.get_by_test_id('mine-captions-vid_M2').click()
                    page.get_by_test_id('caption-mark-0').scroll_into_view_if_needed()
                    page.get_by_test_id('caption-mark-0').click()
                    page.get_by_test_id('caption-keys-0').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'mine-captions':
                    page.get_by_test_id('mine-captions-vid_M2').click()
                    page.get_by_test_id('caption-line-0').wait_for()
                    page.get_by_test_id('caption-line-0').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'comment-typing':
                    # The docked bar while typing: the label moves above the words, a known @name lights up.
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comment-cmt_1').wait_for()
                    page.get_by_test_id('comment-words-vid_V1').fill('@kofi.b and @nobody.here, this is how my aunt does it too')
                    page.wait_for_timeout(900)
                if setup in ('comment-react', 'comment-react-more'):
                    # The React drop-down on someone else's comment: five quick picks, More reactions, private.
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('react-cmt_1').click()
                    page.get_by_test_id('react-panel-cmt_1').wait_for()
                    if setup == 'comment-react-more':
                        page.get_by_test_id('react-panel-cmt_1-more').click()
                    page.get_by_test_id('react-panel-cmt_1').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup in ('comment-attach', 'comment-stickers', 'comment-emoji'):
                    # Facebook's two tools (owner, 2026-12-18): the camera opens the gallery; ＋ opens one panel with Add (take a
                    # sound file), emoji, GIFs and stickers; photos and videos come from the camera icon, in the keyboard's place under the bar.
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comment-cmt_1').wait_for()
                    # The tools come in once the bar is in use (YouTube's quiet bar).
                    page.get_by_test_id('comment-words-vid_V1').click()
                    settled(page, 'comment-attach-vid_V1')
                    page.get_by_test_id('comment-attach-vid_V1').click(delay=150)  # a finger's press, not an instant one
                    # The one picker (Facebook's): tabs, mood chips and a grid of 4; the emoji list loads the first time.
                    try:
                        page.get_by_test_id('comment-picker-vid_V1-grid').wait_for(timeout=15000)
                    except Exception:
                        # Say what the screen held, so the log alone shows why (another browser engine, a small size).
                        print(f'{name} {width} {scheme} {lang} x{zoom}: ' + page.evaluate(PICKER_STATE), flush=True)
                        raise
                    if setup == 'comment-attach':
                        page.wait_for_timeout(300)
                        settled(page, 'comment-picker-vid_V1-tab-attach')
                        page.get_by_test_id('comment-picker-vid_V1-tab-attach').click()
                        page.get_by_test_id('comment-picker-vid_V1-attach-sound').wait_for()
                    if setup == 'comment-emoji':
                        settled(page, 'comment-picker-vid_V1-tab-emoji')
                        page.get_by_test_id('comment-picker-vid_V1-tab-emoji').click()
                        page.get_by_test_id('comment-picker-vid_V1-e-😀').wait_for()
                    page.wait_for_timeout(300)
                if setup in ('comment-link', 'comment-link-writing'):
                    # Link previews (owner, 2026-12-18): Facebook's card under the words, and over the box while writing.
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comment-cmt_1').wait_for()
                    if setup == 'comment-link':
                        page.get_by_test_id('comment-link-cmt_6').scroll_into_view_if_needed()
                    else:
                        page.get_by_test_id('comment-words-vid_V1').click()
                        page.get_by_test_id('comment-words-vid_V1').fill('The recipe: example.org/jollof-rice')
                        page.get_by_test_id('comment-link-writing-vid_V1').wait_for()
                    page.wait_for_timeout(400)
                if setup == 'comment-sticker-shown':
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comment-sticker-thank-you').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'comment-time':
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comment-time-cmt_1').click()
                    page.wait_for_timeout(300)
                if setup == 'video-comments':
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comment-words-vid_V1').scroll_into_view_if_needed()
                    page.wait_for_timeout(400)
                if setup == 'comments-search-short':
                    page.set_viewport_size({'width': width // zoom, 'height': 640 // zoom})
                    page.wait_for_timeout(300)
                if setup in ('comments-search', 'comments-gifs', 'comments-search-short'):
                    # Search folds the picker and brings the keyboard; the GIF tab plays YuhShi's own GIFs (owner, 2026-12-17).
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comment-words-vid_V1').click()
                    settled(page, 'comment-attach-vid_V1')
                    page.get_by_test_id('comment-attach-vid_V1').click(delay=150)  # a finger's press, not an instant one
                    try:
                        page.get_by_test_id('comment-picker-vid_V1-grid').wait_for(timeout=15000)
                    except Exception:
                        print(f'{name} {width} {scheme} {lang} x{zoom}: ' + page.evaluate(PICKER_STATE), flush=True)
                        raise
                    # The picker opens in the keyboard's place over about 200 ms (rule 35); a tab tapped while it still
                    # moves can miss on a slow CI machine (seen once: the search box never came), so wait for it to settle.
                    page.wait_for_timeout(300)
                    if setup in ('comments-search', 'comments-search-short'):
                        page.get_by_test_id('comment-picker-vid_V1-tab-search').click()
                        page.get_by_test_id('comment-picker-vid_V1-search').fill('hel')
                        page.wait_for_timeout(400)
                    else:
                        page.get_by_test_id('comment-picker-vid_V1-tab-gifs').click()
                    page.wait_for_timeout(500)
                if setup == 'comments-order':
                    page.get_by_test_id('video-comments').click()
                    page.get_by_test_id('comments-order-vid_V1').click()
                    page.get_by_test_id('comments-order-menu-vid_V1').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'video-reacted':
                    page.get_by_test_id('video-react').click()
                    page.get_by_test_id('sheet-react').wait_for()
                    page.get_by_test_id('react-learned-something').click()
                    page.get_by_test_id('reaction-seal').wait_for()
                    page.wait_for_timeout(250)
                if setup in ('video-react', 'video-react-more'):
                    page.get_by_test_id('video-react').click()
                    page.get_by_test_id('sheet-react').wait_for()
                if setup == 'video-react-more':
                    page.get_by_test_id('react-more').click()
                    page.get_by_test_id('react-group-creator').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'video-sound-blocked':
                    # No button on the screen (NEW UPDATE, 2026-12-18): the sound-off symbol shows for a moment.
                    page.get_by_test_id('play-pill').wait_for()
                    page.wait_for_timeout(150)
                if setup in ('video-controls', 'video-locked'):
                    page.get_by_test_id('video-more').click()
                    page.get_by_test_id('video-open-controls').click()
                    page.get_by_test_id('video-controls').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'video-locked':
                    page.get_by_test_id('video-lock').click()
                    page.get_by_test_id('video-unlock').wait_for()
                if setup == 'video-circle':
                    spot = page.evaluate(FREE_POINT, [0.35, 0.65])
                    if not spot:
                        # No open video in the middle (very little room): the same controls from More.
                        page.get_by_test_id('video-more').click()
                        page.get_by_test_id('video-open-controls').click()
                        spot = [5, 5]
                    x, y = spot
                    page.mouse.move(x, y)
                    page.mouse.down()
                    page.wait_for_timeout(900)
                    page.mouse.up()
                    page.get_by_test_id('video-controls').wait_for()
                    page.wait_for_timeout(300)
                if setup in ('video-tap-paused', 'video-tap-pulse', 'video-hold-ff', 'video-circle-aim', 'video-circle-speeds'):
                    spot = page.evaluate(FREE_POINT, [0.8, 0.9] if setup == 'video-hold-ff' else [0.35, 0.65])
                    if not spot:
                        # No open video there (very little room): the same controls from More.
                        page.get_by_test_id('video-more').click()
                        page.get_by_test_id('video-open-controls').click()
                        page.get_by_test_id('video-controls').wait_for()
                    else:
                        x, y = spot
                        if setup in ('video-tap-paused', 'video-tap-pulse'):
                            page.mouse.click(x, y)
                            if setup == 'video-tap-pulse':
                                page.get_by_test_id('play-pulse').wait_for()
                                page.wait_for_timeout(100)
                            else:
                                page.get_by_test_id('play-resting').wait_for()
                        else:
                            page.mouse.move(x, y)
                            page.mouse.down()
                            page.wait_for_timeout(700)
                            if setup == 'video-hold-ff':
                                page.get_by_test_id('play-pill').wait_for()
                            else:
                                page.get_by_test_id('video-controls').wait_for()
                                page.wait_for_timeout(450)
                                if setup == 'video-circle-aim':
                                    # Slide toward +10 s (right of the middle) and hold there: it grows.
                                    b = page.get_by_test_id('video-fwd10').bounding_box()
                                    if b:
                                        page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2, steps=6)
                                        page.wait_for_timeout(250)
                                if setup == 'video-circle-speeds':
                                    page.mouse.up()
                                    page.get_by_test_id('video-speed-next').hover()
                                    page.mouse.down()
                                    page.wait_for_timeout(700)
                                    page.mouse.up()
                                    page.get_by_test_id('video-speeds').wait_for()
                if setup == 'video-prompt':
                    # The second glint keeps its video in YuhShi: Share says so in one short line.
                    page.get_by_test_id('watch-vid_V1').wait_for()
                    page.keyboard.press('ArrowDown')
                    page.get_by_test_id('watch-vid_V2').wait_for()
                    page.wait_for_timeout(700)
                    # The arrow key put the screen in keyboard use; the first tap after it must still land (a touch
                    # laptop or a tablet with a keyboard), so the layout holds still until the press is over.
                    share = page.get_by_test_id('watch-vid_V2').get_by_test_id('video-share')
                    share.click()
                    try:
                        page.get_by_test_id('play-prompt').first.wait_for(timeout=5000)
                    except Exception:
                        # Say what the press met: what sits at Share's middle, what has focus, and any page errors.
                        box = share.bounding_box()
                        hit = page.evaluate("""([x, y]) => { const out = []; for (let e = document.elementFromPoint(x, y); e && out.length < 8; e = e.parentElement) out.push((e.dataset?.testid || e.tagName) + (getComputedStyle(e).pointerEvents === 'none' ? ':none' : '')); return out; }""", [box['x'] + box['width'] / 2, box['y'] + box['height'] / 2]) if box else None
                        focus = page.evaluate("() => document.activeElement?.dataset?.testid ?? document.activeElement?.tagName ?? null")
                        print('L20 video-prompt: the press on Share showed nothing; box', box, 'hit', hit, 'focus', focus, 'errors', errors[-5:])
                        raise
                    page.wait_for_timeout(250)
                if setup == 'video-circle-volume':
                    # The volume ring round Play and Pause (owner, 2026-12-11): press it on the left (a quarter) and turn it
                    # up to the top (half), still held, so the ring, its knob, the speaker under it and the level in the middle show.
                    page.get_by_test_id('video-more').click()
                    page.get_by_test_id('video-open-controls').click()
                    page.get_by_test_id('video-controls').wait_for()
                    page.wait_for_timeout(350)
                    # Where the circle is too tight for the ring (large zoom on a narrow screen) there is none.
                    ring = page.get_by_test_id('video-volume-ring')
                    b = ring.bounding_box() if ring.count() else None
                    if b:
                        cx, cy = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
                        mid = 48
                        page.mouse.move(cx - mid, cy)
                        page.mouse.down()
                        for k in range(1, 7):
                            a = math.pi - k * math.pi / 12
                            page.mouse.move(cx + mid * math.cos(a), cy - mid * math.sin(a))
                        try:
                            page.get_by_test_id('video-volume-readout').wait_for(timeout=5000)
                        except Exception:
                            # Say what the press met: what sits where it started, and any page errors.
                            hit = page.evaluate("""([x, y]) => { const out = []; for (let e = document.elementFromPoint(x, y); e && out.length < 8; e = e.parentElement) out.push((e.dataset?.testid || e.tagName) + (getComputedStyle(e).pointerEvents === 'none' ? ':none' : '')); return out; }""", [cx - mid, cy])
                            print('L20 video-circle-volume: turning the ring showed no level; ring', b, 'hit', hit, 'errors', errors[-5:])
                            raise
                        page.wait_for_timeout(150)
                if setup in ('video-report-who', 'video-report-creator', 'video-report-elsewhere'):
                    page.get_by_test_id('video-more').click()
                    page.get_by_test_id('sheet-more').wait_for()
                    page.get_by_test_id('video-report').click()
                    page.get_by_test_id('report-who').wait_for()
                    if setup == 'video-report-creator':
                        page.get_by_test_id('report-who').get_by_role('radio').nth(0).click()
                        page.get_by_test_id('report-named').wait_for()
                    if setup == 'video-report-elsewhere':
                        page.get_by_test_id('report-who').get_by_role('radio').nth(1).click()
                        page.get_by_test_id('report-username').fill('@dan.o')
                        page.get_by_test_id('report-why').click()
                        page.get_by_test_id('report-reasons').wait_for()
                        page.get_by_test_id('report-reasons').get_by_role('radio').nth(5).click()
                        page.get_by_test_id('report-send').click()
                        page.get_by_test_id('report-elsewhere').wait_for()
                    page.wait_for_timeout(400)
                if setup == 'video-more-answered':
                    page.get_by_test_id('video-more').click()
                    page.get_by_test_id('sheet-more').wait_for()
                    page.get_by_test_id('video-not-this').click()
                    page.get_by_test_id('video-undo').wait_for()
                    page.wait_for_timeout(300)
                if (setup or '').startswith('video-gift-points'):
                    page.get_by_test_id('video-gift').click()
                    page.get_by_test_id('gift-gemspire').scroll_into_view_if_needed()
                    page.get_by_test_id('gift-gemspire').click()
                    page.get_by_test_id('gift-send-under').wait_for()
                    if setup in ('video-gift-points-sent', 'video-gift-points-confirm'):
                        page.get_by_test_id('gift-send').click()
                        page.get_by_test_id('gift-send-note' if setup == 'video-gift-points-sent' else 'gift-send-confirm').wait_for()
                    page.wait_for_timeout(400)
                if setup == 'video-gift-send':
                    page.get_by_test_id('video-gift').click()
                    page.get_by_test_id('gift-gemspire').scroll_into_view_if_needed()
                    page.get_by_test_id('gift-gemspire').click()
                    page.get_by_test_id('gift-send').click()
                    page.get_by_test_id('gift-send-note').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'video-gift-treasures':
                    page.get_by_test_id('video-gift').click()
                    page.get_by_test_id('gifts-treasures').scroll_into_view_if_needed()
                    page.get_by_test_id('gift-stargleam').click()
                    page.get_by_test_id('gift-picked').scroll_into_view_if_needed()
                    page.wait_for_timeout(500)
                if setup == 'video-gift':
                    page.get_by_test_id('video-gift').click()
                    page.get_by_test_id('gifts-sheet').wait_for()
                    page.get_by_test_id('gift-wingspark').click()
                    page.wait_for_timeout(400)
                if setup in ('save-to', 'save-to-new'):
                    # Holding YuhSave opens Save Video on every device (a tap saves to Watch later on touch screens).
                    page.get_by_test_id('video-save').click(delay=800)
                    page.get_by_test_id('save-to-list-later').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'save-to-new':
                    page.get_by_test_id('save-to-new-open').click()
                    page.get_by_test_id('save-to-new-name').fill('Sunday cooking')
                    page.wait_for_timeout(300)
                if setup == 'saved-later':
                    page.get_by_test_id('video-save').click()
                    page.wait_for_timeout(500)
                if setup == 'keep-undo':
                    stop = page.locator('[data-testid^="stop-usr_"]').first
                    stop.scroll_into_view_if_needed()
                    stop.click()
                    page.get_by_test_id('keeping-undo').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'list-settings':
                    page.get_by_test_id('profile-lists-settings-2').click()
                    page.get_by_test_id('list-settings-who').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'video-share':
                    page.get_by_test_id('video-share').click()
                    page.get_by_test_id('share-sheet-vid_V1').wait_for()
                    page.wait_for_timeout(400)
                if setup == 'video-keeping':
                    page.get_by_test_id('keep-up').click()
                    page.get_by_test_id('keepup-alerts').wait_for()
                    page.get_by_test_id('keepup-alerts-essentials').click()
                    page.get_by_test_id('keepup-sheet').wait_for(state='detached')
                    page.wait_for_timeout(300)
                if setup == 'video-more':
                    page.get_by_test_id('video-more').click()
                    page.get_by_test_id('sheet-more').wait_for()
                    page.wait_for_timeout(300)
                if setup in ('video-download', 'video-downloads'):
                    page.get_by_test_id('video-more').click()
                    page.get_by_test_id('download').click()
                    page.get_by_test_id('downloaded').wait_for()
                    page.get_by_test_id('downloaded').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'video-downloads':
                    page.goto(base + '/settings/video')
                    page.get_by_test_id('downloads').wait_for()
                    page.get_by_test_id('watch-download-vid_V1').click()
                    page.wait_for_timeout(800)
                    page.get_by_test_id('downloads').scroll_into_view_if_needed()
                if setup == 'sideways':
                    # Sideways (NEW UPDATE, 2026-12-22): the line across the foot and one row of who and the title, More
                    # like this and the reactions, all whole on the screen; the row fades only while playing.
                    page.get_by_test_id('video-rail').first.wait_for()
                    vp = page.viewport_size
                    # Held sideways: as wide as the screen was tall, as tall as it was wide (480 at most, like a phone).
                    wide_side = max(vp['width'], vp['height'])
                    page.set_viewport_size({'width': wide_side, 'height': min(round(wide_side / 1.6), vp['width'], vp['height'], 480)})
                    # Under 600 CSS px wide (200% text) the short-screen layout stays, with its scrolling rail.
                    page.get_by_test_id('video-zone-sideways' if wide_side >= 600 else 'video-rail').first.wait_for()
                    page.wait_for_timeout(500)
                if setup == 'float-desktop':
                    page.get_by_test_id('video-full-screen').first.wait_for()
                    page.wait_for_timeout(1500)
                    page.keyboard.press('i')
                    page.wait_for_timeout(1200)
                if setup == 'mini-player':
                    # A wide video: the watch page on upright screens, the stage on wide ones. The key I (or the page's
                    # down arrow) sends it to the floating player and the screen steps back to YuhHome.
                    page.get_by_test_id('video-full-screen').first.wait_for()
                    page.wait_for_timeout(1500)
                    page.keyboard.press('i')
                    page.get_by_test_id('mini-player').wait_for()
                    page.wait_for_timeout(500)
                if setup in ('float-upright', 'float-buttons', 'float-large'):
                    page.get_by_test_id('video-rail').first.wait_for()
                    page.wait_for_timeout(1200)
                    page.keyboard.press('i')
                    page.get_by_test_id('mini-player').wait_for()
                    page.wait_for_timeout(500)
                    if setup == 'float-buttons':
                        box = page.get_by_test_id('mini-player').bounding_box()
                        page.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] * 0.3)
                        page.wait_for_timeout(300)
                    if setup == 'float-large':
                        page.get_by_test_id('mini-player-handle').focus()
                        for _ in range(4):
                            page.keyboard.press('+')
                        page.wait_for_timeout(400)
                if setup in ('similar-line', 'similar-none'):
                    # More like this (owner, 2026-12-18): a glass chip, never a search box, and a tap that always answers.
                    line = page.get_by_test_id('video-similar')
                    line.wait_for()
                    box = line.bounding_box()
                    hit = page.evaluate("([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid=video-similar]') !== null", [box['x'] + box['width'] / 2, box['y'] + box['height'] / 2])
                    if not hit:
                        raise AssertionError('the Similar line does not take a tap (something lies over it)')
                    if setup == 'similar-none':
                        line.click()
                        page.get_by_test_id('video-similar-words').filter(has_text='No similar videos yet' if lang == 'en' else 'لا توجد مقاطع مشابهة بعد').wait_for(timeout=5000)
                        page.get_by_test_id('video-rail').wait_for()
                    page.wait_for_timeout(200)
                if setup == 'video-end':
                    # End set sits at the end of the progress line; the bar's Discover stays Discover (owner, 2026-12-18).
                    assert page.get_by_test_id('tab-end-set').count() == 0, 'the bar turned Discover into End set'
                    page.get_by_test_id('video-end-set').first.click()
                    page.get_by_test_id('video-end').wait_for()
                if setup == 'blog-card':
                    # Before a set plays (never between its videos): the From YuhShi line under the sections.
                    page.get_by_test_id('video-end-set').first.click()
                    page.get_by_test_id('from-yuhshi').wait_for()
                    page.wait_for_timeout(300)
                if setup in ('post-chosen', 'post-default', 'post-music', 'post-captions', 'post-caption-start', 'post-saveable', 'post-except', 'post-thumbnail', 'post-yarn', 'post-yarn-who', 'post-yarn-ask'):
                    with page.expect_file_chooser() as fc:
                        page.get_by_test_id('post-choose').click()
                    fc.value.set_files(os.path.join(HERE, 'fixtures', 'glint.webm'))
                    page.get_by_test_id('video-editor-as-is').click()
                    page.get_by_test_id('post-format').wait_for()
                    page.wait_for_timeout(300)
                if setup in ('post-yarn', 'post-yarn-who', 'post-yarn-ask'):
                    open_menu(page, 'post-format')
                    page.get_by_test_id('post-format-yarns').click()
                    # Minimal controls, step 2: the YuhYarn's choices are one row that opens its sheet.
                    page.get_by_test_id('post-row-yarn').scroll_into_view_if_needed()
                    if setup != 'post-yarn':
                        page.get_by_test_id('post-row-yarn').click()
                    page.get_by_test_id('post-row-yarn').wait_for()
                    if setup == 'post-yarn-who':
                        page.get_by_test_id('post-yarn-who').click()
                        page.get_by_test_id('yarn-who').wait_for()
                    if setup == 'post-yarn-ask':
                        # A poll put on here comes back to the post screen without the server.
                        page.get_by_test_id('post-yarn-ask').click()
                        page.get_by_test_id('yarn-ask-kind-poll').click()
                        page.get_by_test_id('yarn-ask-question').fill('What should I plant next?')
                        page.get_by_test_id('yarn-ask-option-field-0').fill('Tomatoes')
                        page.get_by_test_id('yarn-ask-option-field-1').fill('Peppers')
                    page.wait_for_timeout(400)
                if setup == 'settings-signs':
                    page.get_by_test_id('open-signs').click()
                    page.get_by_test_id('sign-share-read').wait_for()
                    page.wait_for_timeout(400)
                if setup == 'post-except':
                    page.get_by_test_id('post-row-who').click()
                    page.get_by_test_id('post-visibility-everyone').click()
                    page.get_by_test_id('post-except').click()
                    page.get_by_test_id('post-except-sheet').wait_for()
                    page.get_by_test_id('post-except-sheet-usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1').click()
                    page.wait_for_timeout(400)
                if setup == 'post-light':
                    # A phone video: the light copy is made on the phone and sent first; its sending is held here.
                    page.route('**/v1/videos/uploads**', lambda r, *_: None)
                    with page.expect_file_chooser() as fc:
                        page.get_by_test_id('post-choose').click()
                    fc.value.set_files(os.path.join(HERE, 'fixtures', 'portrait-vp9.mp4'))
                    page.get_by_test_id('video-editor-done').click()
                    page.get_by_test_id('post-format').wait_for()
                    page.get_by_test_id('post-row-who').click()
                    page.get_by_test_id('post-visibility').get_by_role('radio').first.click()
                    page.keyboard.press('Escape')
                    page.get_by_test_id('post-who-sheet').wait_for(state='detached')
                    page.get_by_test_id('post-send').click()
                    page.get_by_test_id('post-making-light').wait_for(timeout=20000)
                    page.wait_for_timeout(300)
                if setup == 'post-thumbnail':
                    page.get_by_test_id('post-row-thumbnail').click()
                    page.get_by_test_id('post-thumbnail').wait_for()
                    page.get_by_test_id('post-thumbnail-mode').get_by_role('radio').nth(1).click()
                    page.get_by_test_id('post-thumbnail-frames').wait_for(timeout=15000)
                    page.get_by_test_id('post-thumbnail-frames').scroll_into_view_if_needed()
                    page.wait_for_timeout(400)
                if setup == 'post-music':
                    page.get_by_test_id('post-row-saving').scroll_into_view_if_needed()
                    page.get_by_test_id('post-row-saving').click()
                    page.get_by_test_id('post-music').wait_for()
                    page.get_by_test_id('post-music').click()
                    page.wait_for_timeout(300)
                if setup == 'post-saveable':
                    page.get_by_test_id('post-row-saving').scroll_into_view_if_needed()
                    page.get_by_test_id('post-row-saving').click()
                    page.get_by_test_id('post-saveable').wait_for()
                    page.get_by_test_id('post-saveable').click()
                    page.wait_for_timeout(300)
                if setup in ('mine-share', 'mine-shared'):
                    page.get_by_test_id('mine-share-vid_M2').click()
                    page.get_by_test_id('share-panel-vid_M2').wait_for()
                    page.get_by_test_id('share-go-vid_M2').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'mine-shared':
                    page.get_by_test_id('share-go-vid_M2').click()
                    page.get_by_test_id('share-note-vid_M2').wait_for(timeout=90000)
                    page.get_by_test_id('share-note-vid_M2').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'mine-watch':
                    # Your own YuhYarn opens in the YuhYarn player too, never the YuhGlint player (rule "yarn-player").
                    page.get_by_test_id('mine-watch-vid_M2').click()
                    page.get_by_test_id('yarn-card').wait_for()
                    page.wait_for_timeout(600)
                if setup == 'mine-save':
                    page.get_by_test_id('mine-saveable-vid_M2').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'post-caption-start':
                    page.get_by_test_id('post-row-captions').scroll_into_view_if_needed()
                    page.get_by_test_id('post-row-captions').click()
                    page.get_by_test_id('post-captions').wait_for()
                    page.get_by_test_id('post-captions').click()
                    page.get_by_test_id('caption-editor').scroll_into_view_if_needed()
                    page.wait_for_timeout(500)
                if setup == 'post-captions':
                    page.get_by_test_id('post-row-captions').scroll_into_view_if_needed()
                    page.get_by_test_id('post-row-captions').click()
                    page.get_by_test_id('post-captions').wait_for()
                    page.get_by_test_id('post-captions').click()
                    page.get_by_test_id('caption-draft').fill('Ẹ káàbọ̀ to my kitchen in Lagos, where the jollof is always smoky')
                    page.get_by_test_id('caption-add').click()
                    page.get_by_test_id('caption-line-0').wait_for()
                    page.get_by_test_id('caption-more-languages').click()
                    # The short list turns into a drop-down here: asked before it had, a slow machine tapped a choice that was leaving.
                    page.get_by_test_id('caption-second-menu').wait_for()
                    open_menu(page, 'caption-second')
                    page.get_by_test_id('caption-second').get_by_role('radio').nth(1).click()
                    page.get_by_test_id('caption-second-0').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'post-default':
                    page.get_by_test_id('post-default-note').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup == 'video-cant':
                    # Photos and videos come from the camera icon (owner, 2026-12-18): one chooser for both.
                    page.get_by_test_id('photo-xch_2').wait_for()
                    with page.expect_file_chooser() as fc:
                        page.get_by_test_id('photo-xch_2').click()
                    fc.value.set_files(os.path.join(HERE, '..', '..', 'api', 'test', 'fixtures', 'clip.webm'))
                    page.get_by_test_id('video-editor-as-is').wait_for()
                    page.wait_for_timeout(300)
                if setup == 'video-save':
                    page.get_by_test_id('exchange-xch_3').get_by_test_id('save-video').scroll_into_view_if_needed()
                    page.get_by_test_id('exchange-xch_3').get_by_test_id('save-video').click()
                    page.get_by_text('Saved with the moving YuhShi mark' if lang == 'en' else 'حُفظ مع علامة YuhShi').wait_for(timeout=30000)
                    page.wait_for_timeout(200)
                if setup == 'video-added':
                    # Photos and videos come from the camera icon (owner, 2026-12-18): one chooser for both.
                    page.get_by_test_id('photo-xch_2').wait_for()
                    with page.expect_file_chooser() as fc:
                        page.get_by_test_id('photo-xch_2').click()
                    fc.value.set_files(os.path.join(HERE, '..', '..', 'api', 'test', 'fixtures', 'clip.webm'))
                    # A WebM can't be edited in the browser: the editor says so and offers to send it as it is.
                    page.get_by_test_id('video-editor-as-is').click()
                    page.get_by_test_id('signed-new-xch_2').wait_for()
                    page.get_by_test_id('signed-new-xch_2').scroll_into_view_if_needed()
                    page.wait_for_timeout(300)
                if setup in ('turn-attach', 'turn-cards', 'turn-card-chosen'):
                    page.get_by_test_id('composer-xch_2').scroll_into_view_if_needed()
                    page.get_by_test_id('cards-xch_2' if setup != 'turn-attach' else 'attach-xch_2').click()
                    page.get_by_test_id('cards-panel-xch_2' if setup != 'turn-attach' else 'turn-emojis-xch_2-attach-sound').wait_for()
                    page.wait_for_timeout(500)
                if setup == 'turn-card-chosen':
                    page.get_by_test_id('card-what-does-that-mean').click()
                    page.get_by_test_id('chip-card-xch_2').wait_for()
                    page.get_by_test_id('turn-send-xch_2').scroll_into_view_if_needed()
                    page.wait_for_timeout(500)
                if setup == 'turns-typing':
                    # The same writing bar as YuhComments (owner, 2026-12-17): typing in a YuhShi turn.
                    page.get_by_test_id('turn-words-xch_2').fill('Here is how we say it at home')
                    page.wait_for_timeout(500)
                if setup == 'turn-empty':
                    # The docked bar (rule 24): with nothing written or added, Send stays dimmed, so no empty turn can go.
                    page.get_by_test_id('turn-send-xch_2').scroll_into_view_if_needed()
                    page.wait_for_timeout(200)
                if setup in ('all-places', 'all-places-end'):
                    # All of YuhShi (rule "all-of-yuhshi"): the places show before anything is typed, the last one clear of the bar.
                    page.keyboard.press('Control+k')
                    page.get_by_test_id('all-places').wait_for()
                    page.wait_for_timeout(500)
                    if setup == 'all-places-end':
                        page.get_by_test_id('all-places').locator('[data-testid^="place-"]').last.scroll_into_view_if_needed()
                        page.wait_for_timeout(300)
                if setup == 'jump-dark':
                    page.keyboard.press('Control+k')
                    page.wait_for_timeout(300)
                    page.get_by_test_id('jump-query').fill('dark')
                    page.get_by_text('Appearance' if lang == 'en' else 'المظهر').first.wait_for()
                    page.wait_for_timeout(200)
                if setup == 'jump-request':
                    page.keyboard.press('Control+k')
                    page.wait_for_timeout(300)
                    page.get_by_test_id('jump-query').fill('Where do I change my language?' if lang == 'en' else 'أين أغير اللغة؟')
                    page.locator('[data-match="on"]').first.wait_for()
                    page.wait_for_timeout(200)
                if setup in ('jump', 'jump-none'):
                    page.keyboard.press('Control+k')
                    page.wait_for_timeout(300)
                    page.get_by_test_id('jump-query').fill('se' if setup == 'jump' else 'zzzz')
                    page.wait_for_timeout(200)
                if setup == 'counter':
                    page.get_by_test_id('decision-dcs_5').click()
                    page.get_by_test_id('counter-dcs_5').click()
                    page.wait_for_timeout(200)
                if setup == 'age-start':
                    page.get_by_test_id('age-start').click()
                    page.wait_for_timeout(300)
                if setup == 'age-on-device':
                    open_menu(page)
                    page.get_by_role('radio').first.click()
                    page.get_by_test_id('age-start').click()
                    page.wait_for_timeout(500)
                if setup == 'language':
                    page.get_by_test_id('signin-language-row').click()
                    page.wait_for_timeout(500)
                for lane in LANES:
                    if any(name == st[0] for st in lane.STATES):
                        try:
                            lane.prepare(page, setup)
                        except Exception as e:
                            # Some states look for words a person types; in a pretend language those say so and the run goes on.
                            if not pretend:
                                raise
                            lost = str(e).splitlines()[0][:140]
                            print(f'L20 not reached in {lang}: {name} ({lost})', flush=True)
                # A sheet still opening or making room for the keyboard is not yet where it will stand (m5-ga-say in WebKit,
                # CI, 2026-12-26: measured above the line on its way): every sheet stands still before anything is measured.
                page.evaluate(SHEETS_STILL)
                problems = page.evaluate(CHECK)
                for lane in LANES:
                    # A lane's own checks read words, which a pretend language doesn't have.
                    if not pretend and any(name == st[0] for st in lane.STATES):
                        problems += lane.check(page, name)
                # The bottom bar passes through only over a playing video (owner, 2026-12-18); the end of a set and the
                # screens without a video keep the plain bar, and nothing scrollable ends under it.
                if path == '/discover' and width < 1024 and setup in ('video-end', None, 'video-comments'):
                    # Only a bottom bar can pass through; the side rail (wide screens) never lies over the video.
                    over = page.evaluate("() => { const b = document.querySelector('[data-testid=tab-bar]'); return b && b.getBoundingClientRect().width > innerWidth / 2 ? (b.dataset.over ?? null) : null; }")
                    # A wide video shown as a page (upright tablets) has the plain bar under it, like the end of a set.
                    on_page = page.evaluate("() => !!document.querySelector('[data-testid^=watch-page-]')")
                    # The plain bar is YuhHome's floating tiles since HOME (owner, 2026-12-19): `tiles` is the page's bar.
                    want = 'tiles' if setup == 'video-end' or on_page else 'video'
                    if over == 'page':
                        over = 'tiles'
                    if over is not None and over != want:
                        problems.append(f'bottom bar over {over} where it should be over {want}')
                if name == 'float-upright':
                    # Safe places: a marked control under the settled window (a Report button, say) and it moves aside by
                    # itself; with the control gone it comes back.
                    moved = page.evaluate("""async () => {
                      const w = document.querySelector('[data-testid=mini-player]'); if (!w) return null;
                      const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
                      const home = w.getBoundingClientRect();
                      const k = document.createElement('div'); k.dataset.floatClear = 'yes';
                      k.style.cssText = `position:fixed;left:${home.left + 20}px;top:${home.top + 40}px;width:60px;height:44px;pointer-events:none`;
                      document.body.appendChild(k);
                      await new Promise((r) => setTimeout(r, 1200));
                      const covered = hit(w.getBoundingClientRect(), k.getBoundingClientRect());
                      const inside = w.getBoundingClientRect().left >= 0 && w.getBoundingClientRect().right <= innerWidth + 0.5;
                      k.remove();
                      await new Promise((r) => setTimeout(r, 1200));
                      const back = Math.abs(w.getBoundingClientRect().left - home.left) < 1 && Math.abs(w.getBoundingClientRect().top - home.top) < 1;
                      return { covered, inside, back, room: innerWidth >= 2 * home.width + 36 };
                    }""")
                    if not moved:
                        problems.append('no floating window to check the safe places with')
                    else:
                        # Where the screen has no free place at all (very small with very large text) it stays put.
                        if moved['covered'] and moved['room']:
                            problems.append('the floating window stayed over a control it must keep clear of')
                        if not moved['inside']:
                            problems.append('the floating window left the screen when it moved aside')
                        if not moved['back']:
                            problems.append('the floating window did not come back when the way was clear')
                if setup == 'keepup-sheet':
                    # Alerts (owner, 2026-12-23): the short list, one ticked, Stop keeping up last; and Keeping up is
                    # plainly the same button switched on, never almost white.
                    al = page.evaluate("""() => { const rows = [...document.querySelectorAll('[data-testid^=keepup-alerts-]')].map((e) => e.dataset.testid.replace('keepup-alerts-', '')); const ticked = [...document.querySelectorAll('[data-testid^=keepup-alerts-]')].filter((e) => e.getAttribute('aria-checked') === 'true').map((e) => e.dataset.testid.replace('keepup-alerts-', '')); return { rows, ticked }; }""")
                    if al['rows'] != ['everything', 'essentials', 'videos', 'yarns', 'live-only', 'daily', 'weekly', 'quiet', 'nothing', 'choice', 'stop']:
                        problems.append(f"the Keep up alerts list is not the agreed one: {al['rows']}")
                    if al['ticked'] != ['essentials']:
                        problems.append(f"a new Keep up starts on The essentials, ticked: {al['ticked']}")
                    page.get_by_test_id('keepup-alerts-daily').click()
                    page.get_by_test_id('keepup-sheet').wait_for(state='detached')
                    lum = page.evaluate("""() => { const b = document.querySelector('[data-testid=details-keep-up]'); if (!b) return null; const px = (c) => (c.match(/[\\d.]+/g) || []).slice(0, 3).map(Number); const L = (c) => { const [r, g, bl] = px(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; }; let behind = b.parentElement; while (behind && /rgba\\(0, 0, 0, 0\\)|transparent/.test(getComputedStyle(behind).backgroundColor)) behind = behind.parentElement; const cs = getComputedStyle(b); const a = L(cs.backgroundColor), c = L(behind ? getComputedStyle(behind).backgroundColor : 'rgb(255,255,255)'), e = L(cs.borderTopColor); const ratio = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); return { fill: ratio(a, c), edge: ratio(e, c), width: parseFloat(cs.borderTopWidth) }; }""")
                    if not lum or lum['width'] < 1 or lum['edge'] < 3:
                        problems.append(f'Keeping up is not plain to see on its page (its edge needs 3:1 against what is behind it): {lum}')
                    # Keeping up opens the same list, with the choice just made ticked.
                    page.get_by_test_id('details-keep-up').click()
                    page.get_by_test_id('keepup-alerts').wait_for()
                    if page.get_by_test_id('keepup-alerts-daily').get_attribute('aria-checked') != 'true':
                        problems.append('the choice just made (Daily round-up) is not the one ticked when Alerts opens again')
                    page.wait_for_timeout(400)
                if name == 'discover-comments':  # YuhYarns answer privately in YuhChat (owner, 2026-12-23): no comments sheet there
                    # Owner, 2026-12-23: "collapsing the keyboard should give the view that was in sight before keyboard
                    # being activated" and "Why is this cut at the top": words typed in the bar, the bar whole while
                    # typing, and after typing ends the sheet, the list, its place and the bar exactly as before.
                    GEO = """() => { const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
                      const bar = document.querySelector('[data-part=composer]'); const sheet = bar && bar.closest('[data-part=sheet], [data-part=side-panel]');
                      let list = null; if (sheet) for (const e of sheet.querySelectorAll('*')) { if (/auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 40) { list = e; break; } }
                      let cut = 0; if (bar) for (let n = bar.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n); if (o.overflowY !== 'visible' || o.overflowX !== 'visible') cut = Math.max(cut, n.getBoundingClientRect().top - bar.getBoundingClientRect().top); }
                      return { sheet: R(sheet), bar: R(bar), list: R(list), at: list ? Math.round(list.scrollTop) : null, cut: Math.round(cut) }; }"""
                    g0 = page.evaluate(GEO)
                    field = page.locator('[data-part=composer] textarea, [data-part=composer] input').first
                    if not g0['bar'] or field.count() == 0:
                        problems.append(f'no writing bar to check: {g0}')
                    else:
                        # Typed with Space as a phone's own keyboard sends it: writing in a box is never "using a
                        # keyboard", so no Close button or other no-touch button may come and move the section.
                        field.focus()
                        page.keyboard.type('Thank you, I will try this at home')
                        page.wait_for_timeout(800)
                        g1 = page.evaluate(GEO)
                        if g1['cut'] > 1:
                            problems.append(f"the writing bar is cut by {g1['cut']} px while typing: {g1}")
                        page.evaluate("document.activeElement && document.activeElement.blur()")
                        page.wait_for_timeout(1600)
                        g2 = page.evaluate(GEO)
                        # The same when the list was scrolled by hand while typing, and from a place part way down.
                        SET = "(y) => { const s = document.querySelector('[data-part=composer]').closest('[data-part=sheet], [data-part=side-panel]'); for (const e of s.querySelectorAll('*')) if (/auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 40) { e.scrollTop = y; if (y > 60) e.dispatchEvent(new WheelEvent('wheel', { bubbles: true })); return; } }"
                        page.evaluate(SET, 30)
                        page.wait_for_timeout(200)
                        s0 = page.evaluate(GEO)
                        field.focus()
                        page.keyboard.type(' again')
                        page.evaluate(SET, 120)
                        page.wait_for_timeout(800)
                        page.evaluate("document.activeElement && document.activeElement.blur()")
                        page.wait_for_timeout(1600)
                        s2 = page.evaluate(GEO)
                        if width < 1024 and s2 != s0:
                            problems.append(f'after scrolling while typing the view does not come back: before {s0}, after {s2}')
                        page.evaluate(SET, g0['at'] or 0)
                        if g2 != g0:
                            problems.append(f'after typing ends the view is not as it was before: before {g0}, after {g2}')
                        if page.locator('[data-part=composer] [data-testid$=-draft]').count() == 0:
                            problems.append('the unsent words are not marked Draft on the resting bar')
                        # Empty again for the picture.
                        field.focus()
                        field.fill('')
                        page.evaluate("document.activeElement && document.activeElement.blur()")
                        page.wait_for_timeout(1500)
                if name == 'float-live':
                    if page.get_by_test_id('pub-window-open').count() == 0:
                        page.get_by_test_id('pub-window-picture').click(position={'x': 20, 'y': 60}, force=True)
                        page.wait_for_timeout(300)
                    v = page.evaluate("""() => {
                      const e = document.querySelector('[data-testid=pub-window]'); if (!e) return null;
                      const q = e.getBoundingClientRect(); const has = (t) => { const b = document.querySelector(`[data-testid=${t}]`); if (!b) return false; const r = b.getBoundingClientRect(); return r.width >= 43.5 && r.height >= 43.5 && r.left >= q.left - 1 && r.right <= q.right + 1 && r.bottom <= q.bottom + 1; };
                      const bar = document.querySelector('[data-testid=tab-bar]'); const br = bar ? bar.getBoundingClientRect() : null; const barTop = br && br.height && br.width > br.height ? br.top : innerHeight;
                      return { inside: q.left >= 0 && q.top >= 0 && q.right <= innerWidth + 0.5 && q.bottom <= Math.min(innerHeight, barTop) + 0.5, leave: has('pub-window-leave'), back: has('pub-window-open'), mic: !!document.querySelector('[data-testid=pub-window-mic]'), time: !!document.querySelector('[data-testid=pub-window-time]'), stage: !!document.querySelector('[data-testid=pub-room]') };
                    }""")
                    if not v:
                        problems.append('the Live did not go to the floating player')
                    else:
                        if not v['inside']:
                            problems.append('the Live window runs off the screen or covers the bottom bar')
                        if not (v['leave'] and v['back'] and v['time']):
                            problems.append(f'the Live window needs Leave, Back to YuhShi and the time: {v}')
                        if v['mic']:
                            problems.append('a viewer sends no sound, so the Live window has no Mute')
                        if v['stage']:
                            problems.append('the Live stage stayed open under its window')
                if name == 'float-call':
                    # Mute and Back to YuhShi come with a tap on the window; Leave and the time never hide.
                    if page.get_by_test_id('now-window-open').count() == 0:
                        page.get_by_test_id('now-window-picture').click(position={'x': 20, 'y': 60}, force=True)
                        page.wait_for_timeout(300)
                    c = page.evaluate("""() => {
                      const e = document.querySelector('[data-testid=now-window]'); if (!e) return null;
                      const q = e.getBoundingClientRect(); const has = (t) => { const b = document.querySelector(`[data-testid=${t}]`); if (!b) return false; const r = b.getBoundingClientRect(); return r.width >= 43.5 && r.height >= 43.5 && r.left >= q.left - 1 && r.right <= q.right + 1 && r.bottom <= q.bottom + 1; };
                      const bar = document.querySelector('[data-testid=tab-bar]'); const br = bar ? bar.getBoundingClientRect() : null; const barTop = br && br.height && br.width > br.height ? br.top : innerHeight;
                      return { inside: q.left >= 0 && q.top >= 0 && q.right <= innerWidth + 0.5 && q.bottom <= Math.min(innerHeight, barTop) + 0.5, said: !!document.querySelector('[data-testid=now-call-on]'), leave: has('now-window-leave'), mic: has('now-window-mic'), back: has('now-window-open'), time: /^\\d+:\\d\\d$/.test((document.querySelector('[data-testid=now-window-time]') || {}).textContent || ''), stage: !!document.querySelector('[data-testid=now-tools]') };
                    }""")
                    if not c:
                        problems.append('the call did not go to the floating player')
                    else:
                        if not c['inside']:
                            problems.append('the call window runs off the screen')
                        if not (c['leave'] and c['mic'] and c['back'] and c['time']):
                            problems.append(f'the call window needs Leave, Mute, Back to YuhShi and the time, whole in the window: {c}')
                        if c['stage']:
                            problems.append('the call stage stayed open under its window')
                        if not c['said']:
                            problems.append('the YuhHop screen does not say a call is on in the small player')
                        page.get_by_test_id('now-window-open').click()
                        page.get_by_test_id('now-tools').wait_for()
                        # The call outlives its screen: in the window, another tab and back, and it is still on.
                        small_player(page)
                        page.get_by_test_id('now-window').wait_for()
                        page.get_by_test_id('tab-profile').click()
                        page.wait_for_timeout(500)
                        if page.get_by_test_id('now-window').count() == 0 or page.get_by_test_id('now-window-leave').count() == 0:
                            problems.append('the call ended, or lost Leave, when its screen was left')
                        page.go_back()
                        page.get_by_test_id('now-call-on').wait_for()
                        page.get_by_test_id('now-window-picture').click(position={'x': 20, 'y': 60}, force=True)
                        page.get_by_test_id('now-window-open').click()
                        page.get_by_test_id('now-tools').wait_for()
                        # Back in the window for the picture and the checks that follow.
                        small_player(page)
                        page.get_by_test_id('now-window').wait_for()
                        page.wait_for_timeout(400)
                if setup == 'float-desktop':
                    own = page.evaluate("""() => {
                      const w = window.documentPictureInPicture && window.documentPictureInPicture.window; if (!w) return null;
                      const d = w.document; const b = [...d.querySelectorAll('button')];
                      return { buttons: b.map((x) => x.getAttribute('aria-label')), unnamed: b.filter((x) => !x.getAttribute('aria-label')).length, small: b.filter((x) => x.getBoundingClientRect().width < 43.5 || x.getBoundingClientRect().height < 43.5).length, video: !!d.querySelector('video[src]'), line: !!d.querySelector('input[type=range]'), title: d.title, wide: d.documentElement.scrollWidth <= w.innerWidth + 1 };
                    }""")
                    inapp = page.get_by_test_id('mini-player').count()
                    if width >= 1024 and page.evaluate('() => !!window.documentPictureInPicture'):
                        if not own:
                            problems.append('the computer window of the floating player did not open')
                        else:
                            if len(own['buttons']) != 8 or own['unnamed'] or own['small']:
                                problems.append(f'the computer window needs 8 named buttons of at least 44: {own}')
                            if not own['video'] or not own['line'] or not own['title'].startswith('YuhShi'):
                                problems.append(f'the computer window lacks its video, line or title: {own}')
                            if not own['wide']:
                                problems.append('the computer window scrolls sideways')
                            if inapp:
                                problems.append('the in-app window stayed open beside the computer window')
                    elif not inapp:
                        problems.append('the floating player did not open')
                if setup in ('mini-player', 'float-upright', 'float-buttons', 'float-large'):
                    f = page.evaluate("""() => {
                      const e = document.querySelector('[data-testid=mini-player]'); if (!e) return null;
                      const q = e.getBoundingClientRect();
                      const bar = document.querySelector('[data-testid=tab-bar]'); const b = bar ? bar.getBoundingClientRect() : null;
                      const overBar = !!b && b.width > innerWidth / 2 && q.bottom > b.top + 1 && q.top < b.bottom;
                      return { left: q.left, top: q.top, right: q.right, bottom: q.bottom, w: q.width, h: q.height, vw: innerWidth, vh: innerHeight, overBar, shape: e.dataset.shape, buttons: e.dataset.buttons };
                    }""")
                    if not f:
                        problems.append('the floating player did not open')
                    else:
                        if f['left'] < 0 or f['top'] < 0 or f['right'] > f['vw'] + 0.5 or f['bottom'] > f['vh'] + 0.5:
                            problems.append(f'the floating player runs off the screen: {f}')
                        if f['overBar']:
                            problems.append('the floating player covers the bottom bar')
                        want = 'wide' if setup == 'mini-player' else 'upright'
                        if f['shape'] != want:
                            problems.append(f"the floating player is {f['shape']}, not {want}")
                        if abs(f['w'] / f['h'] - (16 / 9 if want == 'wide' else 0.563)) > 0.25:
                            problems.append(f"the floating player lost the video's shape: {f['w']} by {f['h']}")
                        if setup == 'float-buttons' and f['buttons'] != 'shown':
                            problems.append('a tap did not show the floating player\'s buttons')
                        if setup == 'float-large' and f['w'] < min(200, f['vw'] - 30):
                            problems.append(f"the handle did not make the floating player bigger: {f['w']}")
                if setup in YARN_SETUPS and setup != 'strip-rings':
                    if page.evaluate("() => !!document.querySelector('[data-testid^=watch-vid_]')"):
                        problems.append('a YuhYarn opened in the YuhGlint player')
                    # Its own screen: the app's bottom bar never shows through or over it.
                    if page.evaluate("() => [...document.querySelectorAll('[data-testid=tab-bar] [role=tab]')].some((t) => { const q = t.getBoundingClientRect(); const h = q.width ? document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2) : null; return h && h.closest('[data-testid=tab-bar]'); })"):
                        problems.append('the bottom bar shows over the YuhYarn player')
                    if setup == 'yarn-held':
                        # The play screen's holds apply here too (owner, 2026-12-23): the middle opens the controls circle.
                        if page.get_by_test_id('video-controls').count() == 0:
                            problems.append('holding the middle of a YuhYarn did not open the controls circle')
                        if page.locator('[data-testid=video-controls] [data-testid*=lock]').count():
                            problems.append('the YuhYarn player has no locked mode, so its circle has no Lock')
                        page.mouse.up()
                    if setup == 'strip-person':
                        segs = page.evaluate("() => [...document.querySelectorAll('[data-testid^=yarn-progress-]')].filter((e) => /-\\d+$/.test(e.dataset.testid)).length")
                        if segs != 2:
                            problems.append(f'expected 2 progress segments for 2 YuhYarns, found {segs}')
                        # Owner, 2026-12-23: "playing but the progress knob not moving". The spark follows the video, a
                        # tap or a drag along the segments seeks, and the play screen's holds work here.
                        yv = "document.querySelector('[data-testid=yarn-card] video')"
                        state = "() => { const v = " + yv + "; const s = document.querySelector('[data-testid=yarn-progress-spark]'); const full = [...document.querySelectorAll('[data-testid^=yarn-progress-]')].filter((e) => /-\\d+$/.test(e.dataset.testid)).map((e) => e.dataset.fill); return { left: s ? parseFloat(s.style.left) : null, share: v && v.duration ? v.currentTime / v.duration : null, rate: v ? v.playbackRate : null, paused: v ? v.paused : null, fills: full, path: !!(s && s.querySelector('path')) }; }"
                        page.wait_for_timeout(1500)
                        a = page.evaluate(state)
                        if a['share'] is None:
                            problems.append('no playing video in the YuhYarn player to check its spark with')
                        else:
                            if not a['path']:
                                problems.append('the YuhYarn playhead is not the Orbit spark')
                            if not a['left'] or a['left'] <= 0 or abs(a['left'] / 100 - a['share']) > 0.08:
                                problems.append(f"the spark does not follow the YuhYarn: at {a['left']}% while the video is at {a['share']}")
                            row = page.get_by_test_id('yarn-progress').bounding_box()
                            seg = (row['width'] - 4) / 2
                            ry = row['y'] + row['height'] / 2
                            # A tap at 60% of the first segment goes there.
                            page.mouse.click(row['x'] + seg * 0.6, ry)
                            page.wait_for_timeout(500)
                            b = page.evaluate(state)
                            if b['share'] is None or abs(b['share'] - 0.6) > 0.12 or b['fills'] != ['playing', 'empty']:
                                problems.append(f'a tap at 60% of the YuhYarn segment left it at {b}')
                            # A drag pulls the spark, which grows under the finger, and the YuhYarn waits meanwhile.
                            page.mouse.move(row['x'] + seg * 0.6, ry)
                            page.mouse.down()
                            for k in range(1, 6):
                                page.mouse.move(row['x'] + seg * (0.6 - 0.4 * k / 5), ry)
                                page.wait_for_timeout(100)
                            mid = page.evaluate("() => ({ size: document.querySelector('[data-testid=yarn-progress-spark]')?.dataset.size, scrub: document.querySelector('[data-testid=yarn-progress]')?.dataset.scrub })")
                            page.mouse.up()
                            page.wait_for_timeout(500)
                            c = page.evaluate(state)
                            if mid != {'size': 'dragging', 'scrub': 'dragging'}:
                                problems.append(f'the spark did not grow under the finger: {mid}')
                            if c['share'] is None or abs(c['share'] - 0.2) > 0.12:
                                problems.append(f'dragging the spark to 20% left the YuhYarn at {c}')
                            if c['paused']:
                                problems.append('the YuhYarn stayed paused after the spark was let go')
                            # Holding the end side plays at twice the speed, with its symbol; letting go puts it back.
                            card2 = page.get_by_test_id('yarn-card').bounding_box()
                            page.mouse.move(card2['x'] + card2['width'] * 0.88, card2['y'] + card2['height'] * 0.5)
                            page.mouse.down()
                            page.wait_for_timeout(600)
                            h = page.evaluate(state)
                            pill = page.get_by_test_id('play-pill').count()
                            page.mouse.up()
                            page.wait_for_timeout(300)
                            h2 = page.evaluate(state)
                            if h['rate'] != 2 or not pill or h2['rate'] != 1:
                                problems.append(f"holding the end side should play at 2x with its symbol, then go back: {h['rate']}, pill {pill}, after {h2['rate']}")
                            if h2['fills'] != ['playing', 'empty']:
                                problems.append(f'letting go of a hold moved to another YuhYarn: {h2}')
                            # Holding the start side steps back.
                            page.mouse.move(card2['x'] + card2['width'] * 0.1, card2['y'] + card2['height'] * 0.5)
                            page.mouse.down()
                            page.wait_for_timeout(1400)
                            page.mouse.up()
                            page.wait_for_timeout(300)
                            r2 = page.evaluate(state)
                            if r2['share'] is None or r2['share'] >= h2['share']:
                                problems.append(f"holding the start side did not step back: {h2['share']} then {r2['share']}")
                            # A tap on the second segment opens that YuhYarn.
                            page.mouse.click(row['x'] + seg + 4 + seg * 0.5, ry)
                            page.wait_for_timeout(900)
                            d = page.evaluate(state)
                            if d['fills'][:1] != ['full'] or d['fills'][1:] not in (['playing'], ['full']):
                                problems.append(f'a tap on the second segment did not open the second YuhYarn: {d}')
                            # Back to the first for the picture.
                            page.mouse.click(row['x'] + seg * 0.3, ry)
                            page.wait_for_timeout(700)
                if setup == 'strip-rings':
                    rings = page.evaluate("() => ['usr_01JD3Z8K7Q2M4N5P6R7S8T9VA1', 'usr_01JD3Z8K7Q2M4N5P6R7S8T9VA2', 'usr_go1'].map((u) => document.querySelector(`[data-testid=yarn-${u}] [data-ring]`)?.dataset.ring ?? null)")
                    if rings != ['new', 'watched', 'live']:
                        problems.append(f'strip rings should be new, watched, live in time order: {rings}')
                if setup == 'sideways' and page.get_by_test_id('video-zone-sideways').count():
                    page.evaluate("() => document.querySelector('video')?.play?.().catch(() => undefined)")
                    row = "(() => { const e = document.querySelector('[data-testid=video-sideways-row]'); const t = document.querySelector('[data-testid=video-zone-top]'); return e && t ? [getComputedStyle(e).opacity, getComputedStyle(t).opacity] : null; })()"
                    page.wait_for_timeout(300)
                    if page.evaluate("() => { const v = document.querySelector('video'); return !!v && !v.paused; }"):
                        try:
                            page.wait_for_function(f"() => {{ const t = {row}; return t && t[0] === '0' && t[1] === '0'; }}", timeout=7000)
                        except Exception:
                            problems.append(f'sideways details did not fade away while the video played: {page.evaluate(row)}')
                if setup == 'video-wide-scrub' and page.get_by_test_id('watch-page-line-tools').count():
                    vid = "document.querySelector('[data-testid^=\"watch-vid\"] video')"
                    page.evaluate(f"() => {vid}?.play?.().catch(() => undefined)")
                    tools = "(() => { const e = document.querySelector('[data-testid=watch-page-line-tools]'); return e ? [getComputedStyle(e).opacity, Math.round(e.getBoundingClientRect().height)] : null; })()"
                    try:
                        page.wait_for_function(f"() => {{ const t = {tools}; return t && t[0] === '0' && t[1] === 0; }}", timeout=6000)
                    except Exception:
                        problems.append(f'details over the wide video did not fade away while it played: {page.evaluate(tools)}')
                    # A tap brings them back and the video keeps playing.
                    line = page.get_by_test_id('video-progress').first.bounding_box()
                    vp = page.viewport_size
                    spot = (vp['width'] / 2, line['y'] - 60)
                    page.wait_for_timeout(400)
                    if width < 1024:
                        page.touchscreen.tap(*spot)
                    else:
                        page.mouse.click(*spot)
                    page.wait_for_timeout(400)
                    back = page.evaluate("(() => { const e = document.querySelector('[data-testid=watch-page-top]'); return e ? [getComputedStyle(e).opacity] : null; })()")
                    if not back or back[0] != '1':
                        problems.append(f'a tap did not bring the details back: {back}')
                    if page.evaluate(f"() => {vid}?.paused"):
                        problems.append('the tap that brought the details back paused the video')
                    # Pulling the knob along the line moves the video there: with a finger where there is touch, else with the
                    # mouse. To 30%, where playing on by itself never brings a video that has been on for seconds; and the video
                    # on the stage, read as it lands (until 2026-12-30 this read a hidden one that was loading ahead).
                    # (On a very small video the line moves when the details come back, so it is read again.)
                    line = page.get_by_test_id('video-progress').first.bounding_box()
                    y = line['y'] + line['height'] / 2
                    page.evaluate(f"() => {{ const v = {vid}; window.__landed = null; v?.addEventListener('seeking', () => {{ window.__landed = v.currentTime / v.duration; }}); }}")
                    finger = ctx.new_cdp_session(page) if width < 1024 else None
                    at = lambda kind, x=None: finger.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if x is None else [{'x': x, 'y': y}]})
                    if finger:
                        at('touchStart', line['x'] + 4)
                    else:
                        page.mouse.move(line['x'] + 4, y)
                        page.mouse.down()
                    for k in range(1, 9):
                        x = line['x'] + line['width'] * 0.3 * k / 8
                        at('touchMove', x) if finger else page.mouse.move(x, y)
                        page.wait_for_timeout(60)
                    at('touchEnd') if finger else page.mouse.up()
                    page.wait_for_timeout(500)
                    got = page.evaluate('() => window.__landed')
                    if got is None or abs(got - 0.3) > 0.05:
                        problems.append(f'pulling the knob to 30% left the video at {got}')
                    # One playhead on every player (owner, 2026-12-23): the video line carries the Orbit spark too.
                    if not page.evaluate("() => { const k = document.querySelector('[data-testid=video-progress-knob]'); return !!(k && k.dataset.spark && k.querySelector('path')); }"):
                        problems.append('the video line does not carry the Orbit spark as its knob')
                if setup in ('comments-search', 'comments-search-short'):
                    problems += page.evaluate(CLIP_CHECK, 'comment-picker-vid_V1-search')
                if setup == 'create-live-now-keyboard':
                    late = page.evaluate(KEYBOARD_CHECK, 'create-live-now-choices-learning-search')
                    if late:
                        # Say whether more time would have brought it back (a slow machine) or not (a real miss).
                        page.wait_for_timeout(1500)
                        later = page.evaluate(KEYBOARD_CHECK, 'create-live-now-choices-learning-search')
                        late = [x + (' (still after 1.5 s more: ' + later[0] + ')' if later else ' (in view 1.5 s later)') for x in late]
                    problems += late
                if setup in ('event-room-audience', 'event-room-host', 'event-room-invited'):
                    # The event room: Leave, Sound, Report and Block on the screen; pictures never under a tool or each
                    # other, all the same size; notes never over the stage.
                    problems += page.evaluate("""() => {
                      const out = [];
                      const tools = ['event-leave', 'now-report', 'now-block', 'call-sound'];
                      const box = (id) => document.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect();
                      const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
                      for (const id of tools) {
                        const b = box(id);
                        if (!b) { out.push('event: ' + id + ' missing'); continue; }
                        if (b.bottom > window.innerHeight + 1 || b.top < -1 || b.right > window.innerWidth + 1 || b.left < -1) out.push('event: ' + id + ' off the screen');
                      }
                      const area = box('event-stage');
                      // The stage clips (and scrolls when the pictures can't all fit): only what shows of each counts.
                      const clip = (r) => (area ? { left: r.left, right: r.right, top: Math.max(r.top, area.top), bottom: Math.min(r.bottom, area.bottom), width: r.width, height: r.height } : r);
                      const tiles = [...document.querySelectorAll('[data-testid^="event-tile-"]')].map((t) => ({ id: t.dataset.testid, r: clip(t.getBoundingClientRect()) })).filter((t) => t.r.bottom > t.r.top);
                      if (!tiles.length) out.push('event: no pictures');
                      for (const t of tiles) {
                        for (const id of tools) { const b = box(id); if (b && hit(t.r, b)) out.push('event: ' + t.id + ' under ' + id); }
                        for (const u of tiles) if (u !== t && hit(t.r, u.r)) out.push('event: ' + t.id + ' over ' + u.id);
                        if (t.r.width < 40) out.push('event: ' + t.id + ' too small');
                      }
                      const ws = tiles.map((t) => Math.round(t.r.width)), hs = tiles.map((t) => Math.round(t.r.height));
                      if (Math.max(...ws) - Math.min(...ws) > 1 || Math.max(...hs) - Math.min(...hs) > 1) out.push('event: pictures not the same size');
                      const mid = box('call-middle');
                      if (mid && area && hit(mid, area)) out.push('event: the notes cover the stage');
                      if (mid) for (const id of tools) { const b = box(id); if (b && hit(mid, b)) out.push('event: the notes cover ' + id); }
                      return [...new Set(out)];
                    }""")
                if setup in ('group-ringing', 'group-call', 'group-overlay', 'group-ten'):
                    # G-YuhGo: Leave, Report, Block, Mic, Camera and Sound on the screen; every picture inside the pictures'
                    # space, never over another or a tool; in Grid every picture the same size (equal presence).
                    problems += page.evaluate("""(grid) => {
                      const out = [];
                      const tools = ['group-leave', 'now-report', 'now-block', 'call-mic', 'call-camera', 'call-sound'];
                      const box = (id) => document.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect();
                      const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
                      for (const id of tools) {
                        const b = box(id);
                        if (!b) { out.push('group: ' + id + ' missing'); continue; }
                        if (b.bottom > window.innerHeight + 1 || b.top < -1 || b.right > window.innerWidth + 1 || b.left < -1) out.push('group: ' + id + ' off the screen');
                      }
                      const area = box('group-pictures');
                      // When the pictures scroll (too many for the space at their smallest), only what shows of each counts.
                      const scrolls = Boolean(document.querySelector('[data-testid="group-pictures-scroll"]'));
                      const clip = (r) => (scrolls && area ? { left: r.left, right: r.right, top: Math.max(r.top, area.top), bottom: Math.min(r.bottom, area.bottom), width: r.width, height: r.height } : r);
                      const tiles = [...document.querySelectorAll('[data-testid^="group-tile-"]')].map((t) => ({ id: t.dataset.testid, r: clip(t.getBoundingClientRect()) })).filter((t) => t.r.bottom > t.r.top);
                      if (!tiles.length) out.push('group: no pictures');
                      for (const t of tiles) {
                        // Overlay's strip scrolls sideways, so only Grid keeps every picture inside side to side.
                        if (area && (t.r.top < area.top - 1 || t.r.bottom > area.bottom + 1 || (grid && (t.r.left < area.left - 1 || t.r.right > area.right + 1)))) out.push('group: ' + t.id + ' outside the pictures');
                        if (scrolls && getComputedStyle(document.querySelector('[data-testid="group-pictures-scroll"]')).overflowY === 'visible') out.push('group: the pictures spill instead of scrolling');
                        for (const id of tools) { const b = box(id); if (b && hit(t.r, b)) out.push('group: ' + t.id + ' under ' + id); }
                        for (const u of tiles) if (u !== t && hit(t.r, u.r)) out.push('group: ' + t.id + ' over ' + u.id);
                        if (t.r.width < 40 || (!scrolls && t.r.height < 40)) out.push('group: ' + t.id + ' too small (' + Math.round(t.r.width) + 'x' + Math.round(t.r.height) + ')');
                      }
                      if (grid) {
                        const ws = tiles.map((t) => Math.round(t.r.width)), hs = tiles.map((t) => Math.round(t.r.height ?? (t.r.bottom - t.r.top)));
                        if (Math.max(...ws) - Math.min(...ws) > 1 || Math.max(...hs) - Math.min(...hs) > 1) out.push('group: pictures not the same size');
                      }
                      const mid = box('call-middle');
                      if (mid) for (const id of tools) { const b = box(id); if (b && hit(mid, b)) out.push('group: the middle covers ' + id); }
                      if (mid && area && hit(mid, area)) out.push('group: the middle covers the pictures');
                      return [...new Set(out)];
                    }""", setup != 'group-overlay')
                if name != 'float-call' and ((setup or '').startswith('now-yuhcheck') or setup in ('go-call', 'go-ringing', 'go-break', 'go-they-break', 'go-video-used', 'go-wrap', 'go-weak-soon', 'go-weak-on', 'go-weak-them', 'now-call', 'now-call-ready', 'create-live-now-call')):
                    # YuhCheck is never a safety tool (MVP2 6.6): nothing in the middle of a call covers Leave, Report,
                    # Block, Mic, Camera, Sound or Next, and they are all there.
                    problems += page.evaluate("""() => {
                      const out = [];
                      const mid = ['yuhcheck', 'yuhcheck-card', 'call-break', 'call-they-break', 'go-video-used', 'call-wrap', 'call-weak-soon', 'call-keep-video', 'call-weak-on', 'call-video-again'].map((id) => document.querySelector('[data-testid="' + id + '"]')).filter(Boolean);
                      const tools = ['now-end', 'now-report', 'now-block', 'call-mic', 'call-camera', 'call-sound', 'now-next'];
                      for (const id of tools.slice(0, 6)) if (!document.querySelector('[data-testid="' + id + '"]')) out.push('call: ' + id + ' missing');
                      // One tap away means on the screen, never pushed past its edge by what is in the middle.
                      for (const id of tools) {
                        const t = document.querySelector('[data-testid="' + id + '"]');
                        if (!t) continue;
                        const b = t.getBoundingClientRect();
                        if (b.bottom > window.innerHeight + 1 || b.top < -1 || b.right > window.innerWidth + 1 || b.left < -1) out.push('call: ' + id + ' off the screen');
                      }
                      // What can be seen of the middle: its own scrolling space clips anything taller.
                      const space = document.querySelector('[data-testid="call-middle"]')?.getBoundingClientRect();
                      const middle = document.querySelector('[data-testid="call-middle"]');
                      if (middle && getComputedStyle(middle).overflowY === 'visible') out.push('call: the middle does not keep its content inside');
                      for (const m of mid) {
                        const r = m.getBoundingClientRect();
                        const a = space ? { left: Math.max(r.left, space.left), right: Math.min(r.right, space.right), top: Math.max(r.top, space.top), bottom: Math.min(r.bottom, space.bottom) } : r;
                        for (const id of tools) {
                          const t = document.querySelector('[data-testid="' + id + '"]');
                          if (!t) continue;
                          const b = t.getBoundingClientRect();
                          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('call: ' + m.dataset.testid + ' covers ' + id);
                        }
                      }
                      return out;
                    }""")
                if setup in ('now-call', 'now-call-ready', 'create-live-now-call') and name != 'float-call':
                    # Pass-through standard (owner, 2026-12-11): the call's menus are white on dark glass in both themes,
                    # straight on the picture, with the same pill as Add sound and glass tiles; no light circles.
                    problems += page.evaluate("""() => {
                      const out = [];
                      const who = document.querySelector('[data-testid="now-who"]');
                      // The name's own words (the country after it is the softer white of the same pill).
                      const words = who && [...who.querySelectorAll('*')].find((n) => [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()));
                      if (!words) out.push('pass-through: no name pill');
                      else if (getComputedStyle(words).color !== 'rgb(255, 255, 255)') out.push('pass-through: name pill not white on the picture (' + getComputedStyle(words).color + ')');
                      for (const id of ['now-end', 'now-tools']) if (!document.querySelector('[data-testid="' + id + '"]')) out.push('pass-through: no ' + id);
                      const end = document.querySelector('[data-testid="now-end"]')?.getBoundingClientRect();
                      if (end && end.top > window.innerHeight / 3) out.push('pass-through: End is not the close at the top');
                      return out;
                    }""")
                tag = f'{name}-{width}-{scheme}-{lang}' + (f'-x{zoom}' if zoom != 1 else '')
                page.screenshot(path=os.path.join(OUT, tag + '.png'), full_page=False)
                # Your own small picture in a call: its words and button stay inside it (2026-12-24: at 360 px, 200% text they ran out of it).
                if page.evaluate("""() => [...document.querySelectorAll('[data-testid^="now-camera-"]:not([data-testid="now-camera-retry"])')].some((t) => { const b = t.getBoundingClientRect(); return b.width > 0 && [...t.querySelectorAll('*')].some((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && (r.top < b.top - 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1 || r.right > b.right + 1); }); })"""):
                    problems.append('the words in your own picture run out of it')
                # The ＋ never lies over the tabs beside it (2026-12-24: over a video at 360 px, 200% text it covered half of two). Pages are named tab-home-…, tabs are not.
                if page.evaluate("""() => { const m = document.querySelector('[data-testid="create-mark"]')?.getBoundingClientRect(); if (!m || !m.width) return false; return [...document.querySelectorAll('[data-testid^="tab-"]:not([data-testid="tab-create"]):not([data-testid^="tab-dot-"]):not([data-testid^="tab-home-"]) svg')].some((e) => { if (e.closest('[data-testid^="tab-dot-"], [data-testid="tab-create"]')) return false; const r = e.getBoundingClientRect(); return r.width > 0 && Math.min(m.right, r.right) - Math.max(m.left, r.left) > 1 && Math.min(m.bottom, r.bottom) - Math.max(m.top, r.top) > 1; }); }"""):
                    problems.append('the ＋ button covers a tab beside it')
                errs = [e for e in errors if 'Failed to load resource' not in e]
                if problems or errs:
                    report.append({'state': tag, 'problems': problems, 'console': errs[:3]})
                    # Said at once too: a run that is stopped half way (a time limit, a crash) keeps what it found.
                    print('L20 found:', report[-1], flush=True)
                ctx.close()
                DONE.add((name, width, scheme, lang, zoom))

        # Keyboard only: every control on the sign-in screen is reachable and shows focus.
        ctx = browser.new_context(viewport={'width': 390, 'height': 800})
        page = ctx.new_page()
        page.route('**/v1/**', FakeApi(signed_in=False).handle)
        page.goto(base + '/signin')
        page.wait_for_timeout(900)
        seen = []
        for _ in range(14):
            page.keyboard.press('Tab')
            seen.append(page.evaluate("() => { const a = document.activeElement; const o = getComputedStyle(a); return (a.getAttribute('aria-label') || a.textContent || a.tagName).trim().slice(0, 30) + (o.outlineStyle !== 'none' || o.boxShadow !== 'none' ? '' : ' [no focus ring]'); }"))
        report.append({'keyboard-signin': seen})
        ctx.close()
        browser.close()
    httpd.shutdown()
    with open(os.path.join(OUT, 'report.json'), 'w') as f:
        json.dump(report, f, indent=1, ensure_ascii=False)
    print(json.dumps(report, indent=1, ensure_ascii=False))


def run():
    while True:
        before = len(CRASHED)
        try:
            checks()
            return
        except Exception:
            if len(CRASHED) == before or len(CRASHED) > 6 or CRASHED.count(CRASHED[-1]) >= 3:
                raise
            print(f'L20 goes on in a new browser after the crash; {len(DONE)} checked so far.', flush=True)


run()

if __name__ == '__main__' and os.environ.get('L20_CI'):
    failing = [r for r in json.load(open(os.path.join(OUT, 'report.json'))) if 'state' in r]
    for f in failing:
        print('L20 problem:', f)
    sys.exit(1 if failing else 0)
