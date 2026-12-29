"""Console screen checks of build session M4 (YuhLearn): the console's own l20.py belongs to M5, so M4's tab is looked at here.

    (cd apps/console && npx next start -p 3199 &)
    CONSOLE=http://127.0.0.1:3199/staff python3 apps/console/checks/m4.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console-m4'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0]
COURSE = {'id': 'crs_1', 'title': 'Everyday Twi for visitors', 'about': 'A calm first week of Twi: greet people the right way, buy fruit at the market and say thank you.', 'subject': 'languages', 'level': 'beginner',
          'outcomes': ['Greet an elder with respect', 'Count and bargain at the market'], 'priceCents': 1200, 'teacher': 'kofi.boateng', 'sentAt': '2026-12-22T09:00:00.000Z', 'approvals': 1, 'youApproved': False,
          'lessons': [{'id': f'vid_{i}', 'title': t, 'about': None, 'seconds': 420, 'preview': i == 0} for i, t in enumerate(['Greetings: morning, evening and meeting an elder', 'Numbers at the market', 'Saying thank you'])]}
# YuhShi Day: one part paused now, one paused and brought back.
PAUSES = [{'id': 'p2', 'part': 'live', 'reason': 'A reported show is being looked at', 'by': 'Esi Owusu', 'at': '2027-10-09T08:10:00.000Z', 'backBy': None, 'backAt': None},
          {'id': 'p1', 'part': 'market', 'reason': 'One item on the shelf was reported', 'by': 'Esi Owusu', 'at': '2027-10-09T06:10:00.000Z', 'backBy': 'Kofi Boateng', 'backAt': '2027-10-09T06:40:00.000Z'}]
# Culture lenses: one waiting with one yes, one open with something said about it, one stopped by a no.
LENS = {'origin': 'A sample people of the highlands', 'meaning': 'A sample meaning, in the words the people who draw it would choose for it.', 'artist': 'A sample artist', 'places': ['CM', 'NG'], 'way': 'corners', 'aspect': 1.33, 'round': 1, 'maker': 'Esi Owusu', 'yours': False, 'answered': False, 'downWhy': None, 'answers': [], 'notes': []}
YES = {'name': 'Ngozi Adaeze Okafor-Eze', 'yes': True, 'knows': 'I grew up with it and teach it', 'note': None}
KINDS = [{**LENS, 'id': 'lns_5', 'name': 'Sample basket', 'way': 'gift', 'status': 'waiting', 'answers': [YES]}, {**LENS, 'id': 'lns_6', 'name': 'Sample weave', 'way': 'pattern', 'status': 'open', 'answers': [YES, YES]}]
LENSES = [{**LENS, 'id': 'lns_1', 'name': 'Sample weave of the highlands', 'status': 'waiting', 'answers': [YES]}, {**LENS, 'id': 'lns_2', 'name': 'Sample skyline', 'way': 'foot', 'status': 'open', 'answers': [YES, YES], 'notes': [{'id': 'lnn_1', 'words': 'The tower stands on the wrong side'}]},
          {**LENS, 'id': 'lns_3', 'name': 'Sample garland', 'way': 'top', 'status': 'no', 'answers': [{**YES, 'yes': False, 'note': 'It is worn at funerals'}]}]
# What YuhShi announces in YuhKin groups: one of yours and one of someone else's waiting, one showing.
KG = [{'id': 'kin_music', 'interest': 'music', 'core': True, 'name': None}, {'id': 'kin_01JD3Z8K7Q2M4N5P6R7S8TKIN2', 'interest': 'hobbies', 'core': False, 'name': 'Chess openings for curious beginners'}]
KN = {'days': 7, 'by': 'amara.ngozi.ada.okafor.eze', 'yours': False, 'at': '2026-12-25T06:00:00.000Z', 'open': False, 'until': None}
KIN_NEWS = {'ok': True, 'groups': KG, 'items': [{**KN, 'id': 'kan_1', 'group': KG[0], 'words': 'You can now answer posts here. Be kind: people from every country read this group.'}, {**KN, 'id': 'kan_2', 'group': KG[1], 'words': 'Posts that sell things are taken down. Use YuhMarket for that.', 'yours': True, 'by': 'esi.owusu'}, {**KN, 'id': 'kan_3', 'group': KG[0], 'words': 'World Music Day is on Sunday.', 'open': True, 'until': '2026-12-30T06:00:00.000Z'}]}
problems = {}
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for width, scheme, d, zoom in [(360, 'light', 'ltr', 1), (390, 'dark', 'rtl', 1), (768, 'light', 'ltr', 1), (1280, 'dark', 'ltr', 1), (360, 'light', 'ltr', 2)]:
        for state in ('waiting', 'empty', 'error', 'day', 'day-error', 'lenses', 'lenses-kinds', 'lenses-form', 'lenses-form-pattern', 'lenses-empty', 'advice', 'kin', 'kin-wrong'):
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            found = []
            page.on('pageerror', lambda e: found.append(str(e)))

            def handle(route, request, state=state):
                url = request.url
                if 'whoami' in url:
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['content', 'safety', 'culture']}
                elif url.endswith('/learn/courses'):
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else {'ok': True, 'needed': 2, 'courses': [COURSE] if state == 'waiting' else []}
                elif url.endswith('/internal/v1/kin/announcements'):
                    data = {'ok': False, 'code': 'conflict', 'message': 'A group shows at most 2 at a time. Take one down first.'} if request.method == 'POST' else KIN_NEWS
                elif '/art' in url:
                    return route.fulfill(status=200, content_type='image/svg+xml', body='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><path d="M0 0H400L0 300Z" fill="#F5B942"/><circle cx="90" cy="80" r="50" fill="#5141D7"/></svg>')
                elif '/internal/v1/lenses' in url:
                    data = {'ok': True, 'needed': 2, 'lenses': [] if state == 'lenses-empty' else KINDS if state == 'lenses-kinds' else LENSES}
                elif url.endswith('/internal/v1/day'):
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'day-error' else {'ok': True, 'now': '2027-10-09T09:38:00.000Z', 'parts': [], 'log': PAUSES}
                else:
                    data = {'ok': True, 'items': [], 'videos': [], 'connectors': [], 'waiting': []}
                route.fulfill(status=503 if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            page.get_by_role('tab', name='YuhKin' if state.startswith('kin') else 'YuhShi Day' if state.startswith('day') else 'Culture art' if state.startswith('lenses') else 'Culture advice' if state == 'advice' else 'YuhLearn').click()
            page.wait_for_timeout(500)
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'kin-wrong':
                page.get_by_label('Group').select_option('kin_music')
                page.get_by_label('What to tell them').fill('Hello')
                page.get_by_role('button', name='Send for approval').click()
                page.locator('p.error').wait_for()
            if state == 'waiting':
                page.locator('summary').first.click()
                page.get_by_role('button', name='Send back').click()
                page.locator('p.error').wait_for()
            if state == 'day':
                page.get_by_role('button', name='Pause for safety').first.click()
                page.get_by_role('button', name='Pause it').click()
                page.locator('p.error').wait_for()
                page.locator('summary').last.click()
            if state.startswith('lenses-form'):
                page.get_by_role('button', name='Add culture art').click()
                if state == 'lenses-form-pattern':
                    page.get_by_label('What it is, or where a lens goes').select_option('pattern')
                    page.get_by_text('an SVG file with filled paths only').wait_for()
                page.get_by_label('Countries it is from').fill('Cam')
                page.get_by_role('button', name='Add Cameroon').click()
            name = f'learn-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
