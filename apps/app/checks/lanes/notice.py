"""Screen checks of NOTICE: the Sounds screen, making a sound of your own, installing, and how much comes through (registers/notice.v1.json)."""
import io
import json
from datetime import datetime, timedelta, timezone
import math
import struct
import wave

SOUNDS = '/settings/notifications/sounds'
P = 'notice-'
STATES = [(P + n, SOUNDS, True, P + n) for n in ('sounds', 'sheet', 'choose', 'editor', 'tools', 'made', 'bad-file', 'sets', 'set-on', 'favourite', 'kinds', 'kind', 'kind-end', 'join', 'joined', 'take', 'first-tap')]
STATES += [(P + n, '/settings/notifications', True, P + n) for n in ('mode', 'quiet')]
STATES += [(P + 'install' + n, '/settings', True, P + 'install' + n) for n in ('', '-little', '-iphone', '-steps', '-none', '-here')]
STATES += [(P + 'top' + n, '/notifications', True, P + 'top' + n) for n in ('', '-group', '-waiting', '-waiting-end', '-coming', '-offline')]
STATES += [(P + n, '/settings/notifications', True, P + n) for n in ('week', 'week-day', 'week-busy', 'calm')]
STATES += [(P + n, '/notifications', True, P + n) for n in ('fewer', 'fewer-done', 'undo-line')]
STATES += [(P + 'health' + n, '/settings/notifications', True, P + 'health' + n) for n in ('', '-held', '-wait', '-came', '-seen', '-unseen', '-blocked', '-samsung', '-iphone', '-off', '-offline')]
STATES += [(P + 'stopped', '/notifications', True, P + 'stopped')]
STATES += [(P + 'kindly' + n, '/settings/safety', True, P + 'kindly' + n) for n in ('', '-empty', '-problem', '-key', '-lost')]
STATES += [(P + 'kindly-chat', '/chat', True, P + 'kindly-chat')]
STATES += [(P + 'discreet' + n, '/settings/safety', True, P + 'discreet' + n) for n in ('', '-offline')]
STATES += [(P + 'cause' + n, '/notifications', True, P + 'cause' + n) for n in ('', '-sheet', '-calls', '-back')]
STATES += [(P + 'try' + n, '/settings/notifications', True, P + 'try' + n) for n in ('', '-quiet', '-waits', '-none', '-missing')]
STATES += [(P + 'try-' + n, '/notifications', True, P + 'try-' + n) for n in ('card', 'first')]
STATES += [(P + 'install' + n, '/settings', True, P + 'install' + n) for n in ('-inside', '-home-code')]
STATES += [(P + n, '/settings/notifications', True, P + n) for n in ('push-inside', 'phones-tecno', 'phones-xiaomi', 'phones-other', 'phones-ask')]
STATES += [(P + 'signin' + n, '/signin', False, P + 'signin' + n) for n in ('-inside', '-inside-sheet', '-home', '-code', '-code-wrong')]
STATES += [(P + 'install-' + n, '/settings', True, P + 'install-' + n) for n in ('phone-none', 'phone-lite')]
STATES += [(P + 'no-service' + n, '/settings/notifications', True, P + 'no-service' + n) for n in ('', '-on', '-no-email', '-check', '-found')]
STATES += [(P + 'push-which', '/settings/notifications', True, P + 'push-which')]
STATES += [(P + 'start-' + n, '/signin', False, P + 'start-' + n) for n in ('mini', 'cant', 'slow')]
STATES += [(P + n, '/notifications', True, P + n) for n in ('answers', 'answered', 'remind', 'reminded', 'remind-later')]
STATES += [(P + 'device' + n, '/settings/this-device', True, P + 'device' + n) for n in ('', '-lite', '-kept', '-one', '-removed', '-offline', '-end')]
STATES += [(P + 'alarm' + n, '/notifications', True, P + 'alarm' + n) for n in ('', '-now', '-list', '-choose', '-menu', '-off')]
STATES += [(P + 'dot', '/settings/notifications', True, P + 'dot')]
STATES += [(P + 'day' + n, '/settings/this-device', True, P + 'day' + n) for n in ('', '-plain', '-trying', '-over')]
STATES += [(P + 'day-display', '/settings/display', True, P + 'day-display')]
STATES += [(P + 'install-size' + n, '/settings', True, P + 'install-size' + n) for n in ('', '-small')]
STATES += [(P + 'not-here', '/settings', True, P + 'not-here')]
STATES += [(P + 'ready' + n, '/settings/notifications', True, P + 'ready' + n) for n in ('', '-none')]
STATES += [(P + 'hour' + n, '/notifications', True, P + 'hour' + n) for n in ('', '-on', '-hidden', '-ask', '-problem')]
STATES += [(P + 'room' + n, SOUNDS, True, P + 'room' + n) for n in ('', '-soon', '-ask', '-missed', '-changed', '-furthest', '-heard', '-off')]
STATES += [(P + 'saved' + n, '/settings/video', True, P + 'saved' + n) for n in ('-no', '-refused', '-week')]
STATES += [(P + 'move' + n, '/settings/new-phone', n != '-scanned', P + 'move' + n) for n in ('', '-code', '-there', '-ask', '-came', '-ended', '-scanned')]
# Sealed with the key A…A: nothing but two notes, so the choices of the check stay as they are.
SEALED = 's1.AwMDAwMDAwMDAwMD.4xFCBvA3ELJXRXBw3gX8Yp3J_35KbL4R3oCGi62Bu395-_3FcoBx1NCINjKO9OalaICkijrXUvVJGAvBTGrodLRo-fomkG43-v5tLwSQTSivgEAqf27Opcqz_siYGrZZWxQmRJ62er-LAncSzt1-HFQkDmWPs3uotLf63PETjBzCtQ6ugv5SZ6z7bfr3KJ8Sg2KUp-vQpMwh'
STATES += [(P + 'later' + n, '/settings', True, P + 'later' + n) for n in ('-space', '-line', '-full')]
WAYS = {'-phone-none': 'elsewhere', '-phone-lite': 'elsewhere', '-home-code': 'ios', '-iphone': 'ios', '-steps': 'mac', '-none': 'none', '-here': 'here'}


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
    if path == '/v1/me/quiet-hour' and setup.startswith(P + 'hour'):
        if method == 'POST' and setup.endswith('-problem'):
            return 503, {'ok': False}
        away = setup.endswith('-on')
        ends = (datetime.now(timezone.utc) + timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M:%S.000Z')
        return 200, {'ok': True, 'state': 'hidden' if setup.endswith('-hidden') else 'away' if away else 'here', 'chosen': away or setup.endswith('-hidden'), 'until': ends if away or setup.endswith('-hidden') else None}
    if path.endswith('/act'):
        ar = 'ar' in (req.post_data or '').split('lang')[-1][:8]
        if setup == P + 'answered':
            return 200, {'ok': True, 'undo': 10, 'said': 'تُرسل «أنا في الطريق» بعد ثوانٍ قليلة' if ar else '“On my way” goes in a few seconds'}
        if setup == P + 'reminded':
            return 200, {'ok': True, 'undo': 10, 'said': 'يصلك هذا مرة أخرى يوم الأربعاء ٨:٠٠ ص' if ar else 'You get this again on Wednesday 8:00 AM'}
        return 200, {'ok': True, 'undo': 10, 'said': ('مقاطع YuhGlints الجديدة: مرة في اليوم من الآن' if ar else 'New YuhGlints: once a day from now on') if 'fewer' in (req.post_data or '') else ('حُفظ في المشاهدة لاحقًا' if ar else 'Saved to Watch later')}
    if path == '/v1/notifications' and setup in (P + 'fewer', P + 'fewer-done', P + 'undo-line'):
        return 200, {'ok': True, 'unread': 1, 'items': [{'id': 'ntf_f1', 'kind': 'keep-up-new', 'subject': 'usr_n2', 'at': '2026-12-25T09:30:00.000Z', 'unread': True, 'others': 0, 'link': {}, 'person': {'userId': 'usr_n2', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'country': None}, 'actions': ['watch-later', 'pause', 'remind-1h'], 'why': {'because': 'choice', 'what': 'glints'}, 'fewer': True, 'remindAt': None}]}
    if path == '/v1/notifications' and setup in [P + n for n in ('answers', 'answered', 'remind', 'reminded', 'remind-later')]:
        chat = 'answer' in setup
        return 200, {'ok': True, 'unread': 1, 'items': [{'id': 'ntf_r1', 'kind': 'chat' if chat else 'keep-up-new', 'subject': 'usr_n2', 'at': '2026-12-25T09:30:00.000Z', 'unread': True, 'others': 0, 'link': {'chatWith': 'usr_n2'} if chat else {}, 'person': {'userId': 'usr_n2', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'country': None}, 'actions': ['say-on-way', 'say-later', 'say-yes', 'say-no'] if chat else ['watch-later', 'pause', 'remind-1h'], 'why': None if chat else {'because': 'choice', 'what': 'glints'}, 'fewer': False, 'remindAt': '2027-01-06T08:00:00.000Z' if setup.endswith('later') else None}]}
    if setup.startswith((P + 'top', P + 'alarm')):
        who = lambda n, name, user: {'userId': 'usr_n' + n, 'displayName': name, 'username': user, 'country': None}
        kofi, long = who('3', 'Kofi Boateng', 'kofi.b'), who('2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze')
        ago = lambda h: (datetime.now(timezone.utc) - timedelta(hours=h)).strftime('%Y-%m-%dT%H:%M:%S.000Z')
        note = lambda i, kind, h, person=None, unread=True, link=None: {'id': f'ntf_a{i}', 'kind': kind, 'subject': f's{i}', 'at': ago(h), 'unread': unread, 'others': 0, 'link': link or {}, 'person': person}
        if path == '/v1/notifications':
            return 200, {'ok': True, 'unread': 6, 'items': [note(1, 'chat', 1, kofi, link={'chatWith': 'usr_n3'}), note(2, 'reply', 2, long, link={'videoId': 'vid_V1', 'commentId': 'c'}), note(3, 'new-sign-in', 3), note(4, 'event-changed', 5, long, link={'eventId': 'evt_1'}), note(5, 'stamp', 6, link={'country': 'ZA'}), note(6, 'order-moved', 7), note(7, 'mention', 40, kofi, False, {'videoId': 'vid_V1', 'commentId': 'c'})]}
        if path == '/v1/me/waiting':
            return 200, {'ok': True, 'items': [note(20 + i, k, i * 9 + 1, p, False) for i, (k, p) in enumerate([('turn', kofi), ('space-request', long), ('duet-asked', kofi), ('order-check', None), ('comments-waiting', None), ('org-invite', long), ('group-answer', None), ('renew-fix', None), ('survey-finish', None), ('survey-open', None), ('work-asked', long), ('work-quoted', kofi), ('work-check', long), ('work-date', kofi), ('work-stop', long)])]}
        if path == '/v1/me/coming':
            ar = 'lang=ar' in req.url
            say = lambda en, a: a if ar else en
            date = lambda i, kind, h, title, o: {'id': f'{kind}|x{i}|{i}', 'kind': kind, 'subject': f'x{i}', 'at': ago(-h), 'starts': ago(-h - 1), 'title': title, 'open': o}
            return 200, {'ok': True, 'shared': False, 'coming': [date(1, 'event-reminder', 3, say("Kofi Boateng's event is coming up", 'فعالية Kofi Boateng تقترب'), {'event': 'evt_1'}), date(2, 'class-reminder', 27, say('Your live class with Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos is coming up', 'درسك المباشر مع Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos يقترب'), {'course': 'crs_1'}), date(3, 'day-reminder', 60, say('YuhShi Day is tomorrow', 'يوم YuhShi غدًا'), {'day': True})], 'alarms': [] if not setup.startswith(P + 'alarm') else [{'kind': 'class', 'subject': 'x2', 'minutes': 10, 'at': ago(-27.8), 'starts': ago(-28), 'title': say('Your live class with Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos is coming up', 'درسك المباشر مع Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos يقترب'), 'open': {'course': 'crs_1'}}] + ([{'kind': 'event', 'subject': 'x1', 'minutes': 10, 'at': ago(0.01), 'starts': ago(0.01 if setup.endswith('-now') else -0.15), 'title': say("Kofi Boateng's event is coming up", 'فعالية Kofi Boateng تقترب'), 'open': {'event': 'evt_1'}}] if setup in (P + 'alarm', P + 'alarm-now') else [])}
    if path == '/v1/notifications' and setup.startswith(P + 'cause'):
        part, over = ('calls' if setup.endswith('-calls') else 'paying'), setup.endswith('-back')
        amara = {'userId': 'usr_n2', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'country': None}
        n = lambda i, kind, link=None, person=None, **more: {'id': f'ntf_c{i}', 'kind': kind, 'subject': f's{i}', 'at': '2026-12-25T09:30:00.000Z', 'unread': True, 'others': 0, 'link': link or {}, 'person': person, 'actions': [], 'why': None, 'remindAt': None, **more}
        waits = [n(5, 'pub-live', {'pubId': 'pub_1'}, amara), n(6, 'class-live', {}, amara)] if part == 'calls' else [n(2, 'renew-failed'), n(3, 'payout-stopped')]
        return 200, {'ok': True, 'unread': 1, 'items': [n(1, 'service-trouble', {'part': part, **({'back': '2026-12-25T09:30:00.000Z', 'needs': True} if over else {})}, held=[] if over else waits), *(waits if over else []), n(4, 'chat', {'chatWith': 'usr_n2'}, amara)]}
    if path == '/v1/me/kindly':
        if setup.endswith('-lost'):
            return 503, {'ok': False}
        if req.method == 'POST' and setup.endswith('-problem'):
            return 404, {'ok': False, 'code': 'notFound', 'message': ''}
        return 200, {'ok': True, 'people': [] if setup.endswith(('-empty', '-chat')) else [{'userId': 'usr_n2', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'username': 'amara.ngozi.ada.okafor.eze', 'country': None}, {'userId': 'usr_n3', 'displayName': 'Kofi Boateng', 'username': 'kofi.b', 'country': None}]}
    if path == '/v1/me/push/last-week':
        if setup.endswith('-missing'):
            return 503, {'ok': False}
        ar = 'lang=ar' in req.url
        say = lambda en, a: a if ar else en
        long = 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos'
        one = lambda i, kind, at, title: {'id': f'n{i}', 'kind': kind, 'at': f'2026-12-{at}:00.000Z', 'chosen': False, 'title': title}
        chat = lambda name: say(f'{name} wrote to you in YuhChat', f'كتب لك {name} في YuhChat')
        items = [one(1, 'chat', '24T12:10', chat(long)), one(2, 'chat', '24T23:30', chat('Kofi Boateng')), one(3, 'order-moved', '23T14:00', say('Something new in YuhShi', 'جديد في YuhShi')), one(4, 'stamp', '23T10:00', say('You have a new stamp', 'لديك ختم جديد')), one(5, 'chat', '22T18:20', chat('Efe Adeyemi')), one(6, 'missed-call', '22T09:00', say('You missed a call from Kofi Boateng', 'فاتتك مكالمة من Kofi Boateng')), one(7, 'chat', '21T16:00', chat('Lina Haddad')), one(8, 'chat', '20T11:00', chat('Kofi Boateng')), one(9, 'chat', '20T08:00', chat(long))]
        return 200, {'ok': True, 'zone': 'Africa/Douala', 'items': [] if setup.endswith('-none') else items}
    if path == '/v1/me/new-phone':
        if method == 'GET':
            return 200, {'ok': True, 'state': 'there' if setup.endswith('-there') else 'waiting'}
        return (404, {'ok': False, 'code': 'notFound', 'message': 'no'}) if setup.endswith('-ended') else (200, {'ok': True, 'bring': SEALED})
    if path == '/v1/me/home-code':
        return 200, {'ok': True, 'url': 'https://app.yuhshi.com/settings/new-phone', 'code': 'KMP7QXW4RT', 'until': (datetime.now(timezone.utc) + timedelta(minutes=10)).strftime('%Y-%m-%dT%H:%M:%S.000Z')}
    if path == '/v1/auth/home-code':
        return 422, {'ok': False, 'code': 'invalid', 'field': 'code', 'message': 'no'}
    if path == '/v1/me/emails' and 'no-service' in setup:
        on = setup.endswith('-on') or method == 'POST'
        return 200, {'ok': True, 'email': None if setup.endswith('-no-email') else 'amara.okafor@example.com', 'stopped': False, 'word': 'mango', 'summaries': 'daily' if on else 'weekly', 'pausedUntil': None, 'choices': {'keep-ups': True}}
    if path == '/v1/me/push/health':
        if setup.endswith('-offline'):
            return 503, {'ok': False}
        held = setup.endswith('-held')
        return 200, {'ok': True, 'here': True, 'reachedAt': '2026-12-25T09:00:00.000Z', 'quiet': held, 'quietUntil': '2026-12-26T06:00:00.000Z' if held else None, 'mode': 'calls' if held else 'important', 'full': held}
    if path == '/v1/videos/available' and setup.startswith(P + 'saved'):
        return 200, {'ok': True, 'available': ['vid_a', 'vid_b']}
    if path == '/v1/me/push/test':
        return 200, {'ok': True}
    if path == '/v1/me/push/tones':
        return 200, {'ok': True, 'tones': {}}
    if path in ('/v1/me/push', '/v1/me/push/prefs'):
        said = json.loads(req.post_data or '{}') if method == 'POST' else {}
        return 200, {'ok': True, 'key': 'BA', 'shared': False, 'letter': 'on', 'devices': [{'id': 'dev_1', 'kind': 'web', 'name': 'Chrome on Windows', 'here': True}] if not setup.endswith(('-off', '-blocked', '-samsung', '-iphone', 'stopped', 'try-card', 'try-first')) else [],
                     'prefs': {**({'answers': said['answers']} if 'answers' in said else {}), 'quiet': {'from': 22, 'to': 7}, 'names': True, 'sounds': True, 'start': None, 'saverRoundUps': False, 'week': 'off', 'roundUpHour': 18, 'holidayUntil': None, 'mode': 'important', 'callsQuiet': 'chosen', 'calm': ['stamp', 'reply'], 'quietDays': {'friday': {'from': 23, 'to': 10}, 'saturday': None} if 'week' in setup else {}, 'busy': {'days': ['monday', 'tuesday', 'thursday'], 'from': 8, 'to': 16} if setup.endswith('week-busy') else None}}
    return None


# Something of every kind, as a phone in use has it.
KEEP = '''async () => {
  const me = (await (await fetch('/v1/me')).json()).userId; const at = new Date().toISOString();
  const open = (name, make) => new Promise((ok, no) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => make(r.result); r.onsuccess = () => ok(r.result); r.onerror = no; });
  const put = async (db, store, rows) => { const t = db.transaction([store], 'readwrite'); rows.forEach(([v, k]) => t.objectStore(store).put(v, k)); await new Promise((ok) => (t.oncomplete = ok)); };
  const v = await open('yuh_video_downloads', (d) => { d.createObjectStore('meta'); d.createObjectStore('files'); });
  const one = (id, from, bytes) => [{ id, ownerId: me, format: 'glints', title: 'Weaving kente with my uncle', creator: 'Kwame Mensah', seconds: 24, aspect: 0.5625, bytes, savedAt: at, openedAt: at, from }, id];
  await put(v, 'meta', [one('vid_a', 'later', 31400000), one('vid_b', undefined, 22100000), one('vid_c', 'yarns', 4200000)]); v.close();
  const db = await open('yuhshi.db', (d) => ['outbox', 'drafts', 'data', 'media'].forEach((t) => d.createObjectStore(t)));
  await put(db, 'drafts', [[{ id: 'd1', ownerId: me, kind: 'portfolio', body: { text: 'My weaving' }, updatedAt: at, bytes: 48200 }, 'd1']]);
  await put(db, 'media', [[{ id: 'm1', ownerId: me, ref: 'x', bytes: 2600000, addedAt: at, lastOpenedAt: at, compressed: true, pendingUpload: false }, 'm1']]);
  await put(db, 'data', [[{ les_1: { at: 4, watched: [] } }, `${me}:learn-progress`], [{ stamps: ['GH', 'PT'] }, `${me}:passport`], [{ changedAt: Date.now(), view: { items: [], open: [], missing: [], small: null, together: null }, changes: [] }, `${me}:cart`]]); db.close();
  const s = await open('yuh_sounds', (d) => { d.createObjectStore('sounds', { keyPath: 'id' }); d.createObjectStore('kept'); });
  await put(s, 'kept', [[{ calls: { tone: 'bell' } }, `choices:${me}`]]); s.close();
  localStorage.setItem('yuh_resume', JSON.stringify({ vid_a: { at: 80, seen: Date.now() } }));
  localStorage.setItem('yuh_trusted_device', 'x'.repeat(40)); localStorage.setItem('yuh_last_signin', 'passkey');
  localStorage.setItem('yuh_call_back', 'blur');
}'''


def prepare(page, setup):
    if not setup or not setup.startswith(P):
        return
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n == 'not-here':
        # A screen never opened here, and no internet.
        page.route('**/ThisDevice-*.js', lambda r: r.abort())
        page.context.set_offline(True)
        page.evaluate("window.dispatchEvent(new Event('offline'))")
        tid('open-this-device').click()
        tid('part-missing').wait_for()
    elif n.startswith('alarm') or n == 'dot':
        page.add_init_script(f"window.__yuhPush = '{'off' if n == 'alarm-off' else 'on'}'; window.__yuhDot = true;")
        page.reload()
        if n == 'dot':
            tid('push-dot').wait_for()
            tid('push-dot').scroll_into_view_if_needed()
        elif n in ('alarm', 'alarm-now'):
            tid('alarm-stop').wait_for()
        else:
            tid('open-coming').click()
            tid('coming-alarm-class-reminder').wait_for()
            if n != 'alarm-list':
                tid('coming-alarm-class-reminder').click()
                tid('dont-miss-know').wait_for()
            if n == 'alarm-menu':
                tid('dont-miss-when-menu').click()
    elif n.startswith('day'):
        tried = {'day-trying': 6, 'day-display': 6, 'day-over': -1}.get(n)
        page.add_init_script(f"window.__yuhDevice = {'{ slowLine: true }' if n == 'day' else '{}'}; window.__yuhKept = true;")
        if tried is not None:
            page.add_init_script(f"localStorage.setItem('yuh_prefs', JSON.stringify({{ gestureGuideSeen: true, autoNext: false, lite: 'on', liteTry: {{ was: 'auto', until: Date.now() + {tried} * 3600000 }} }}));")
        page.reload()
        if n == 'day-over':
            tid('lite-over').first.wait_for()
        elif n == 'day-display':
            tid('display-lite-try').wait_for()
            tid('display-lite-try').scroll_into_view_if_needed()
        else:
            tid('here-do-lite').click()
            tid('lite-until' if n == 'day-trying' else 'lite-day').wait_for()
    elif n.startswith('later'):
        facts = {'later-space': '{ memoryGb: 8, freeMb: 200 }', 'later-line': '{ memoryGb: 8, slowLine: true }', 'later-full': '{ memoryGb: 8, freeMb: 9000 }'}[n]
        more = "lite: 'on', liteFor: 'space'" if n == 'later-full' else 'tight: [y]'
        page.add_init_script(f"window.__yuhDevice = {facts}; {{ const y = new Date(Date.now() - 86400000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10); localStorage.setItem('yuh_prefs', JSON.stringify({{ gestureGuideSeen: true, autoNext: false, {more} }})); }}")
        page.reload()
        tid('lite-later-why').wait_for(timeout=20000)
        page.wait_for_timeout(400)
    elif n.startswith('move'):
        if n in ('move-ask', 'move-came', 'move-ended', 'move-scanned'):
            page.goto('/'.join(page.url.split('/')[:3]) + '/settings/new-phone?x=1#code=KMP7QXW4RT&key=' + 'A' * 43)
            tid('scanned-go' if n == 'move-scanned' else 'new-phone-bring').wait_for()
            if n in ('move-came', 'move-ended'):
                tid('new-phone-bring').click()
                tid('new-phone-came' if n == 'move-came' else 'new-phone-problem').wait_for()
        else:
            tid('new-phone-show').wait_for()
            if n != 'move':
                tid('new-phone-show').click()
                tid('new-phone-there' if n == 'move-there' else 'new-phone-until').wait_for()
    elif n.startswith('saved'):
        page.add_init_script(f"window.__yuhPermissions = {{ camera: 'granted', microphone: 'granted' }}; window.__yuhPush = 'off'; window.__yuhInstall = '{'ios' if n == 'saved-week' else 'other'}'; Object.defineProperty(navigator, 'storage', {{ configurable: true, value: {{ persisted: async () => false, persist: async () => false, estimate: async () => ({{ usage: 60e6, quota: 2e9 }}) }} }});")
        if n == 'saved-week':
            page.add_init_script("Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1' });")
        page.evaluate(KEEP)
        page.reload()
        tid('kept-no').wait_for()
        if n == 'saved-refused':
            tid('kept-ask').click()
            tid('kept-refused').wait_for()
        tid('kept-safely').scroll_into_view_if_needed()
    elif n.startswith('device'):
        page.add_init_script("window.__yuhPermissions = { camera: 'blocked', microphone: 'granted', keep: 'ask' }; window.__yuhPush = 'off';")
        if n == 'device-lite':
            page.add_init_script("localStorage.setItem('yuh_prefs', JSON.stringify({ gestureGuideSeen: true, lite: 'on' })); window.__yuhPush = 'blocked';")
        page.evaluate(KEEP)
        page.reload()
        tid('held-videos').wait_for()
        if n == 'device-kept':
            tid('held-videos').scroll_into_view_if_needed()
        if n in ('device-one', 'device-removed'):
            tid('held-drafts').click()
            tid('held-lose').wait_for()
        if n == 'device-removed':
            page.wait_for_timeout(400)
            tid('held-remove').click()
            tid('here-said').wait_for()
            tid('here-said').scroll_into_view_if_needed()
        if n == 'device-offline':
            page.context.set_offline(True)
            page.evaluate("window.dispatchEvent(new Event('offline'))")
            tid('held-copies').click()
            tid('held-offline').wait_for()
        if n == 'device-end':
            tid('stays-cart').scroll_into_view_if_needed()
    elif n.startswith('hour'):
        if n == 'hour-ask':
            page.goto(page.url.split('?')[0] + '?quiet=1')
            tid('quiet-says').wait_for()
        elif n == 'hour-problem':
            tid('quiet-hour').click()
            tid('quiet-problem').wait_for()
        else:
            tid('quiet-hour' if n == 'hour' else 'quiet-now').wait_for()
    elif n.startswith('week') or n == 'calm':
        tid('push-quiet-days').wait_for()
        if n in ('week', 'week-day'):
            tid('push-quiet-days').click()
            tid('quiet-day-monday').wait_for()
        if n == 'week-day':
            tid('quiet-day-friday').click()
            tid('quiet-day-from-menu').wait_for()
            tid('quiet-day-to-menu').scroll_into_view_if_needed()
        if n == 'week-busy':
            tid('push-busy-sunday').scroll_into_view_if_needed()
        if n == 'calm':
            tid('calm-off-reply').wait_for()
            tid('calm-off-reply').scroll_into_view_if_needed()
    elif n.startswith('fewer'):
        tid('note-more-ntf_f1').click()
        tid('notice-fewer').wait_for()
        if n == 'fewer-done':
            tid('notice-fewer').click()
            tid('notice-undo').wait_for()
    elif n == 'undo-line':
        tid('note-ntf_f1').wait_for()
        page.wait_for_function('!!window.__yuhActed')
        page.evaluate("window.__yuhActed('ntf_f1', 'watch-later')")
        tid('undo-line-undo').wait_for()
    elif n.startswith('signin'):
        page.add_init_script("window.__yuhInside = 'instagram';" if 'inside' in n else 'window.__yuhAppleHome = true;')
        page.reload()
        tid('signin-inside' if 'inside' in n else 'signin-home-code-first').wait_for()
        if n == 'signin-inside-sheet':
            tid('signin-inside').get_by_role('button').click()
            tid('inside-steps').wait_for()
        if n.startswith('signin-code'):
            tid('signin-home-code-first').get_by_role('button').click()
            tid('home-code-field').wait_for()
        if n == 'signin-code-wrong':
            tid('home-code-field').last.click()
            page.keyboard.type('kmp7q xw4rt')
            tid('home-code-go').click()
            page.wait_for_timeout(500)
    elif n in ('answers', 'answered', 'remind', 'reminded', 'remind-later'):
        # A phone on mobile data, so Wi-Fi is offered too.
        page.add_init_script("Object.defineProperty(navigator, 'connection', { configurable: true, value: { type: 'cellular', effectiveType: '4g', saveData: false, addEventListener() {}, removeEventListener() {} } })")
        page.reload()
        tid('note-more-ntf_r1').click()
        tid({'answers': 'notice-answers', 'answered': 'notice-answers', 'remind-later': 'notice-remind-off'}.get(n, 'notice-remind')).wait_for()
        if n in ('answered', 'reminded'):
            tid('notice-do-say-on-way' if n == 'answered' else 'notice-remind-morning').click()
            tid('notice-undo').wait_for()
    elif n.startswith('ready'):
        page.add_init_script("window.__yuhPush = 'on'")
        page.reload()
        tid('push-ready').click()
        tid('ready-sheet').first.wait_for()
        if n == 'ready-none':
            for a in ('on-way', 'later', 'yes', 'no'):
                tid('ready-' + a).click()
                page.wait_for_timeout(100)
    elif n.startswith('no-service'):
        page.add_init_script("window.__yuhPush = 'off'; localStorage.setItem('yuh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('yuh_prefs') || '{}'), alerts: { noService: true }, pushAsked: true }))")
        page.reload()
        if n == 'no-service-found':
            page.add_init_script("window.__yuhNoService = true; localStorage.setItem('yuh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('yuh_prefs') || '{}'), alerts: {} }))")
            page.reload()
            tid('push-turn-on').click()
        tid({'no-service-on': 'no-service-email-on', 'no-service-no-email': 'no-service-email-not'}.get(n, 'no-service-email')).wait_for()
        if n == 'no-service-check':
            tid('no-service-email').click()
            tid('no-service-email-on').wait_for()
    elif n == 'push-which':
        page.add_init_script("window.__yuhPush = 'unsupported'; window.__yuhInstall = 'elsewhere';")
        page.reload()
        tid('push-which').wait_for()
    elif n.startswith('start'):
        # The app's own files come empty, so only the page that says so is left; its seconds go fast.
        page.route('**/_expo/**', lambda r: r.fulfill(status=200, content_type='text/javascript', body=''))
        page.add_init_script("const every = window.setInterval; window.setInterval = (f, t, ...a) => every(f, t === 1000 ? 20 : t, ...a);" + ("window.operamini = { [Symbol.toStringTag]: 'OperaMini' };" if n == 'start-mini' else ''))
        page.reload()
        page.locator('#root').wait_for(state='attached')
        if n == 'start-cant':
            page.evaluate("window.onerror('Unexpected token', location.origin + '/_expo/x.js')")
        page.locator('#start h1').wait_for()
    elif n == 'push-inside':
        page.add_init_script("window.__yuhInside = 'tiktok'; window.__yuhPush = 'unsupported';")
        page.reload()
        tid('push-inside').wait_for()
    elif n.startswith('phones'):
        who = {'phones-tecno': "'tecno'", 'phones-xiaomi': "'xiaomi'"}.get(n, 'null')
        page.add_init_script(f"window.__yuhPush = 'on'; window.__yuhFix = {{ blocked: 'chrome-android', notSeen: 'android' }}; window.__yuhPhone = {{ android: true, maker: {who}, app: 'Chrome' }}; window.__yuhSaving = {'false' if n == 'phones-ask' else 'true'};")
        page.reload()
        tid('push-health').click()
        tid('alert-health').first.wait_for()
        last = tid('phones-ask' if n == 'phones-ask' else n)
        last.wait_for()
        last.scroll_into_view_if_needed()
    elif n.startswith('health') or n == 'stopped':
        state = 'blocked' if n in ('health-blocked', 'health-samsung', 'health-iphone') else 'off' if n in ('health-off', 'stopped') else 'on'
        way = {'health-samsung': ('samsung', 'android'), 'health-iphone': ('ios', 'ios')}.get(n, ('edge', 'windows'))
        page.add_init_script(f"window.__yuhPush = '{state}'; window.__yuhFix = {{ blocked: '{way[0]}', notSeen: '{way[1]}' }}; window.__yuhSaving = {'true' if n == 'health-held' else 'false'};")
        if state == 'off':
            page.add_init_script("localStorage.setItem('yuh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('yuh_prefs') || '{}'), alerts: { on: true }, pushAsked: true }))")
        page.reload()
        if n == 'stopped':
            tid('alerts-stopped').wait_for()
        else:
            test = n in ('health-wait', 'health-came', 'health-seen', 'health-unseen')
            tid('push-health').wait_for()
            if n == 'health-offline':
                page.context.set_offline(True)
            tid('push-test' if test else 'push-health').click()
            tid('alert-health').first.wait_for()
            if test and n != 'health-wait':
                tid('health-test-waiting').wait_for()
                page.wait_for_function('!!window.__yuhArrived')
                page.evaluate("window.__yuhArrived('test')")
                tid('health-yes').wait_for()
                if n != 'health-came':
                    tid('health-yes' if n == 'health-seen' else 'health-no').click()
            if n == 'health-unseen':
                tid('fix-notSeen-windows').scroll_into_view_if_needed()
            if n == 'health-held':
                tid('health-saving').wait_for()
    elif n.startswith('try'):
        page.add_init_script(f"window.__yuhPush = '{'off' if n in ('try-card', 'try-first') else 'on'}';")
        page.reload()
        if n == 'try-card':
            tid('push-card-try').wait_for()
        else:
            tid('push-card-try' if n == 'try-first' else 'push-try').click()
            tid('try-out').first.wait_for()
            tid({'try-none': 'try-none', 'try-missing': 'try-missing'}.get(n, 'try-comes')).wait_for()
            if n == 'try-quiet':
                tid('try-names').click()
                tid('try-go').wait_for()
                tid('try-quiet-from-menu').scroll_into_view_if_needed()
            if n in ('try-waits', 'try-none', 'try-missing'):
                tid('try-waits' if n == 'try-waits' else n).scroll_into_view_if_needed()
    elif n.startswith('cause'):
        tid('note-ntf_c1').wait_for()
        if n != 'cause':
            tid('note-ntf_c1').click()
            tid('trouble').first.wait_for()
    elif n == 'kindly-chat':
        page.locator('[data-testid^=chat-row-], [data-testid^=chat-usr_]').first.click()
        tid('chat-person-more').click()
        tid('kindly-row').click()
        tid('kindly-do').wait_for()
    elif n.startswith('kindly'):
        tid('open-kindly').click()
        tid('kindly-retry' if n == 'kindly-lost' else 'kindly-add').wait_for()
        if n in ('kindly-problem', 'kindly-key'):
            tid('kindly-name').last.click()
            page.keyboard.type('someone.not.here')
        if n == 'kindly-problem':
            tid('kindly-add').click()
            page.wait_for_timeout(400)
    elif n.startswith('discreet'):
        tid('discreet-on').click()
        tid('discreet-alert').wait_for()
        if n.endswith('offline'):
            page.context.set_offline(True)
            tid('discreet-offline').wait_for()
        tid('discreet').scroll_into_view_if_needed()
    elif n in ('mode', 'quiet'):
        page.add_init_script("window.__yuhPush = 'on'")
        page.reload()
        tid('push-on').wait_for()
        (tid('push-tones') if n == 'mode' else tid('push-calls-quiet-everyone')).last.scroll_into_view_if_needed()
    elif n.startswith('top'):
        page.add_init_script("window.__yuhPush = 'on'")
        # Last here 20 hours ago: the kept dates and the away card come from that.
        page.wait_for_function("(JSON.parse(localStorage.getItem('yuh_coming') || '{}').dates || []).length > 0")
        page.add_init_script("if (!sessionStorage.getItem('away')) { sessionStorage.setItem('away', '1'); const k = JSON.parse(localStorage.getItem('yuh_coming')); if (k) localStorage.setItem('yuh_coming', JSON.stringify({ ...k, seen: k.seen - 20 * 3600000 })); }")
        page.reload()
        tid('notice-away').wait_for()
        tid('open-waiting').wait_for()
        if n == 'top-group':
            tid('away-messages').click()
        if n in ('top-waiting', 'top-waiting-end', 'top-coming'):
            which = n.split('-')[1]
            tid('open-' + which).click()
            tid(which + '-sheet').first.wait_for()
        if n == 'top-waiting-end':
            tid('waiting-work-stop').scroll_into_view_if_needed()
        if n == 'top-offline':
            page.context.set_offline(True)
            page.wait_for_timeout(600)
    elif n.startswith('install'):
        way = WAYS.get(n[7:])
        page.add_init_script(f"window.__yuhDevice = {'{ memoryGb: 2 }' if n.endswith(('little', 'lite', 'small')) else '{ memoryGb: 8 }'};" + (f"window.__yuhInstall = '{way}';" if way else "window.__yuhInstall = 'button';"))
        if n.startswith('install-size'):
            page.add_init_script("window.__yuhFiles = { a: 640000, b: 410000 }; Object.defineProperty(navigator, 'connection', { value: { type: 'cellular', addEventListener() {}, removeEventListener() {} }, configurable: true });")
        if n == 'install-inside':
            page.add_init_script("window.__yuhInstall = 'inside'; window.__yuhInside = 'facebook';")
        if n == 'install-phone-lite':
            page.add_init_script("localStorage.setItem('yuh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('yuh_prefs') || '{}'), lite: 'off' }))")
        page.reload()
        tid('open-install').click()
        if n == 'install-inside':
            tid('inside-steps').wait_for()
            return
        tid('install-sheet').first.wait_for()
        if n == 'install-phone-lite':
            tid('install-lite-on').wait_for()
        if n.endswith('steps') or n.endswith('iphone') or n.endswith('home-code'):
            tid('install-go').click()
            tid('install-steps').wait_for()
        if n.endswith('home-code'):
            tid('home-code-make').click()
            tid('home-code-code').wait_for()
            tid('home-code-copy').scroll_into_view_if_needed()
    else:
        tid('tones-calls').wait_for()
        if n == 'first-tap':
            # A finger that comes down and lifts a moment later: nothing may move under it, or the tap is lost.
            tid('tones-messages').scroll_into_view_if_needed()
            page.wait_for_timeout(300)
            b = tid('tones-messages').bounding_box()
            page.mouse.move(b['x'] + 60, b['y'] + 12)
            page.mouse.down()
            page.wait_for_timeout(150)
            page.mouse.up()
            tid('tones-sheet').first.wait_for()
        if n in ('sets', 'set-on'):
            tid('tones-sets').click()
            tid('tones-set').wait_for()
        if n == 'set-on':
            tid('tones-set-friends').click()
            tid('tones-put-back').wait_for()
        if n in ('kinds', 'kind', 'kind-end', 'favourite'):
            tid('tones-messages').click()
            tid('tones-ours').wait_for()
            tid('tones-ours-bell').click()
            tid('tones-like').click()
            tid('tones-favourites').wait_for()
        if n in ('kinds', 'kind', 'kind-end'):
            tid('tones-inside').click()
            tid('tones-kind-chat').wait_for()
        if n in ('kind', 'kind-end'):
            tid('tones-kind-chat').click()
            tid('tones-basic').wait_for()
        if n == 'kind-end':
            # Back out: the kind has its own sound, the group says so. Not too fast: Escape twice is Quick hide.
            tid('tones-ours-tine').click()
            page.keyboard.press('Escape')
            tid('tones-kind-chat').wait_for()
            page.wait_for_timeout(1100)
            page.keyboard.press('Escape')
            tid('tones-inside').wait_for()
            page.wait_for_timeout(1100)
            page.keyboard.press('Escape')
            tid('tones-sheet').first.wait_for(state='hidden')
        if n in ('sheet', 'choose', 'made'):
            tid('tones-calls').click()
            tid('tones-basic').wait_for()
        if n.startswith('room'):
            tid('tones-messages').click()
            tid('tones-basic').wait_for()
            if n != 'room-off':
                tid('tones-ours-breath' if n == 'room-furthest' else 'tones-ours-bell').click()
            tid('room-open').click()
            tid('room-off' if n == 'room-off' else 'room-start').wait_for()
            if n not in ('room', 'room-off'):
                # The half minute of the test goes by at once.
                page.clock.install()
                tid('room-start').click()
                tid('room-left').wait_for()
            if n not in ('room', 'room-off', 'room-soon'):
                page.clock.run_for(40000)
                tid('room-yes').wait_for()
                page.clock.resume()
                tid('room-yes' if n == 'room-heard' else 'room-no').click() if n != 'room-ask' else None
            if n == 'room-changed':
                tid('room-help').click()
                tid('room-said').wait_for()
        if n == 'choose':
            tid('tones-ours').get_by_text('Bell').or_(tid('tones-ours').get_by_text('جرس')).first.click()
        if n in ('editor', 'tools', 'made', 'bad-file', 'join', 'joined', 'take'):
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
            if n in ('join', 'joined', 'take'):
                tid('tone-more').click()
                tid('tone-join').wait_for()
                tid('tone-take' if n == 'take' else 'tone-join-pick').scroll_into_view_if_needed()
            if n == 'joined':
                with page.expect_file_chooser() as second:
                    tid('tone-join-pick').click()
                second.value.set_files({'name': 'bell.wav', 'mimeType': 'audio/wav', 'buffer': rain()})
                tid('tone-said').wait_for()
                tid('tone-said').scroll_into_view_if_needed()
            if n == 'made':
                tid('tone-save').click()
                tid('tones-mine').wait_for()
                tid('tones-mine').scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    out = []
    if name.startswith(P + 'device'):
        # Whatever is removed, what waits to be sent stays and says so.
        if not page.get_by_test_id('stays-waiting').count():
            out.append('This device does not say that something waits to be sent')
        if name == P + 'device-removed' and page.get_by_test_id('held-drafts').count():
            out.append('a kind that was removed still shows')
    if name == P + 'kind-end':
        said = page.get_by_test_id('tones-messages').inner_text()
        if not any(x in said for x in ('Bell, and others', 'جرس، وغيره')):
            out.append(f'the group does not say that one kind inside is different: {said!r}')
    if name == P + 'set-on' and not page.get_by_test_id('tones-note').count():
        out.append('nothing says which set is on')
    if name == P + 'first-tap':
        page.wait_for_timeout(500)
        if page.get_by_test_id('tones-blocked').count():
            out.append('it still asks for a first tap after one')
    if name == P + 'made' and not page.get_by_test_id('tones-note').count():
        out.append('nothing says that the sound was saved')
    if name.startswith(P + 'top') and '-coming' not in name and '-waiting' not in name:
        rows = page.locator('[data-testid^=away-]').count() - 1
        if rows != 3:
            out.append(f'While you were away has {rows} lines, not 3')
    if name == P + 'top-group' and page.get_by_test_id('note-ntf_a3').count():
        out.append('one group was chosen but another still shows')
    if name.startswith(P + 'install') and page.get_by_test_id('install-go').count():
        a, b = page.get_by_test_id('install-go').bounding_box(), page.get_by_test_id('install-no').bounding_box()
        # At 200% text the longer label may take two lines, so the widths decide.
        if a and b and abs(a['width'] - b['width']) > 1:
            out.append('Install and Not now are not the same size')
    return out
