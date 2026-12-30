"""Screen checks of a call coming in (registers/calls.v1.json incoming; owner, 2026-12-25): the banner, the full screen, Reply,
a second call, a call that goes on here, and what is asked before it rings."""
import os
P = 'incoming-'
STATES = [(P + n, '/', True, P + n) for n in ('banner', 'more', 'full', 'full-group', 'reply', 'look', 'moving', 'moving-group', 'offer-group', 'second', 'glow', 'locked', 'locked-hidden', 'locked-call', 'locked-group')]
STATES += [(P + n, '/discover', True, P + n) for n in ('ask', 'ask-group')]
STATES += [(P + 'person', '/settings/notifications/sounds', True, P + 'person'), (P + 'easy', '/settings/notifications', True, P + 'easy')]
AMARA = {'userId': 'usr_go2', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'country': 'BR', 'languages': ['ig', 'en', 'pt']}
KOFI = {'userId': 'usr_go1', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'country': 'GH', 'languages': ['en']}


def go(cid, other, ringing=True, **more):
    return {'id': cid, 'kind': 'go', 'ringing': ringing, 'youCalled': False, 'answeredAt': None if ringing else '2026-12-25T10:00:00.000Z', 'startedAt': '2026-12-25T10:00:00.000Z', 'other': other, 'youReady': True,
            'theyReady': True, 'youBreak': False, 'theyBreak': False, 'videoSecondsLeft': 3600, 'ended': None, 'makesOffer': False, 'about': 'question', 'line': 0, 'movedAway': False, **more}


def night():
    """A country with one time where it is night whenever this runs."""
    from datetime import datetime, timezone
    h = datetime.now(timezone.utc).hour + datetime.now(timezone.utc).minute / 60
    return next(c for c, o in (('FJ', 12), ('JP', 9), ('IN', 5.5), ('GH', 0), ('PE', -5)) if not 5.9 <= (h + o) % 24 < 22.1)


def answer(api, method, path, req):
    setup = getattr(api, 'setup', None) or ''
    if not setup.startswith(P):
        return None
    n = setup[len(P):]
    answered = getattr(api, 'incoming_answered', None)
    if path == '/v1/go/ringing':
        call = invite = moving = None
        if n in ('banner', 'more', 'full', 'reply', 'look', 'glow', 'locked', 'locked-hidden') or (n == 'locked-call' and not answered):
            call = go('cal_i1', AMARA)
        elif n == 'full-group':
            invite = {'roomId': 'rom_g1', 'host': AMARA, 'others': 3, 'about': 'talk'}
        elif n in ('offer-group', 'locked-group') and not answered:
            invite = {'roomId': 'rom_g1', 'host': AMARA, 'others': 3, 'about': None}
        elif n == 'moving':
            moving = go('cal_i3', AMARA, False)
        elif n == 'second':
            call = go('cal_i2', AMARA) if answered else go('cal_i1', KOFI)
        return 200, {'ok': True, 'call': call, 'invite': invite, 'moving': moving, 'movingRoom': {'roomId': 'rom_g1'} if n == 'moving-group' else None}
    if n in ('offer-group', 'locked-group') and path.endswith('/join'):
        api.incoming_answered = True
        return None
    if n == 'offer-group' and path.endswith('/move'):
        return 200, {'ok': True, 'until': '2099-01-01T00:00:00.000Z'}
    if path.endswith('/answer'):
        api.incoming_answered = True
        return 200, {'ok': True, 'call': go('cal_i1', KOFI, False)}
    if path == '/v1/now/call' and n in ('second', 'locked-call'):
        return 200, {'ok': True, 'call': go('cal_i1', KOFI, False) if answered else None, 'signals': []}
    if path == '/v1/go/people':
        return 200, {'ok': True, 'people': [{**KOFI, 'country': night()}, AMARA]}
    return None


def prepare(page, setup):
    if not setup or not setup.startswith(P):
        return
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n in ('ask', 'ask-group'):
        tid('tab-create').click()
        tid('create').wait_for()
        page.keyboard.press('4')
        tid('create-live').wait_for()
        if tid('create-live-way').get_by_role('radio').count() == 0:
            tid('create-live-way-menu').click()
        tid('create-live-way').get_by_role('radio').nth(2 if n == 'ask' else 3).click()
        tid('create-live-people').click()
        tid('create-people').wait_for()
        if n == 'ask':
            tid('go-call-usr_go1').click()
            tid('go-ask-night').wait_for()
            tid('go-about-question').click()
        else:
            tid('group-choose-usr_go1').click()
            tid('go-about-talk').click()
    elif n == 'person':
        tid('tones-add-person').click()
        tid('tones-pick-usr_go2').click()
        tid('tones-sheet').wait_for()
    elif n == 'easy':
        tid('easy-glow').wait_for()
        tid('easy-glow').click()
        tid('easy-glow').scroll_into_view_if_needed()
    elif n in ('moving', 'moving-group'):
        tid('go-moving').wait_for(timeout=10000)
    elif n.startswith('locked'):
        # What a locked Android phone shows (src/calls/phone.ts): the page draws it when it next hears of the call.
        page.evaluate("hidden => { globalThis.__yuhPhone = { ringing: null, named: !hidden, locked: true }; }", n == 'locked-hidden')
        tid('go-incoming-full').wait_for(timeout=10000)
        tid('lock-cover').wait_for(state='attached')
        if n in ('locked-call', 'locked-group'):
            tid('go-swipe').focus()
            page.keyboard.press('Enter')
            tid('locked-call').wait_for(timeout=10000)
    else:
        tid('go-incoming').wait_for(timeout=10000)
        if n == 'offer-group':
            tid('go-answer').click()
            tid('group-call').wait_for(timeout=10000)
            tid('group-tile-usr_go1').wait_for(timeout=8000)
            if tid('call-move').count() == 0:
                tid('group-more').click()
                tid('group-more-sheet').wait_for()
            tid('call-move').click()
            tid('call-moving').wait_for()
        if n in ('more', 'reply'):
            tid('go-more').click()
            tid('go-choices').wait_for()
        if n == 'reply':
            tid('go-reply').click()
            tid('go-reply-sheet').wait_for()
        if n in ('full', 'full-group', 'look'):
            tid('go-full').click()
            tid('go-actions').wait_for()
        if n == 'look':
            # WebKit has no camera on the check machines, and YuhShi saying so (rightly) ends the hold: a drawn one for this step.
            # Set on the prototype: WebKit makes `navigator.mediaDevices` anew when nothing holds it, and what was put on it is gone.
            page.evaluate("""() => { MediaDevices.prototype.getUserMedia = async () => {
              const c = document.createElement('canvas'); c.width = 360; c.height = 450;
              const x = c.getContext('2d'); const draw = () => { x.fillStyle = '#1FA69A'; x.fillRect(0, 0, 360, 450); }; draw(); setInterval(draw, 100);
              return c.captureStream ? c.captureStream(10) : new MediaStream(); };
              delete navigator.mediaDevices.getUserMedia; }""")
            tid('go-look').hover()
            page.mouse.down()
            # The picture itself is checked where a drawn camera is certain; in WebKit the screen round it is.
            if os.environ.get('L20_BROWSER', 'chromium') != 'webkit':
                tid('go-myself-picture').wait_for()
        if n == 'second':
            tid('go-answer').click()
            tid('now-call').wait_for(timeout=10000)
            tid('go-incoming').wait_for(timeout=10000)
    page.wait_for_timeout(500)


def check(page, name):
    """Answer and Decline are always whole on the screen, and the banner never covers more than it needs."""
    if not name.startswith(P):
        return []
    n = name[len(P):]
    ids = {'banner': ['go-answer', 'go-decline'], 'more': ['go-answer', 'go-decline'], 'glow': ['go-answer', 'go-decline'], 'second': ['go-answer', 'go-decline'], 'full': ['go-full-answer', 'go-full-decline', 'go-full-reply'], 'full-group': ['go-full-answer', 'go-full-decline', 'go-full-reply'], 'look': ['go-full-answer'], 'moving': ['go-here', 'go-not-here'], 'locked': ['go-swipe', 'go-full-decline'], 'locked-hidden': ['go-swipe', 'go-full-decline'], 'locked-call': ['locked-leave', 'locked-mic', 'locked-camera', 'locked-sound', 'locked-unlock'], 'locked-group': ['locked-leave', 'locked-mic', 'locked-camera', 'locked-sound', 'locked-unlock']}.get(n, [])
    size = page.viewport_size
    out = []
    for i in ids:
        b = page.get_by_test_id(i).bounding_box()
        if not b or b['x'] < 0 or b['y'] < 0 or b['x'] + b['width'] > size['width'] + 0.5 or b['y'] + b['height'] > size['height'] + 0.5:
            out.append(f'{name}: {i} is not whole on the screen ({b})')
    return out
