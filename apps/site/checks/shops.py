"""
Screen checks for a shop's public page (registers/shops.v1.json onSite; build session M5), with things to show: a small
stand-in for YuhShi's server. Same sizes and checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/shops.py [out-dir]          (in apps/site; it starts the site itself on 3253)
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
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-shops'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')
STILL = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'fixtures', 'still.jpg'), 'rb').read()
ADAEZE = {'username': 'adaeze.makes', 'displayName': 'Adaeze Obi', 'country': 'NG'}
LONG = {'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'country': 'ZA'}


CODE = 'k7fq2m9x'
PATH = f'/shop/okafor-and-daughters-textile-studio-{CODE}'
SHOP = {'name': 'Okafor and Daughters Textile Studio', 'line': 'Handwoven cloth and patterns from Lagos, made one at a time', 'by': LONG,
        'about': 'I draw every pattern by hand and weave the first piece myself before it goes on sale.\n\nNew patterns come at the start of each month.'}
card = lambda base, code, title, category, free=True, picture='pic_1', icon=None, line=None: {'code': code, 'title': title, 'line': line, 'category': category, 'group': None, 'free': free, 'picture': picture, 'icon': icon, 'by': LONG, 'path': f'/{base}/{code}'}
LISTS = {
    'shop/market': {'items': [card('market', 'r4tw8hzn', 'Adire pattern pack: 40 seamless tiles', 'patterns', False), card('market', 'x3ad6pqe', 'Jollof, 12 ways', 'recipe-books'), card('market', 'q8vh3kre', 'Sahel Display', 'fonts', False, None)]},
    'shop/app': {'items': [card('apps', 'w5nk9tdq', 'Pattern Match', 'tools', icon='pic_9', picture=None, line='See a pattern on your own room before you choose it')]},
    'shop/work': {'items': [card('work', 'p2kd7vmr', 'Patterns drawn for your family', 'design', None)]},
    'learn/courses': {'courses': [{'code': 'h3ry7cpa', 'title': 'Your first adire cloth', 'language': 'en', 'seconds': 3400, 'subject': 'crafts', 'level': 'beginner', 'teacher': LONG, 'rating': 4.8, 'path': '/courses/h3ry7cpa', 'lessonCount': 5, 'paid': True, 'still': 'h3ry7cpa'}]},
    'events': {'events': [{'id': 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2', 'title': 'The story behind adire, told while the cloth dries', 'about': None, 'topic': 'crafts', 'place': 'NG', 'language': 'en', 'startsAt': '2027-01-10T18:00:00.000Z', 'minutes': 60, 'live': False, 'ended': False, 'priceCents': None, 'host': LONG}]},
}


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        path, _, query = self.path.partition('?')
        path = path.replace('/v1/public/', '')
        if '/pictures/' in path or '/stills/' in path:
            return self.say(200, STILL, 'image/jpeg')
        m = re.match(r'^items/shop/(\w+)$', path)
        if m:
            code = m.group(1)
            if code in (CODE, 'e3ptyshp', 'pkrtysh2'):
                return self.say(200, {'ok': True, 'kind': 'shop', 'code': code, 'private': False, 'title': SHOP['name'], 'index': True, 'canonical': PATH.replace(CODE, code), 'shop': SHOP})
            return self.say(200, {'ok': True, 'kind': 'shop', 'code': code, 'private': True, 'canonical': f'/shop/{code}'}) if code == 'c9xz4tyw' else self.say(404, {'ok': False, 'code': 'notFound'})
        if path in LISTS:
            if 'e3ptyshp' in query:
                return self.say(200, {'ok': True, **{k: [] for k in LISTS[path]}})
            if 'pkrtysh2' in query and path in ('events', 'shop/market'):
                return self.say(503, {'ok': False, 'code': 'unavailable'})
            return self.say(200, {'ok': True, **LISTS[path]})
        self.say(404, {'ok': False, 'code': 'notFound'})

    def say(self, status, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header('content-type', kind)
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


PAGES = {'shop': f'/en{PATH}', 'shop-empty': f"/en{PATH.replace(CODE, 'e3ptyshp')}", 'shop-partly': f"/en{PATH.replace(CODE, 'pkrtysh2')}", 'shop-closed': '/en/shop/c9xz4tyw'}
SIZES = [(360, 'light', 1), (360, 'dark', 1), (390, 'light', 1), (390, 'dark', 1), (768, 'light', 1), (768, 'dark', 1), (1280, 'light', 1), (1280, 'dark', 1), (360, 'light', 2), (390, 'dark', 2), (768, 'light', 2)]
if os.environ.get('L20_CI'):
    SIZES = [(360, 'light', 1), (360, 'light', 2), (390, 'dark', 1), (1280, 'dark', 1)]

api = ThreadingHTTPServer(('127.0.0.1', 3254), Api)
threading.Thread(target=api.serve_forever, daemon=True).start()
site = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3253'], cwd=os.path.join(HERE, '..'), env={**os.environ, 'YUHSHI_API_ORIGIN': 'http://127.0.0.1:3254'}, stdout=subprocess.DEVNULL)
BASE = 'http://127.0.0.1:3253'
report = []
try:
    for _ in range(60):
        try:
            urllib.request.urlopen(f'{BASE}/en', timeout=2)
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
    for path, want in {f'/en/shop/old-name-{CODE}': (301, f'/en{PATH}'), '/en/shop/zzzz2222': (404, ''), f'/shop/{CODE}': (302, f'/en/shop/{CODE}')}.items():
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
                tag = f'shops-{name}-{w}-{scheme}-x{z}'
                problems = pg.evaluate(CHECK)
                robots = pg.evaluate("() => document.querySelector('meta[name=robots]')?.content ?? ''")
                if ('noindex' in robots) != (name == 'shop-closed'):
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
