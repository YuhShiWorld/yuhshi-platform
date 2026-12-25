"""
Screen checks for YuhSupport on yuhshi.com (build session M1): the service first, then what about it, and what is sent,
with a small stand-in for YuhShi's server (apps/api/src/modules/support.ts). Same sizes and checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/m1.py [out-dir]          (in apps/site; it starts the site itself on 3247)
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
ROOT = os.path.join(HERE, '..', '..', '..')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-m1'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')
R = json.load(open(os.path.join(ROOT, 'registers', 'support.v1.json')))['routing']
WORDS = dict(re.findall(r'"(support\.(?:service|area)Name\.\w+)": "([^"]+)"', open(os.path.join(ROOT, 'packages', 'i18n', 'src', 'packs', 'lanes', 'm1.en.ts')).read()))
HELP = {'ok': True, 'topics': [], 'groups': [], 'services': [{'id': s['id'], 'name': WORDS[f"support.serviceName.{s['id']}"], 'areas': [{'id': a, 'name': WORDS[f'support.areaName.{a}']} for a in dict.fromkeys([*[x['id'] for x in s['areas']], *R['everyService']])]} for s in R['services']]}
sent = []


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        self.say(200, HELP) if self.path.startswith('/v1/public/help') else self.say(404, {'ok': False, 'code': 'notFound'})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['content-length'])))
        sent.append(body)
        if body.get('words') == 'refuse':
            return self.say(422, {'ok': False, 'code': 'invalid', 'message': 'Check the email address.'})
        self.say(200, {'ok': True, 'key': 'a' * 24, 'number': 'YS-4K7QW2', 'topic': 'account', 'state': 'open', 'urgent': False, 'here': False, 'messages': []})

    def say(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


PAGES = {'service': '/en/support', 'area': '/en/support?service=account', 'problem': '/en/support?service=yuhvids&area=upload&problem=Check+the+email+address.'}
SIZES = [(360, 'light', 1), (390, 'dark', 1), (768, 'light', 1), (1280, 'dark', 1), (360, 'light', 2)]
api = ThreadingHTTPServer(('127.0.0.1', 3248), Api)
threading.Thread(target=api.serve_forever, daemon=True).start()
site = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3247'], cwd=os.path.join(HERE, '..'), env={**os.environ, 'YUHSHI_API_ORIGIN': 'http://127.0.0.1:3248'}, stdout=subprocess.DEVNULL)
BASE = 'http://127.0.0.1:3247'
report = []
try:
    for _ in range(60):
        try:
            urllib.request.urlopen(f'{BASE}/en', timeout=2)
            break
        except Exception:
            time.sleep(0.5)
    with sync_playwright() as p:
        b = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
        for name, path in PAGES.items():
            for w, scheme, z in SIZES:
                c = b.new_context(viewport={'width': w // z, 'height': 844 // z}, device_scale_factor=z, color_scheme=scheme)
                pg = c.new_page()
                pg.goto(BASE + path)
                pg.wait_for_timeout(300)
                tag = f'm1-{name}-{w}-{scheme}-x{z}'
                problems = pg.evaluate(CHECK)
                pg.screenshot(path=os.path.join(OUT, tag + '.png'), full_page=True)
                if problems:
                    report.append({'state': tag, 'problems': problems})
                c.close()
        # The whole way without scripts, and what was chosen stays when something is refused.
        c = b.new_context(java_script_enabled=False)
        pg = c.new_page()
        pg.goto(f'{BASE}/en/support')
        pg.get_by_label('Which service?').select_option('account')
        pg.get_by_role('button', name='Next').click()
        pg.get_by_label('What about it?').select_option('code')
        pg.get_by_label('What happened?').fill('refuse')
        pg.get_by_role('button', name='Send').press('Enter')
        # Without scripts, Send loads the page again: its answer is waited for, not looked for at once (WebKit on CI, 2026-12-25).
        try:
            pg.get_by_text('Check the email address.').first.wait_for(timeout=15000)
        except Exception:
            pass
        if pg.get_by_label('What about it?').input_value() != 'code' or not pg.get_by_text('Check the email address.').count():
            report.append({'state': 'refused', 'problems': ['the choice or the reason is gone']})
        pg.get_by_label('What happened?').fill('No code comes')
        pg.get_by_role('button', name='Send').press('Enter')
        try:
            pg.wait_for_url('**/support/case**', timeout=15000)
        except Exception:
            pass
        said = [x for x in sent if x.get('words') == 'No code comes']
        if not said or (said[0].get('service'), said[0].get('area')) != ('account', 'code') or '/support/case' not in pg.url:
            report.append({'state': 'sent', 'problems': [f'{pg.url} {said}']})
        b.close()
finally:
    site.terminate()
print(json.dumps(report, indent=1))
if report:
    sys.exit(1)
