"""
Screen checks for YuhLearn's public pages (build session M4), with lessons and courses to show: a small stand-in for
YuhShi's server answers what the real one does (apps/api/src/modules/learn-public.ts). Same sizes and checks as l20.py.

    pnpm --filter @yuhshi/site build
    python3 checks/m4.py [out-dir]          (in apps/site; it starts the site itself on 3241)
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
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-site-m4'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0].replace('#root *', 'body *')
STILL = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'fixtures', 'still.jpg'), 'rb').read()
AMA = {'username': 'ama.mensah', 'displayName': 'Ama Mensah', 'country': 'GH'}


def lesson(code, title, seconds, steps, subject='languages', rating=None):
    slug = re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')
    return {'code': code, 'title': title, 'language': 'en', 'seconds': seconds, 'steps': steps, 'subject': subject, 'level': 'beginner', 'still': True, 'teacher': AMA, 'rating': rating, 'path': f'/lessons/{slug}-{code}'}


ONE = lesson('k7fq2m9x', 'Greetings in Twi: morning, evening and meeting an elder', 740, 2, rating=4.8)
TWO = lesson('r4tw8hzn', 'Jollof rice from my kitchen, step by step', 540, 1, 'cooking')
COURSE = {'code': 'w5nk9tdq', 'title': 'Everyday Twi for visitors', 'language': 'en', 'subject': 'languages', 'level': 'beginner', 'lessonCount': 4, 'seconds': 2860, 'paid': False, 'teacher': AMA, 'rating': 4.7, 'path': '/courses/everyday-twi-for-visitors-w5nk9tdq', 'still': 'k7fq2m9x'}
PAID = {**COURSE, 'code': 'h3ry7cpa', 'title': 'Kente weaving, from the first thread to a finished cloth', 'subject': 'crafts', 'paid': True, 'path': '/courses/kente-weaving-h3ry7cpa'}
ABOUT = 'How people in Ghana greet each other through the day, and what to say when you meet someone older.\n\nBring a friend and practise together.'
OUTCOMES = ['Say good morning and good evening', 'Greet an elder with respect']
ITEMS = {
    'lesson/k7fq2m9x': {'title': ONE['title'], 'index': True, 'canonical': ONE['path'], 'lesson': {**ONE, 'id': 'vid_1', 'about': ABOUT, 'outcomes': OUTCOMES, 'chapters': [{'title': 'Good morning', 'at': 20}, {'title': 'Meeting an elder', 'at': 372}], 'stepList': [{'title': 'Morning and evening', 'seconds': 360}, {'title': None, 'seconds': 380}], 'postedAt': '2026-12-01T10:00:00.000Z', 'courses': [{'title': COURSE['title'], 'path': COURSE['path']}]}},
    'course/w5nk9tdq': {'title': COURSE['title'], 'index': True, 'canonical': COURSE['path'], 'course': {**COURSE, 'id': 'crs_1', 'about': ABOUT, 'outcomes': OUTCOMES, 'lessons': [{**ONE, 'preview': False}, {**TWO, 'preview': False}]}},
    'course/h3ry7cpa': {'title': PAID['title'], 'index': False, 'canonical': PAID['path'], 'course': {**PAID, 'id': 'crs_2', 'about': ABOUT, 'outcomes': OUTCOMES, 'lessons': [{**ONE, 'preview': True}]}},
    'lesson/x3ad6pqe': {'private': True, 'canonical': '/lessons/x3ad6pqe'},
    'lesson/q8vh3kre': {'private': True, 'canonical': PAID['path']},
}


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        path = self.path.split('?')[0].replace('/v1/public/', '')
        if path.startswith('learn/stills/'):
            return self.say(200, STILL, 'image/jpeg')
        if path == 'learn/lessons':
            return self.say(200, {'ok': True, 'lessons': [] if 'subject=music' in self.path else [ONE, TWO]})
        if path == 'learn/courses':
            return self.say(200, {'ok': True, 'courses': [COURSE, PAID]})
        if path == 'items/lesson/b8nq4tyw':
            return self.say(410, {'ok': False, 'code': 'gone'})
        if path == 'invites/k7m2p9qa':
            return self.say(200, {'ok': True, 'invite': {'name': 'Fatoumata Diallo-Christensen', 'country': 'SN', 'note': 'Come and meet the world with me. The first person I met taught me to say good morning in Portuguese.', 'cover': 'weave'}})
        if path == 'day':
            return self.say(200, {'ok': True, 'recap': {'year': 2027, 'countries': ['BR', 'GH', 'JP', 'KE', 'VC']}})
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


PAGES = {'invite': '/en/invite/k7m2p9qa', 'invite-closed': '/en/invite/k7m2p9qb', 'day': '/en/yuhshi-day', 'lessons': '/en/lessons', 'lessons-none': '/en/lessons?subject=music', 'courses': '/en/courses', 'lesson': f"/en{ONE['path']}", 'course': f"/en{COURSE['path']}", 'course-paid': f"/en{PAID['path']}", 'private': '/en/lessons/x3ad6pqe'}
SIZES = [(360, 'light', 1), (360, 'dark', 1), (390, 'light', 1), (390, 'dark', 1), (768, 'light', 1), (768, 'dark', 1), (1280, 'light', 1), (1280, 'dark', 1), (360, 'light', 2), (390, 'dark', 2), (768, 'light', 2)]
if os.environ.get('L20_CI'):
    SIZES = [(360, 'light', 1), (360, 'light', 2), (390, 'dark', 1), (1280, 'dark', 1)]

api = ThreadingHTTPServer(('127.0.0.1', 3242), Api)
threading.Thread(target=api.serve_forever, daemon=True).start()
site = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3241'], cwd=os.path.join(HERE, '..'), env={**os.environ, 'YUHSHI_API_ORIGIN': 'http://127.0.0.1:3242'}, stdout=subprocess.DEVNULL)
BASE = 'http://127.0.0.1:3241'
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

    # Old names go on for good, a paid course's lesson leads to its course, a removed one says it is gone.
    for path, want in {'/en/lessons/old-name-k7fq2m9x': (301, f"/en{ONE['path']}"), '/en/lessons/anything-q8vh3kre': (301, f"/en{PAID['path']}"), '/en/lessons/b8nq4tyw': (410, ''), '/invite/k7m2p9qa': (302, '/en/invite/k7m2p9qa'), '/yuhshi-day': (302, '/en/yuhshi-day'), '/yuhshi-day.ics': (200, ''), '/lessons': (302, '/en/lessons'), '/en/lessons/zzzz2222': (404, '')}.items():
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
                tag = f'm4-{name}-{w}-{scheme}-x{z}'
                problems = pg.evaluate(CHECK)
                robots = pg.evaluate("() => document.querySelector('meta[name=robots]')?.content ?? ''")
                if ('noindex' in robots) != (name in ('course-paid', 'private', 'invite', 'invite-closed')):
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
