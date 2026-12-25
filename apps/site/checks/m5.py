"""
Screen checks for the price pages and the YuhAds library (build session M5), with a small stand-in for YuhShi's server that answers with a
country's money. Same sizes and checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/m5.py [out-dir]          (in apps/site; it starts the site itself on 3251)
"""
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-m5'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')
AD = {'id': 'adv_01J00000000000000000000001', 'by': 'Okafor and Daughters Textile Studio', 'format': 'carousel', 'headline': 'Learn adire from our weavers in Lagos', 'words': 'Three online workshops, cloth and dye sent to you before each one starts.', 'lang': 'en', 'since': '2026-12-20T08:00:00.000Z', 'running': True, 'countries': ['GB', 'GH', 'NG', 'US'], 'places': ['events', 'yarns', 'end'], 'picture': None, 'video': None, 'host': 'workshops.okafordaughters.example'}
MISS = {**AD, 'id': 'adv_01J00000000000000000000002', 'by': 'مقهى النيل', 'format': 'photo', 'headline': 'قهوة من أسوان إلى بابك', 'words': 'نحمصها كل صباح.', 'lang': 'ar', 'running': False, 'countries': [], 'host': None}
MONEY = {'ID': {'currency': 'IDR', 'rate': 16250}, 'NG': {'currency': 'NGN', 'rate': 1520.4}}


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        code = self.path.split('/')[-1]
        ads = {'ads': [] if 'q=' in self.path else [AD, MISS], 'next': None if 'q=' in self.path else '2026-12-01T08:00:00.000Z'} if self.path.startswith('/v1/public/ads') else None
        data = json.dumps({'ok': True, **ads} if ads else {'ok': True, **MONEY.get(code, {'currency': 'USD', 'rate': 1})}).encode()
        self.send_response(200)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


# Without a country, in long local amounts, with a long name, and where the money has no rate.
PAGES = {'pricing': '/pricing', 'pricing-long': '/pricing?country=GS', 'personal': '/pricing/personal', 'personal-local': '/pricing/personal?country=id', 'business': '/pricing/business?country=ng', 'extras': '/pricing/extras?country=GH', 'ads': '/ads', 'ads-none': '/ads?q=kente'}
SIZES = [(360, 'light', 1), (360, 'dark', 1), (390, 'light', 1), (390, 'dark', 1), (768, 'light', 1), (768, 'dark', 1), (1280, 'light', 1), (1280, 'dark', 1), (360, 'light', 2), (390, 'dark', 2), (768, 'light', 2)]
if os.environ.get('L20_CI'):
    SIZES = [(360, 'light', 1), (360, 'light', 2), (390, 'dark', 1), (1280, 'dark', 1)]

api = ThreadingHTTPServer(('127.0.0.1', 3252), Api)
threading.Thread(target=api.serve_forever, daemon=True).start()
site = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3251'], cwd=os.path.join(HERE, '..'), env={**os.environ, 'YUHSHI_API_ORIGIN': 'http://127.0.0.1:3252'}, stdout=subprocess.DEVNULL)
BASE = 'http://127.0.0.1:3251'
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

    # The old names of these pages lead here for good; a page without a language opens in the reader's.
    for path, want in {'/en/plans/pass/?utm_source=x': (301, '/pricing/personal'), '/en': (301, '/'), '/en/pricing': (301, '/pricing'), '/ar/pricing': (302, '/pricing'), '/llms.txt': (200, ''), '/plans/pass': (301, '/pricing/personal'), '/plans/org': (301, '/pricing/business'), '/plans/addon': (301, '/pricing/extras'), '/plans/solo': (301, '/pricing/personal'), '/pricing': (200, ''), '/pricing/personal': (200, '')}.items():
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
                tag = f'm5-{name}-{w}-{scheme}-x{z}'
                problems = pg.evaluate(CHECK)
                pg.screenshot(path=os.path.join(OUT, tag + '.png'), full_page=True)
                if problems or errs:
                    report.append({'state': tag, 'problems': problems, 'console': errs[:3]})
                c.close()
        # Choosing a country and pressing the button shows its prices, and the country goes along to the next page.
        c = b.new_context(viewport={'width': 390, 'height': 844})
        pg = c.new_page()
        pg.goto(f'{BASE}/pricing')
        pg.get_by_label('Your country').select_option('NG')
        pg.get_by_role('button', name='Show prices').click()
        pg.wait_for_url('**/pricing?country=NG')
        pg.get_by_role('link', name='See YuhPass plans').click()
        pg.wait_for_url('**/pricing/personal?country=ng')
        if 'Prices for Nigeria' not in pg.inner_text('main') or '₦' not in pg.inner_text('main') and 'NGN' not in pg.inner_text('main'):
            report.append({'state': 'choosing', 'problems': ['the country was lost on the way']})
        c.close()
        b.close()
finally:
    site.terminate()
print(json.dumps(report, indent=1))
if report:
    sys.exit(1)
