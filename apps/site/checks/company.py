"""
Screen checks for about, careers, the newsroom and the safety centre on yuhshi.com (registers/company-pages.v1.json;
build session M5): with roles and news, with none, and when the server can't be reached, with a small stand-in for YuhShi's server. Same sizes and checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/company.py [out-dir]          (in apps/site; it starts the site itself on 3257)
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
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-company'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')


WORDS = "## What you do\n\nYou read what people report, decide what happens next, and explain it in plain words.\n\n- Look at urgent reports first\n- Write to people kindly, whatever you decide\n- Ask a colleague when you aren't sure\n\n> Fair is more important than fast.\n\n## What helps\n\nYou know [how YuhSafe works](/safety) and you speak at least two languages."
ROLES = [
    {'slug': 'safety-reviewer', 'title': 'Safety reviewer, Portuguese and Yoruba', 'summary': 'Read reports from people on YuhShi and decide, kindly and fairly, what happens next.', 'team': 'Safety', 'place': 'From home', 'remote': True, 'countries': ['NG', 'BR', 'PH'], 'hours': 'full', 'pay': 'US$1,800 to US$2,300 a month', 'closes': '2027-02-12', 'closed': False, 'shownAt': '2026-12-20T09:00:00.000Z', 'changedAt': None},
    {'slug': 'language-lead', 'title': 'Language lead, Arabic and French', 'summary': 'Look after how YuhShi reads in every language, together with the people who speak them.', 'team': 'Languages', 'place': 'From home, in any country', 'remote': True, 'countries': [], 'hours': 'contract', 'pay': 'US$45 an hour', 'closes': None, 'closed': False, 'shownAt': '2026-12-18T09:00:00.000Z', 'changedAt': None},
]
STORIES = [
    {'slug': 'yuhshi-opens-its-newsroom', 'title': 'YuhShi opens its newsroom', 'summary': 'News from YuhShi now has a place of its own, where every story is read by two people first.', 'post': 'our-newsroom', 'shownAt': '2026-12-20T09:00:00.000Z', 'changedAt': '2026-12-22T09:00:00.000Z'},
    {'slug': 'first-countries', 'title': 'The first countries to open, and how we chose them', 'summary': 'Six countries on five continents open together. Here is what has to be ready in each one before anyone meets.', 'post': None, 'shownAt': '2026-12-12T09:00:00.000Z', 'changedAt': None},
]
LISTS = {'careers': ROLES, 'newsroom': STORIES}
SAYS = {'mode': 'full'}


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        path, _, query = self.path.partition('?')
        path = path.replace('/v1/public/', '')
        word, _, slug = path.partition('/')
        if word not in LISTS or SAYS['mode'] == 'down':
            return self.say(503 if word in LISTS else 404, {'ok': False, 'code': 'notFound'})
        if not slug:
            return self.say(200, {'ok': True, 'items': LISTS[word] if SAYS['mode'] == 'full' else []})
        if slug == 'taken-down':
            return self.say(410, {'ok': False, 'code': 'gone'})
        closed = slug.startswith('closed-')
        found = next((x for x in LISTS[word] if x['slug'] == slug.removeprefix('closed-')), None)
        if not found:
            return self.say(404, {'ok': False, 'code': 'notFound'})
        self.say(200, {'ok': True, 'item': {**found, 'slug': slug, 'words': WORDS, **({'closed': True} if closed else {})}})

    def say(self, status, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header('content-type', kind)
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


# The address, what the server says, and what has to be on the page.
PAGES = {
    'about': ('/about', 'full', 'What we never do'), 'careers': ('/careers', 'full', 'US$45 an hour'), 'careers-none': ('/careers', 'none', 'No roles are open right now'), 'careers-down': ('/careers', 'down', 'can’t be shown right now'),
    'role': ('/careers/safety-reviewer', 'full', 'Apply by email'), 'role-closed': ('/careers/closed-safety-reviewer', 'full', 'This role is closed'),
    'newsroom': ('/newsroom', 'full', 'YuhShi opens its newsroom'), 'newsroom-none': ('/newsroom', 'none', 'No news yet'), 'story': ('/newsroom/yuhshi-opens-its-newsroom', 'full', 'Read more in YuhBlog'),
    'safety': ('/safety', 'full', 'Get help now'), 'safety-open': ('/safety', 'full', 'Tele MANAS'),
}
HIDDEN = {'role-closed'}
SIZES = [(360, 'light', 1), (360, 'dark', 1), (390, 'light', 1), (390, 'dark', 1), (768, 'light', 1), (768, 'dark', 1), (1280, 'light', 1), (1280, 'dark', 1), (360, 'light', 2), (390, 'dark', 2), (768, 'light', 2)]
if os.environ.get('L20_CI'):
    SIZES = [(360, 'light', 1), (360, 'light', 2), (390, 'dark', 1), (1280, 'dark', 1)]

api = ThreadingHTTPServer(('127.0.0.1', 3258), Api)
threading.Thread(target=api.serve_forever, daemon=True).start()
site = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3257'], cwd=os.path.join(HERE, '..'), env={**os.environ, 'YUHSHI_API_ORIGIN': 'http://127.0.0.1:3258'}, stdout=subprocess.DEVNULL)
BASE = 'http://127.0.0.1:3257'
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
                if name == 'safety-open':
                    pg.evaluate("() => document.querySelectorAll('details').forEach((d) => { d.open = true })")
                    pg.wait_for_timeout(150)
                tag = f'company-{name}-{w}-{scheme}-x{z}'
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
    # Taken down, moved and never there, each with its own answer.
    class Stay(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a):
            return None

    SAYS['mode'] = 'full'
    for path, want in {'/careers/taken-down': 410, '/newsroom/taken-down': 410, '/press': 301, '/trust': 301, '/careers/nothing-here': 404, '/brand/yuhshi-logo-light.png': 200}.items():
        try:
            got = urllib.request.build_opener(Stay).open(BASE + path, timeout=10).status
        except urllib.error.HTTPError as e:
            got = e.code
        if got != want:
            report.append({'state': path, 'problems': [f'answers {got}, not {want}']})
    sitemap = urllib.request.urlopen(f'{BASE}/sitemap.xml', timeout=20).read().decode()
    for path in ('/about', '/careers', '/newsroom', '/safety', '/careers/safety-reviewer', '/newsroom/first-countries'):
        if f'<loc>https://yuhshi.com{path}</loc>' not in sitemap:
            report.append({'state': 'sitemap', 'problems': [f'{path} is missing']})
finally:
    site.terminate()
print(json.dumps(report, indent=1))
if report:
    sys.exit(1)
