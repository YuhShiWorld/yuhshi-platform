"""Console screen checks of build session M2 (music from partners): the console's own l20.py belongs to M5, so M2's tab is looked at here.

    (cd apps/console && npx next start -p 3199 &)
    CONSOLE=http://127.0.0.1:3199/staff python3 apps/console/checks/m2.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console-m2'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0]
TRACK = {'artists': ['Ama Owusu'], 'seconds': 154, 'mood': 'bright', 'yours': False, 'approvedByYou': False, 'downWhy': None, 'at': '2026-12-24T09:00:00.000Z'}
TRACKS = [
    {**TRACK, 'key': 'pixabay:123456', 'title': 'Morning in Accra', 'page': 'https://pixabay.com/music/beats-morning-in-accra-123456/', 'state': 'waiting'},
    {**TRACK, 'key': 'pixabay:223344', 'title': 'Harmattan evening by the lagoon in Cotonou', 'artists': ['Kofi Mensah', 'Ngozi Adaeze Okafor-Eze'], 'mood': 'calm', 'page': 'https://pixabay.com/music/ambient-harmattan-evening-223344/', 'state': 'open', 'yours': True},
    {**TRACK, 'key': 'pixabay:334455', 'title': 'Market drums', 'page': 'https://pixabay.com/music/world-market-drums-334455/', 'state': 'down', 'downWhy': 'The artist asked'},
]
problems = {}
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for width, scheme, d, zoom in [(360, 'light', 'ltr', 1), (390, 'dark', 'rtl', 1), (768, 'light', 'ltr', 1), (1280, 'dark', 'ltr', 1), (360, 'light', 'ltr', 2)]:
        for state in ('tracks', 'empty', 'error', 'add-problem', 'on'):
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            found = []
            page.on('pageerror', lambda e: found.append(str(e)))

            def handle(route, request, state=state):
                url = request.url
                if 'whoami' in url:
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['content']}
                elif url.endswith('/internal/v1/music/picked') and request.method == 'POST':
                    data = {'ok': False, 'code': 'invalid', 'message': 'Paste the track’s MP3 file address from cdn.pixabay.com.'}
                    return route.fulfill(status=422, content_type='application/json', body=json.dumps(data))
                elif url.endswith('/internal/v1/music/picked'):
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else {'ok': True, 'switchedOn': state == 'on', 'waitsFor': ['counsel: Pixabay music in an in-app library and Content ID claims'], 'tracks': [] if state == 'empty' else TRACKS}
                else:
                    data = {'ok': True, 'items': [], 'videos': [], 'connectors': [], 'waiting': []}
                route.fulfill(status=503 if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            page.get_by_role('tab', name='Music').click()
            page.wait_for_timeout(500)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'add-problem':
                page.get_by_label('Its page on pixabay.com/music').fill('https://pixabay.com/music/beats-morning-in-accra-123456/')
                page.get_by_label('Its MP3 address on cdn.pixabay.com').fill('https://example.com/a.mp3')
                page.get_by_label('Title').fill('Morning in Accra')
                page.get_by_label('Who made it').fill('Ama Owusu')
                page.get_by_label('Mood').select_option('bright')
                page.get_by_role('button', name='Add', exact=True).click()
                page.get_by_role('alert').first.wait_for()
            name = f'music-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            if state == 'tracks' and page.get_by_role('button', name='Approve').count() != 1:
                found.append('Approve shows on a track the reader added, or is missing on the one waiting')
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
