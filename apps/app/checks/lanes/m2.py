"""Screen checks of build session M2 (YuhDrop, calls and the editor). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm2-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""
import datetime

# YuhCheck improvements (owner, 2026-12-23): the host's own check-in in YuhPub and in an event room, with No open.
# Each borrows l20.py's room for that host (`LIKE`) and changes only the clock, so the check-in is due as it opens.
STATES = [
    ('m2-yuhcheck-pub-host', '/keepups', True, 'm2-yuhcheck-pub-host'),
    ('m2-yuhcheck-event-host', '/world/events', True, 'm2-yuhcheck-event-host'),
    # YuhHop's places (B9): "Meet someone from <country>" chosen in YuhHop's own choices, the list searched.
    ('m2-hop-from', '/now', True, 'm2-hop-from'),
]
LIKE = {'m2-yuhcheck-pub-host': 'pub-host', 'm2-yuhcheck-event-host': 'event-room-host'}


def _iso(t):
    return t.strftime('%Y-%m-%dT%H:%M:%S.000Z')


def answer(api, method, path, req):
    mine = getattr(api, 'm2_setup', None)
    if mine is None and getattr(api, 'setup', None) in LIKE:
        # l20.py answers as for the borrowed room; this file remembers which state it really is.
        mine = api.m2_setup = api.setup
        api.setup = LIKE[mine]
        api.m2_t0 = datetime.datetime.now(datetime.timezone.utc)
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


def prepare(page, setup):
    if setup == 'm2-hop-from':
        page.get_by_test_id('now-start').click()
        page.get_by_test_id('now-choices-from-menu').click()
        page.get_by_test_id('now-choices-from-search').fill('Bra')
        page.get_by_test_id('now-choices-from-BR').click()
        page.get_by_test_id('now-choices-from-menu').scroll_into_view_if_needed()
        page.wait_for_timeout(400)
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


def check(page, name):
    if name == 'm2-hop-from':
        return page.evaluate(HOP_FROM)
    if name == 'm2-yuhcheck-pub-host':
        return page.evaluate(CHOICES, 'end-live')
    if name == 'm2-yuhcheck-event-host':
        return page.evaluate(CHOICES, 'end-everyone')
    return []
