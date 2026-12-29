"""
Screen checks for YuhPartners and YuhDev on yuhshi.com (registers/yuhpartners.v1.json, yuhdev.v1.json; build session M5):
the pages about them, YuhAPI's reference, and the page behind a partner's link, with a small stand-in for YuhShi's server. Same sizes and checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/partners.py [out-dir]          (in apps/site; it starts the site itself on 3255)
"""
import base64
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

# A small drawing, as the server gives pictures (WebP).
SHOT = base64.b64decode('UklGRloDAABXRUJQVlA4IE4DAABQJQCdASpAAfAAPu12uFSpp6WjJDFIUTAdiWVu4XNA/p9a8ferQ5t5ud1fSO3drPF6tqH2A4uZ7B+6qq+24CJUxa4tVw0z4Zi12+Mxa4tVw0z4aITAPUxa4tVxFs4OY+Cpcl3HNYM79Wk67Hn9Uk9zcMxa4c2RcEOx65AS7ejB2y/U75OQVOc5WSb0MtI19uLD+DmpzoaAsMOiXMcBLyYs7hecFghWn0VNM1LtWNM+GX/2rnqvhT2InmBf+BtzU50KqyYAno0/KvIE6HBYrJ5VvrDNqHPFg5zoaZ7TTBsBr2brhK22nmUV3FtzU50Kn451+3Fa+Ew1UEVCxU5iuGmfDODKDt3yqxZ6OmAPCTRivxa2JHjRLi1XDTPhp6raE+GYtcWq4adE5OQVOdDTPhmLXFgAAP797Kf+hW4fQKpa/Wdv5gFpuChgD4IAFL4sdcOYm2tUJbOvY8GMps8qbLNnZMOgHsPR4ys8amvyHDqf5A1nSuTiCOvfHKUUPSe6Np13AyWuK/6FfIx7l3sm4G8eHoEKA/rEwFkW8p+sGMq9eCOW4BUzRpOKq4AUnuHfxfe3x+9Xv8V5lWd//Sp++ArLwhrutvL0JMDrePNbb9EJl6gQTZRnStWEMsvT7PcRxVsieoRfoLJUzFa514OY0RCjRyteFvBpc0Jzhoyt5L+oH1OefvnpZIoWzqE6dVBXtyXLPgasvmRO+m880pE281Ne9OO0KsfAwUqAQlSYh7aAcIogPA8CskJhR+NQ/cFGdzde6SeC5A8pKIvDaCzJ1yuVxkWzVy4EVOBHasky7ap0gDAFyeFrEJkN5pdBSNkWFQuQY99DPGoW2hQRnpHsHsi3VjlPxuwzJU+bSbCWJ82n9GxUeFHBeOemY8bSWB/0wmSq0ng7rbYZ23KnTgtilZCwwPNICdNYB2oAecOVZeYJ6HINOiFCjqFTER3bOABLTvkB7pqpzv2fKdQiYV3VaRSQPEvliP8dvJAnEuBtivmBBA+2GpmvkZvqfJPdJ+FHBQAImzah7fdwJG5lsbIjzPYPahYNbWirqFQQQq+x0CkQnNyekAmxoZWOSIYSOAz/K2rK9wXqK2oj7mT7rXuqukY+K0lMszbHACmUAAAAAAA=')


RECEIPTS = {'k7fq2m9xabcdefgh': {'at': '2026-12-23T10:05:00.000Z', 'until': '2027-01-22T10:05:00.000Z', 'currency': 'USD', 'test': True, 'amountMinor': 2999, 'backMinor': 1000, 'items': [
    {'orderId': 'ord_01JDX4Q2M8N5P6R7S8T9V0W1Y2', 'title': 'Kente patterns for screens and paper, twelve colours', 'qty': 1, 'option': 'For work', 'amountMinor': 1999, 'taxMinor': 260, 'back': False, 'seller': {'username': 'amara.ngozi', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze'}},
    {'orderId': 'ord_01JDX4Q2M8N5P6R7S8T9V0W1Y3', 'title': 'أمسية القهوة', 'qty': 2, 'option': None, 'amountMinor': 1000, 'taxMinor': 0, 'back': True, 'seller': {'username': 'kofi.b', 'displayName': 'Kofi Boateng'}}]}}

class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        path, _, query = self.path.partition('?')
        path = path.replace('/v1/public/', '')
        code = path.removeprefix('partners/')
        if code in WHO:
            return self.say(200, {'ok': True, 'partner': WHO[code]})
        if path.removeprefix('receipts/') in RECEIPTS:
            return self.say(200, {'ok': True, 'receipt': RECEIPTS[path.removeprefix('receipts/')]})
        if path.removeprefix('certificates/') in CERTS:
            return self.say(200, {'ok': True, 'certificate': CERTS[path.removeprefix('certificates/')]})
        if path == 'ad-reports/k7fq2m9xabcdefgh':
            return self.say(200, {'ok': True, 'report': REPORT, 'until': '2027-01-05T10:00:00.000Z'})
        if path == 'people/ama.mensah/portfolio':
            shot = lambda n, w, h: {'id': f'pho_{n}', 'width': w, 'height': h}
            return self.say(200, {'ok': True, 'index': False, 'portfolio': {'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'line': 'I draw labels people read', 'about': 'Labels, posters and signs in Twi and English, drawn by hand.', 'kinds': ['design', 'translation'], 'pieces': [
                {'title': 'Labels for a honey maker in Kumasi', 'about': 'Two sisters keep forty hives and wanted a label their mother could read without glasses.', 'part': 'All the drawings', 'year': 2025, 'pictures': [shot(1, 1200, 900), shot(2, 900, 1200)], 'on': None},
                {'title': 'Weaving, from the first thread to the last', 'about': '', 'part': '', 'year': None, 'pictures': [], 'on': 'video'}]}})
        if path.startswith('people/ama.mensah/portfolio/pictures/'):
            return self.say(200, SHOT, 'image/webp')
        self.say(404, {'ok': False, 'code': 'notFound'})

    def say(self, status, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header('content-type', kind)
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


# A report of an ad, shared by a link that ends by itself.
REPORT = {'name': 'Handwoven scarves', 'business': 'Okafor Textiles', 'format': 'video', 'from': '2026-12-01', 'to': '2026-12-28', 'madeAt': '2026-12-29T10:00:00.000Z', 'salesDays': 7, 'returnDays': 60,
          'facts': {'views': 48210, 'clicks': 1204, 'spentCents': 28926, 'watched': 9120, 'video': [21400, 15020, 11310, 9120, 7480], 'leads': None, 'messages': None, 'installs': None, 'done': None, 'has': ['sales'], 'places': 0, 'sales': 61, 'returned': None, 'offer': {'code': 'AMA-10', 'count': 14, 'on': '2026-12-28'}},
          'by': {'place': {'rows': [{'key': 'home', 'views': 30110, 'clicks': 802}, {'key': 'end', 'views': 18100, 'clicks': 402}], 'others': None}, 'country': {'rows': [{'key': 'GH', 'views': 25100, 'clicks': 790}, {'key': 'CM', 'views': 14200, 'clicks': 280}, {'key': 'GQ', 'views': 6010, 'clicks': 101}], 'others': {'views': 2900, 'clicks': 33}}, 'language': {'rows': [{'key': 'en', 'views': 33000, 'clicks': 900}, {'key': 'fr', 'views': 15210, 'clicks': 304}], 'others': None},
                 'topic': {'rows': [{'key': 'music', 'views': 900, 'clicks': 22}, {'key': 'Kente', 'views': 610, 'clicks': 20}], 'others': None}, 'device': {'rows': [{'key': 'phone', 'views': 41000, 'clicks': 1010}, {'key': 'computer', 'views': 7210, 'clicks': 194}], 'others': None}, 'hour': {'rows': [{'key': '15', 'views': 20110, 'clicks': 402}, {'key': '18', 'views': 28100, 'clicks': 802}], 'others': None}}}

PAGES = {'about': '/partners', 'developers': '/developers', 'api': '/developers/api', 'affiliate': '/partner/k7fq2m9x', 'reseller': '/partner/r4tw8hzn', 'gone': '/partner/zzzz2222',
         'certificates': '/certificates', 'cert-course': '/certificate/k7fq2m9xabcd', 'cert-language': '/certificate/r4tw8hznabcd', 'cert-gone': '/certificate/zzzz2222abcd', 'ad-report': '/ad-report/k7fq2m9xabcdefgh', 'ad-report-gone': '/ad-report/zzzz2222abcdefgh', 'extras': '/pricing/extras',
         'pay': '/pay', 'receipt': 'pay:/r/K7FQ2M9XABCDEFGH', 'receipt-gone': 'pay:/r/zzzz2222abcdefgh', 'business': '/business', 'campaigns': '/campaigns', 'insights': '/insights', 'talent': '/talent', 'surveys': '/surveys', 'opportunities': '/opportunities', 'welcome': '/welcome-circle', 'projects': '/projects', 'portfolios': '/portfolios', 'tutoring': '/tutoring', 'portfolio': '/@ama.mensah/portfolio', 'portfolio-gone': '/@kofi.sounds/portfolio'}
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
                c = b.new_context(viewport={'width': w // z, 'height': 844 // z}, device_scale_factor=z, color_scheme=scheme, extra_http_headers={'x-forwarded-host': 'pay.yuhshi.com'} if path.startswith('pay:') else {})
                pg = c.new_page()
                errs = []
                pg.on('console', lambda m, errs=errs: errs.append(m.text) if m.type == 'error' and 'interactive-widget' not in m.text else None)
                # pay.yuhshi.com is the same site behind another name (apps/edge tells it which).
                pg.goto(BASE + path.removeprefix('pay:'))
                pg.wait_for_timeout(400)
                tag = f'partners-{name}-{w}-{scheme}-x{z}'
                for d in pg.locator('details').all():
                    d.evaluate('(x) => { x.open = true; }')
                problems = pg.evaluate(CHECK)
                if name == 'portfolio-gone':  # its own answer is Not found
                    errs = [e for e in errs if '404' not in e]
                if name == 'portfolio' and not pg.evaluate("async () => { const all = [...document.querySelectorAll('main img, li img')]; await Promise.all(all.map((i) => i.decode().catch(() => null))); return all.length > 1 && all.every((i) => i.naturalWidth > 0); }"):
                    problems.append('a picture did not load')
                robots = pg.evaluate("() => document.querySelector('meta[name=robots]')?.content ?? ''")
                if ('noindex' in robots) != (name in ('affiliate', 'reseller', 'gone', 'cert-course', 'cert-language', 'cert-gone', 'ad-report', 'ad-report-gone', 'portfolio', 'portfolio-gone', 'receipt', 'receipt-gone')):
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
