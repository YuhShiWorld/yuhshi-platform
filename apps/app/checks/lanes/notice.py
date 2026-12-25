"""Screen checks of NOTICE: the Sounds screen, making a sound of your own, installing, and how much comes through (registers/notice.v1.json)."""
import io
import math
import struct
import wave

SOUNDS = '/settings/notifications/sounds'
P = 'notice-'
STATES = [(P + n, SOUNDS, True, P + n) for n in ('sounds', 'sheet', 'choose', 'editor', 'tools', 'made', 'bad-file')]
STATES += [(P + n, '/settings/notifications', True, P + n) for n in ('mode', 'quiet')]
STATES += [(P + 'install' + n, '/settings', True, P + 'install' + n) for n in ('', '-little', '-iphone', '-steps', '-none', '-here')]
WAYS = {'-iphone': 'ios', '-steps': 'mac', '-none': 'none', '-here': 'here'}


def rain(seconds=6, rate=22050):
    """A small melody with a pause in it, as a file someone would choose."""
    out = io.BytesIO()
    with wave.open(out, 'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        notes = [523, 659, 784, 0, 1046, 784]
        f.writeframes(b''.join(struct.pack('<h', int(12000 * math.exp(-3 * ((i / rate) % 1)) * math.sin(2 * math.pi * notes[int(i / rate) % 6] * i / rate))) for i in range(seconds * rate)))
    return out.getvalue()


def answer(api, method, path, req):
    setup = getattr(api, 'setup', None) or ''
    if not setup.startswith(P):
        return None
    if path == '/v1/me/push/tones':
        return 200, {'ok': True, 'tones': {}}
    if path in ('/v1/me/push', '/v1/me/push/prefs'):
        return 200, {'ok': True, 'key': 'BA', 'shared': False, 'letter': 'on', 'devices': [{'id': 'dev_1', 'kind': 'web', 'name': 'Chrome on Windows', 'here': True}],
                     'prefs': {'quiet': {'from': 22, 'to': 7}, 'names': True, 'sounds': True, 'start': None, 'saverRoundUps': False, 'week': 'off', 'roundUpHour': 18, 'holidayUntil': None, 'mode': 'important', 'callsQuiet': 'chosen'}}
    return None


def prepare(page, setup):
    if not setup or not setup.startswith(P):
        return
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n in ('mode', 'quiet'):
        page.add_init_script("window.__yuhPush = 'on'")
        page.reload()
        tid('push-on').wait_for()
        (tid('push-tones') if n == 'mode' else tid('push-calls-quiet-everyone')).last.scroll_into_view_if_needed()
    elif n.startswith('install'):
        way = WAYS.get(n[7:])
        page.add_init_script(f"window.__yuhDevice = {'{ memoryGb: 2 }' if n.endswith('little') else '{ memoryGb: 8 }'};" + (f"window.__yuhInstall = '{way}';" if way else "window.__yuhInstall = 'button';"))
        page.reload()
        tid('open-install').click()
        tid('install-sheet').first.wait_for()
        if n.endswith('steps') or n.endswith('iphone'):
            tid('install-go').click()
            tid('install-steps').wait_for()
    else:
        tid('tones-calls').wait_for()
        if n in ('sheet', 'choose', 'made'):
            tid('tones-calls').click()
            tid('tones-basic').wait_for()
        if n == 'choose':
            tid('tones-ours').get_by_text('Bell').or_(tid('tones-ours').get_by_text('جرس')).first.click()
        if n in ('editor', 'tools', 'made', 'bad-file'):
            with page.expect_file_chooser() as chosen:
                tid('tones-pick').last.click()
            chosen.value.set_files({'name': 'rain on the roof.wav', 'mimeType': 'audio/wav', 'buffer': b'nothing' if n == 'bad-file' else rain()})
            if n == 'bad-file':
                tid('tones-note').wait_for()
            else:
                tid('tone-wave').wait_for()
                tid('tone-preset-clear').click()
            if n == 'tools':
                tid('tone-more').click()
                tid('tone-name').wait_for()
                tid('tone-bass').scroll_into_view_if_needed()
            if n == 'made':
                tid('tone-save').click()
                tid('tones-mine').wait_for()
                tid('tones-mine').scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    out = []
    if name == P + 'made' and not page.get_by_test_id('tones-note').count():
        out.append('nothing says that the sound was saved')
    if name.startswith(P + 'install') and page.get_by_test_id('install-go').count():
        a, b = page.get_by_test_id('install-go').bounding_box(), page.get_by_test_id('install-no').bounding_box()
        # At 200% text the longer label may take two lines, so the widths decide.
        if a and b and abs(a['width'] - b['width']) > 1:
            out.append('Install and Not now are not the same size')
    return out
