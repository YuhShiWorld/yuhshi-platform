"""
Screen checks for the YuhAds library on yuhshi.com (registers/ads.v1.json library; build session M5): with ads in two scripts, a search, none, and
when the server can't be reached, with a small stand-in for YuhShi's server. Same sizes and checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/ads.py [out-dir]          (in apps/site; it starts the site itself on 3267)
"""
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-ads'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')


import struct
import zlib


def picture(w, h, rgb):
    chunk = lambda kind, d: struct.pack('>I', len(d)) + kind + d + struct.pack('>I', zlib.crc32(kind + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress((b'\0' + bytes(rgb) * w) * h)) + chunk(b'IEND', b'')


ad = lambda n, **more: {'id': 'adv_01HZZZZZZZZZZZZZZZZZZZZZZ' + n, 'by': 'Okafor Textiles', 'format': 'photo', 'headline': 'Cloth made by hand in Lagos', 'words': 'Handwoven by eleven families, sent as patterns or ready to wear.', 'lang': 'en', 'since': '2026-12-04T09:00:00.000Z', 'running': True, 'countries': ['NG', 'GH', 'GB'], 'places': ['home', 'watch', 'market'], 'picture': 'x', 'video': None, 'host': 'okafor.example', **more}
ADS = [
    ad('1'),
    ad('2', by='Studio Benkirane للتصميم', format='carousel', headline='دروس الخط العربي على الهواء', words='ثمانية دروس مع خطاطين من فاس، تبدأ في يناير.', lang='ar', countries=['MA', 'EG', 'SA', 'AE'], places=['learn', 'yarns'], host='benkirane-calligraphy-and-design-studio.example'),
    ad('3', by='Adom Foods', format='lead', headline='Cooking classes in Accra', words='', countries=[], places=['events'], running=False, picture=None, host=None),
    ad('4', by='Bosnia & Herzegovina Mountain Railways', format='instream', headline='', words='The slow train to Sarajevo runs every morning.', countries=['BA'], places=['instream'], picture=None),
]
SAYS = {'mode': 'full'}
ASKED = []


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        path, _, query = self.path.partition('?')
        if SAYS['mode'] == 'down' or not path.startswith('/v1/public/ads'):
            return self.say(503, {'ok': False})
        if path != '/v1/public/ads':
            return self.say(200, picture(640, 360, (70, 110, 150)), 'image/png')
        ASKED.append(query)
        self.say(200, {'ok': True, 'ads': ADS if SAYS['mode'] == 'full' else [], 'next': '2026-11-20T09:00:00.000Z' if SAYS['mode'] == 'full' else None})

    def say(self, status, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header('content-type', kind)
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


# The address, what the server says, and what has to be on the page.
PAGES = {
    'library': ('/ads', 'full', 'Between YuhYarns'), 'search': ('/ads?q=cloth&country=NG', 'full', 'Older ads'), 'none': ('/ads', 'none', 'No ads are running yet'), 'nothing': ('/ads?q=zzz', 'none', 'No ads match'), 'down': ('/ads', 'down', 'can’t be reached right now'),
}
HIDDEN = set()
SIZES = [(360, 'light', 1), (360, 'dark', 1), (390, 'light', 1), (390, 'dark', 1), (768, 'light', 1), (768, 'dark', 1), (1280, 'light', 1), (1280, 'dark', 1), (360, 'light', 2), (390, 'dark', 2), (768, 'light', 2)]
if os.environ.get('L20_CI'):
    SIZES = [(360, 'light', 1), (360, 'light', 2), (390, 'dark', 1), (1280, 'dark', 1)]

api = ThreadingHTTPServer(('127.0.0.1', 3268), Api)
threading.Thread(target=api.serve_forever, daemon=True).start()
site = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3267'], cwd=os.path.join(HERE, '..'), env={**os.environ, 'YUHSHI_API_ORIGIN': 'http://127.0.0.1:3268'}, stdout=subprocess.DEVNULL)
BASE = 'http://127.0.0.1:3267'
report = []
try:
    for _ in range(60):
        try:
            urllib.request.urlopen(f'{BASE}/', timeout=2)
            break
        except Exception:
            time.sleep(0.5)

    with sync_playwright() as p:
        b = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
        for name, (path, mode, says) in PAGES.items():
            SAYS['mode'] = mode
            for w, scheme, z in SIZES:
                c = b.new_context(viewport={'width': w // z, 'height': 844 // z}, device_scale_factor=z, color_scheme=scheme)
                pg = c.new_page()
                errs = []
                pg.on('console', lambda m, errs=errs: errs.append(m.text) if m.type == 'error' and 'interactive-widget' not in m.text else None)
                pg.goto(BASE + path)
                pg.wait_for_timeout(400)
                if pg.evaluate("() => [...document.querySelectorAll('main img')].some((i) => i.complete && !i.naturalWidth)"):
                    errs.append('a picture did not load')
                tag = f'ads-{name}-{w}-{scheme}-x{z}'
                problems = pg.evaluate(CHECK)
                robots = pg.evaluate("() => document.querySelector('meta[name=robots]')?.content ?? ''")
                if ('noindex' in robots) != (name in HIDDEN):
                    problems = [*problems, f'robots says {robots!r}']
                if says not in pg.inner_text('main'):
                    problems = [*problems, f'does not say {says!r}']
                pg.screenshot(path=os.path.join(OUT, tag + '.png'), full_page=True)
                if problems or errs:
                    report.append({'state': tag, 'problems': problems, 'console': errs[:3]})
                c.close()
        b.close()
    if not any('q=cloth' in x and 'country=NG' in x for x in ASKED):
        report.append({'state': 'search', 'problems': ['the words and country never reached the server']})
    sitemap = urllib.request.urlopen(f'{BASE}/sitemap.xml', timeout=20).read().decode()
    if '<loc>https://yuhshi.com/ads</loc>' not in sitemap:
        report.append({'state': 'sitemap', 'problems': ['/ads is missing']})
finally:
    site.terminate()
print(json.dumps(report, indent=1))
if report:
    sys.exit(1)
