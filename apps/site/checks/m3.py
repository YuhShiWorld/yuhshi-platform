"""
Screen checks for YuhMarket's, YuhStore's and YuhWork's public pages (build session M3), with things to show: a small
stand-in for YuhShi's server answers what the real one does (apps/api/src/modules/shop-public.ts). Same sizes and
checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/m3.py [out-dir]          (in apps/site; it starts the site itself on 3243)
"""
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-m3'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')
STILL = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'fixtures', 'still.jpg'), 'rb').read()
ADAEZE = {'username': 'adaeze.makes', 'displayName': 'Adaeze Obi', 'country': 'NG'}
LONG = {'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'ZA'}


def card(kind, code, title, category, group=None, free=False, line=None, by=ADAEZE, picture='pic_1', icon=None):
    slug = re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')
    base = {'market': 'market', 'app': 'apps', 'work': 'work'}[kind]
    return {'code': code, 'title': title, 'line': line, 'category': category, 'group': group, 'free': free, 'picture': picture, 'icon': icon, 'by': by, 'path': f'/{base}/{slug}-{code}'}


BOOK = card('market', 'k7fq2m9x', 'The night market of Onitsha: a graphic story in six parts', 'comics', 'books', by=LONG)
FONT = card('market', 'r4tw8hzn', 'Sahel Display', 'fonts', 'design', picture=None)
FREE = card('market', 'x3ad6pqe', 'Jollof, 12 ways', 'recipe-books', 'books', free=True)
GAME = card('app', 'w5nk9tdq', 'PhraseQuest', 'learning', free=True, line='A phrase game to play with your Phrasebook', icon='pic_9')
TUTOR = card('app', 'h3ry7cpa', 'TutorBridge', 'learning', line='Book language tutors and bring your phrases along', by=LONG, icon='pic_9')
YORUBA = card('work', 'q8vh3kre', 'Yoruba and English, both ways', 'translation', free=None)
LOGOS = card('work', 'p2kd7vmr', 'Logos with a story behind them', 'design', free=None, by=LONG)
ABOUT = 'Twelve ways to cook jollof, from Lagos party smoke to a quiet pot for two.\n\nEvery recipe has a shopping list and the story of who taught it to me.'
ITEMS = {}
for kind, x, more in [
    ('market', BOOK, {'pictures': ['pic_1', 'pic_2', 'pic_3'], 'files': {'count': 6, 'types': ['epub', 'pdf']}, 'offline': True}),
    ('market', FONT, {'pictures': [], 'files': {'count': 4, 'types': ['otf', 'ttf', 'woff2']}, 'offline': True, 'sample': 'Aa Bb Cc 123 Ẹ káàárọ̀, ẹ kú alẹ́'}),
    ('app', GAME, {'pictures': ['pic_1', 'pic_2'], 'appKind': 'mini-app', 'uses': ['languages', 'phrases', 'save'], 'offline': 'partly', 'lite': True}),
    ('app', TUTOR, {'pictures': [], 'appKind': 'connected-app', 'uses': [], 'offline': 'no', 'lite': False}),
    ('work', LOGOS, {'pictures': ['pic_1', 'pic_2'], 'days': 7}),
]:
    ITEMS[f"{kind}/{x['code']}"] = {'title': x['title'], 'index': x is not LOGOS, 'canonical': x['path'], 'thing': {**x, 'id': 'one_1', 'about': ABOUT, 'languages': ['en', 'yo', 'fr'], **more}}
ITEMS['market/c9xz4tyw'] = {'private': True, 'canonical': '/market/c9xz4tyw'}
LISTS = {'market': [BOOK, FONT, FREE], 'app': [GAME, TUTOR], 'work': [YORUBA, LOGOS]}


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        path = self.path.split('?')[0].replace('/v1/public/', '')
        if '/pictures/' in path:
            return self.say(200, STILL, 'image/jpeg')
        if path.startswith('licences/'):
            c = LICENCES.get(path.removeprefix('licences/').upper())
            return self.say(200, {'ok': True, 'licence': c}) if c else self.say(404, {'ok': False, 'code': 'notFound'})
        if path == 'basic-phones':
            return self.say(200, {'ok': True, 'places': [{'country': 'NG', 'ways': [{'way': 'dial', 'number': '*384*98*2210#', 'cost': 'free'}, {'way': 'text', 'number': '20880', 'cost': 'usual'}, {'way': 'call', 'number': '+2341700000', 'cost': 'usual'}]}, {'country': 'CI', 'ways': [{'way': 'text', 'number': '+2250700000000', 'cost': 'usual'}]}]})
        m = re.match(r'^shop/(market|app|work)$', path)
        if m:
            empty = 'group=music-audio' in self.path or 'category=music' in self.path
            return self.say(200, {'ok': True, 'items': [] if empty else [x for x in LISTS[m.group(1)] if 'group=books' not in self.path or x['group'] == 'books']})
        if path == 'items/market/b8nq4tyw':
            return self.say(410, {'ok': False, 'code': 'gone'})
        kind = path.replace('items/', '')
        if kind in ITEMS:
            return self.say(200, {'ok': True, 'kind': kind.split('/')[0], 'code': kind.split('/')[1], 'private': False, **ITEMS[kind]})
        self.say(404, {'ok': False, 'code': 'notFound'})

    def say(self, status, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header('content-type', kind)
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


LICENCES = {
    'YL-7KQ4-M2XD': {'number': 'YL-7KQ4-M2XD', 'kind': 'commercial', 'title': 'Lights on the lagoon', 'maker': 'Tunde Adebayo', 'terms': None, 'what': None, 'place': None, 'length': None, 'only': False, 'at': '2026-12-29T10:00:00.000Z', 'until': None, 'name': None},
    'YL-3HNB-W8RT': {'number': 'YL-3HNB-W8RT', 'kind': 'own', 'title': 'Riverside weave, 24 seamless patterns', 'maker': LONG['displayName'], 'terms': None, 'what': 'Curtains, cushions and wallpaper for a small group of family hotels on the coast.', 'place': 'several', 'length': '3y', 'only': True, 'at': '2026-12-29T10:00:00.000Z', 'until': '2029-12-29T10:00:00.000Z', 'name': 'Adaeze Obi'},
}
PAGES = {
    'licensing': '/licensing', 'licence': '/licence/yl-7kq4-m2xd', 'licence-own': '/licence/yl-3hnb-w8rt', 'licence-none': '/licence/yl-0000-0000',
    'basic-phones': '/basic-phones',
    'market': '/market', 'market-books': '/market/books', 'market-none': '/market/music-audio/beats', 'item': f"{BOOK['path']}", 'item-font': f"{FONT['path']}", 'item-closed': '/market/c9xz4tyw',
    'apps': '/apps', 'app': f"{GAME['path']}", 'app-paid': f"{TUTOR['path']}", 'work': '/work', 'work-none': '/work?category=music', 'service': f"{LOGOS['path']}",
}
SIZES = [(360, 'light', 1), (360, 'dark', 1), (390, 'light', 1), (390, 'dark', 1), (768, 'light', 1), (768, 'dark', 1), (1280, 'light', 1), (1280, 'dark', 1), (360, 'light', 2), (390, 'dark', 2), (768, 'light', 2)]
if os.environ.get('L20_CI'):
    SIZES = [(360, 'light', 1), (360, 'light', 2), (390, 'dark', 1), (1280, 'dark', 1)]

api = ThreadingHTTPServer(('127.0.0.1', 3244), Api)
threading.Thread(target=api.serve_forever, daemon=True).start()
site = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3243'], cwd=os.path.join(HERE, '..'), env={**os.environ, 'YUHSHI_API_ORIGIN': 'http://127.0.0.1:3244'}, stdout=subprocess.DEVNULL)
BASE = 'http://127.0.0.1:3243'
report = []
try:
    for _ in range(60):
        try:
            urllib.request.urlopen(f'{BASE}/', timeout=2)
            break
        except Exception:
            time.sleep(0.5)

    class Stay(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a):
            return None

    def where(path):
        try:
            r = urllib.request.build_opener(Stay).open(BASE + path, timeout=10)
        except urllib.error.HTTPError as e:
            r = e
        return r.status, re.sub(r'^https?://[^/]+', '', r.headers.get('location') or '')

    # Old names go on for good, a removed one says it is gone, a kind nobody has is Not found.
    for path, want in {'/market/old-name-k7fq2m9x': (301, f"{BOOK['path']}"), '/market/b8nq4tyw': (410, ''), '/market': (200, ''), '/market/books/comics': (200, ''), '/apps': (200, ''), '/work': (200, ''), '/market/zzzz2222': (404, ''), '/market/nothing': (404, ''), '/market/books/beats': (404, ''), f"/market/{BOOK['code']}": (301, BOOK['path'])}.items():
        if where(path) != want:
            report.append({'state': path, 'problems': [f'answered {where(path)}, not {want}']})
    with sync_playwright() as p:
        b = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
        for name, path in PAGES.items():
            for w, scheme, z in SIZES:
                c = b.new_context(viewport={'width': w // z, 'height': 844 // z}, device_scale_factor=z, color_scheme=scheme)
                pg = c.new_page()
                errs = []
                pg.on('console', lambda m, errs=errs: errs.append(m.text) if m.type == 'error' and 'interactive-widget' not in m.text else None)
                pg.goto(BASE + path)
                pg.wait_for_timeout(400)
                tag = f'm3-{name}-{w}-{scheme}-x{z}'
                problems = pg.evaluate(CHECK)
                robots = pg.evaluate("() => document.querySelector('meta[name=robots]')?.content ?? ''")
                if ('noindex' in robots) != (name in ('service', 'item-closed', 'licence', 'licence-own', 'licence-none')):
                    problems = [*problems, f'robots says {robots!r}']
                pg.screenshot(path=os.path.join(OUT, tag + '.png'), full_page=True)
                if problems or errs:
                    report.append({'state': tag, 'problems': problems, 'console': errs[:3]})
                c.close()
        b.close()
finally:
    site.terminate()
print(json.dumps(report, indent=1))
if report:
    sys.exit(1)
