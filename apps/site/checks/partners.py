"""
Screen checks for YuhPartners and YuhDev on yuhshi.com (registers/yuhpartners.v1.json, yuhdev.v1.json; build session M5):
the pages about them, YuhAPI's reference, and the page behind a partner's link, with a small stand-in for YuhShi's server. Same sizes and checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/partners.py [out-dir]          (in apps/site; it starts the site itself on 3255)
"""
import json
import os
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-partners'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')


WHO = {'k7fq2m9x': {'name': 'Amara Ngozi Adaeze Okafor-Eze', 'programme': 'affiliate', 'percent': 25}, 'r4tw8hzn': {'name': 'Kwame and Partners Communications Agency', 'programme': 'reseller', 'percent': 20}}

CERTS = {'k7fq2m9xabcd': {'kind': 'course', 'name': 'Amara Ngozi Adaeze Okafor-Eze', 'title': 'Everyday Twi: greetings, the market, and asking an elder for the way', 'teacherName': 'Kofi Boateng', 'language': None, 'hours': None, 'lessons': 14, 'seconds': 13320, 'finishedAt': '2026-12-20T10:00:00.000Z', 'madeAt': '2026-12-21T10:00:00.000Z'},
         'r4tw8hznabcd': {'kind': 'language', 'name': 'سارة العلمي', 'title': None, 'teacherName': None, 'language': 'sw', 'hours': 20, 'lessons': 63, 'seconds': 72000, 'finishedAt': '2026-12-20T10:00:00.000Z', 'madeAt': '2026-12-21T10:00:00.000Z'}}


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        path, _, query = self.path.partition('?')
        path = path.replace('/v1/public/', '')
        code = path.removeprefix('partners/')
        if code in WHO:
            return self.say(200, {'ok': True, 'partner': WHO[code]})
        if path.removeprefix('certificates/') in CERTS:
            return self.say(200, {'ok': True, 'certificate': CERTS[path.removeprefix('certificates/')]})
        if path == 'people/ama.mensah/portfolio':
            shot = lambda n, w, h: {'id': f'pho_{n}', 'width': w, 'height': h}
            return self.say(200, {'ok': True, 'index': False, 'portfolio': {'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'line': 'I draw labels people read', 'about': 'Labels, posters and signs in Twi and English, drawn by hand.', 'kinds': ['design', 'translation'], 'pieces': [
                {'title': 'Labels for a honey maker in Kumasi', 'about': 'Two sisters keep forty hives and wanted a label their mother could read without glasses.', 'part': 'All the drawings', 'year': 2025, 'pictures': [shot(1, 1200, 900), shot(2, 900, 1200)], 'on': None},
                {'title': 'Weaving, from the first thread to the last', 'about': '', 'part': '', 'year': None, 'pictures': [], 'on': 'video'}]}})
        if path.startswith('people/ama.mensah/portfolio/pictures/'):
            return self.say(200, b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><rect width="1200" height="900" fill="#FDE68A"/><circle cx="600" cy="430" r="250" fill="#F59E0B"/></svg>', 'image/webp')
        self.say(404, {'ok': False, 'code': 'notFound'})

    def say(self, status, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header('content-type', kind)
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


PAGES = {'about': '/partners', 'developers': '/developers', 'api': '/developers/api', 'affiliate': '/partner/k7fq2m9x', 'reseller': '/partner/r4tw8hzn', 'gone': '/partner/zzzz2222',
         'certificates': '/certificates', 'cert-course': '/certificate/k7fq2m9xabcd', 'cert-language': '/certificate/r4tw8hznabcd', 'cert-gone': '/certificate/zzzz2222abcd', 'extras': '/pricing/extras',
         'business': '/business', 'campaigns': '/campaigns', 'insights': '/insights', 'talent': '/talent', 'surveys': '/surveys', 'opportunities': '/opportunities', 'projects': '/projects', 'portfolios': '/portfolios', 'portfolio': '/@ama.mensah/portfolio', 'portfolio-gone': '/@kofi.sounds/portfolio'}
SIZES = [(360, 'light', 1), (360, 'dark', 1), (390, 'light', 1), (390, 'dark', 1), (768, 'light', 1), (768, 'dark', 1), (1280, 'light', 1), (1280, 'dark', 1), (360, 'light', 2), (390, 'dark', 2), (768, 'light', 2)]
if os.environ.get('L20_CI'):
    SIZES = [(360, 'light', 1), (360, 'light', 2), (390, 'dark', 1), (1280, 'dark', 1)]

api = ThreadingHTTPServer(('127.0.0.1', 3256), Api)
threading.Thread(target=api.serve_forever, daemon=True).start()
site = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3255'], cwd=os.path.join(HERE, '..'), env={**os.environ, 'YUHSHI_API_ORIGIN': 'http://127.0.0.1:3256'}, stdout=subprocess.DEVNULL)
BASE = 'http://127.0.0.1:3255'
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
        for name, path in PAGES.items():
            for w, scheme, z in SIZES:
                c = b.new_context(viewport={'width': w // z, 'height': 844 // z}, device_scale_factor=z, color_scheme=scheme)
                pg = c.new_page()
                errs = []
                pg.on('console', lambda m, errs=errs: errs.append(m.text) if m.type == 'error' and 'interactive-widget' not in m.text else None)
                pg.goto(BASE + path)
                pg.wait_for_timeout(400)
                tag = f'partners-{name}-{w}-{scheme}-x{z}'
                for d in pg.locator('details').all():
                    d.evaluate('(x) => { x.open = true; }')
                problems = pg.evaluate(CHECK)
                robots = pg.evaluate("() => document.querySelector('meta[name=robots]')?.content ?? ''")
                if ('noindex' in robots) != (name in ('affiliate', 'reseller', 'gone', 'cert-course', 'cert-language', 'cert-gone', 'portfolio', 'portfolio-gone')):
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
