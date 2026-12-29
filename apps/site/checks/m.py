"""
Screen checks for yuhshi.com/status and a country's page with things shared from there (M): a small stand-in for YuhShi's
server answers what the real one does. Same sizes and checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/m.py [out-dir]          (in apps/site; it starts the site itself on 3255)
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
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-m'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')
ADAEZE = {'username': 'adaeze.makes', 'displayName': 'Adaeze Obi', 'country': 'NG'}
T = ['2026-12-24T14:02:00.000Z', '2026-12-24T14:31:00.000Z', '2026-12-24T16:20:00.000Z']
WORKS = [{'id': i, 'state': 'not-open' if i == 'calls' else 'works', 'since': None} for i in ('app', 'media', 'calls', 'paying', 'emails')]
STATUS = {
    'good': {'at': T[2], 'parts': WORKS, 'notes': [], 'past': []},
    'bad': {
        'at': T[2], 'parts': [{'id': 'app', 'state': 'works', 'since': None}, {'id': 'media', 'state': 'trouble', 'since': T[0]}, {'id': 'calls', 'state': 'planned', 'since': T[1]}, {'id': 'paying', 'state': 'slow', 'since': T[0]}, {'id': 'emails', 'state': 'works', 'since': None}],
        'notes': [{'id': 'a', 'parts': ['paying'], 'state': 'slow', 'opened': T[0], 'ended': None, 'words': [{'at': T[0], 'words': 'Paying by card takes longer than usual. Nobody is charged twice.'}, {'at': T[1], 'words': 'It is getting better.'}]},
                  {'id': 'b', 'parts': ['app', 'emails'], 'state': 'trouble', 'opened': T[0], 'ended': T[1], 'words': [{'at': T[0], 'words': 'Codes by email came late.'}, {'at': T[1], 'words': 'They come at once again.'}]}],
        'past': [{'part': 'calls', 'from': T[0], 'to': T[1]}],
    },
}
TABLES = [{'id': 'reports', 'title': 'What people reported', 'about': 'By the reason they chose. One thing can be reported by several people.', 'lines': [{'name': 'Scam or asking for money', 'n': 1284}, {'name': 'Harassment or bullying', 'n': 310}, {'name': 'Someone may hurt themselves', 'n': None}, {'name': 'Threats or violence', 'n': None}]},
          {'id': 'videos', 'title': 'Videos taken down', 'about': 'By the rule they broke, whether our own checks or a report found them.', 'lines': [{'name': 'No scams', 'n': 96}], 'total': 96},
          {'id': 'copyright', 'title': 'Copyright and trademark notices', 'about': 'Sent by the people who own the work or the mark.', 'lines': []}]
REPORT = {'half': '2027-1', 'shownAt': '2027-08-12T09:00:00.000Z', 'changedAt': '2027-09-02T09:00:00.000Z', 'why': 'We added a line about appeals.', 'words': '## What stood out\n\nMost reports were about scams.\n\n- Links in first messages from new accounts are held back now\n- Appeals are answered within two days', 'tables': TABLES}
REPORTS = {'items': [{k: REPORT[k] for k in ('half', 'shownAt', 'changedAt')}, {'half': '2026-2', 'shownAt': '2027-02-20T09:00:00.000Z', 'changedAt': None}], 'next': {'half': '2027-2', 'by': '2028-03-01'}}
EXB = 'exb_01JDX4Q2M8N5P6R7S8T9V0W1Y2'
ABOUT_SHOW = 'Three makers on the paths their grandmothers walked, drawn, carved and woven. Each work was made close to the well it shows.'
SHOT = lambda n, w=1200, h=900: {'id': f'pho_{n}', 'width': w, 'height': h}
SHOW = {'id': EXB, 'title': 'The way to the well', 'about': ABOUT_SHOW, 'closes': '2099-03-04', 'by': {'username': 'amara.ngozi.ada.okafor.eze'}, 'works': [
    {'id': 'pfp_1', 'title': 'Clay path in the first rain', 'about': '', 'part': 'Painted by hand', 'year': 2025, 'label': 'Look at the left edge: the line is a rope, not a snake.', 'pictures': [SHOT(1)], 'by': {'username': 'amara.ngozi.ada.okafor.eze'}},
    {'id': 'pfp_2', 'title': 'Carved gourd with the names of nine wells', 'about': 'I cut it over two dry seasons.', 'part': 'All the carving', 'year': 2024, 'label': '', 'pictures': [SHOT(2, 900, 1200), SHOT(3, 900, 1200)], 'by': {'username': 'yaw.mensah'}}]}
SHOWS = {'items': [{'id': EXB, 'title': 'The way to the well', 'closes': '2099-03-04', 'at': '2026-12-20T09:00:00.000Z', 'by': SHOW['by'], 'cover': SHOT(1)}]}
NOW = {'state': 'good'}
LISTS = {
    '/v1/public/shop/market': {'items': [{'code': 'k7fq2m9x', 'title': 'The night market of Onitsha: a graphic story in six parts', 'line': None, 'category': 'comics', 'group': 'books', 'free': False, 'picture': None, 'icon': None, 'by': ADAEZE, 'path': '/market/the-night-market-of-onitsha-k7fq2m9x'}]},
    '/v1/public/shop/work': {'items': [{'code': 'q8vh3kre', 'title': 'Yoruba and English, both ways', 'line': None, 'category': 'translation', 'group': None, 'free': None, 'picture': None, 'icon': None, 'by': ADAEZE, 'path': '/work/yoruba-and-english-both-ways-q8vh3kre'}]},
}


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        path = self.path.split('?')[0]
        body = None if NOW['state'] == 'silent' else {'ok': True, 'status': STATUS[NOW['state']]} if path == '/v1/public/status' else {'ok': True, **({'items': []} if NOW['state'] == 'none' else SHOWS)} if path == '/v1/public/exhibitions' else {'ok': True, 'exhibition': SHOW} if path == f'/v1/public/exhibitions/{EXB}' else {'ok': True, **({**REPORTS, 'items': []} if NOW['state'] == 'none' else REPORTS)} if path == '/v1/public/transparency' else {'ok': True, 'report': REPORT} if path == '/v1/public/transparency/2027-1' else {'ok': True, **LISTS.get(path, {'items': [], 'events': [], 'lessons': [], 'courses': []})}
        data = json.dumps(body or {'ok': False}).encode()
        self.send_response(200 if body else 503)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


PAGES = {'status-good': '/status', 'status-bad': '/status', 'status-silent': '/status', 'exhibitions-good': '/exhibitions', 'exhibitions-none': '/exhibitions', 'exhibitions-silent': '/exhibitions', 'exhibitions-one': '/exhibitions/' + EXB[4:].lower(), 'transparency-good': '/transparency', 'transparency-none': '/transparency', 'transparency-silent': '/transparency', 'transparency-one': '/transparency/2027-1', 'country': '/countries/nigeria', 'form-pledge': '/', 'form-feedback': '/feedback'}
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
            NOW['state'] = name.split('-')[-1] if name.startswith(('status', 'transparency', 'exhibitions')) else 'good'
            for w, scheme, z in SIZES:
                c = b.new_context(viewport={'width': w // z, 'height': 844 // z}, device_scale_factor=z, color_scheme=scheme)
                pg = c.new_page()
                errs = []
                pg.on('console', lambda m, errs=errs: errs.append(m.text) if m.type == 'error' and 'interactive-widget' not in m.text else None)
                pg.goto(BASE + path)
                pg.wait_for_timeout(400)
                if name.startswith('form-'):
                    # Sent with nothing in it: each box says what to do (rule "before-sending").
                    form = pg.locator('form[method=post], form.pledge').first
                    form.locator('button[type=submit]').first.click()
                    pg.locator('.form-need').first.wait_for(timeout=5000)
                    pg.wait_for_timeout(300)
                    assert pg.evaluate("document.activeElement.getAttribute('aria-invalid') === 'true' && document.activeElement === document.querySelector('[aria-invalid=true]')"), 'the person is not taken to the first box'
                tag = f'{name}-{w}-{scheme}-x{z}'
                problems = pg.evaluate(CHECK)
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
