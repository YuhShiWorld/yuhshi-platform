"""
Every page of yuhshi.com from every link (build session M4): starts at each live address in registers/addresses.v1.json
and follows every link, with YuhShi's server working and with it failing.

- Working: no link leads to a missing page, to a place on a page that isn't there, or to an address the app doesn't have.
- Failing (it answers with an error) and silent (it never answers): every page still opens within 15 seconds, never says
  "not found" or "there is nothing" about something that only couldn't be read, and never tells search engines to forget it.

The answers are the pretend servers of the other checks here, asked one after another.

    pnpm --filter @yuhshi/site build
    python3 checks/doors.py          (in apps/site; it starts the site itself on 3260)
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
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urljoin, urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
REGISTERS = os.path.join(HERE, '..', '..', '..', 'registers')
read = lambda name: json.load(open(os.path.join(REGISTERS, name), encoding='utf-8'))
ADDRESSES = read('addresses.v1.json')
SCREENS = {s['path'] for s in read('navigation.v1.json')['screens'] if s.get('path')}
SHARED = ADDRESSES['items']['appLinks']['shared']
BASE = 'http://127.0.0.1:3260'
MODE = {'is': 'working'}

EVENT = {'id': 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2', 'title': 'Language café', 'about': 'Practise with people from other countries.', 'topic': 'language', 'startsAt': '2027-01-09T18:00:00.000Z', 'minutes': 60, 'place': 'GH', 'language': 'en', 'live': False, 'ended': False, 'priceCents': None, 'host': {'displayName': 'Kofi Boateng', 'username': 'kofi.boateng', 'country': 'GH'}}
TOPICS = [{'id': t, 'name': t.replace('-', ' ').capitalize(), 'about': f'Posts about {t.replace("-", " ")}.'} for t in read('blog.v1.json')['topics']['starter']]
BRIEF = {'slug': 'videos-now-fill-the-whole-screen', 'title': 'Videos now fill the whole screen', 'summary': 'Edge to edge on every phone.', 'cover': None, 'topics': [TOPICS[0]['id']], 'author': 'Ama from YuhShi', 'publishedAt': '2026-12-17T08:00:00.000Z', 'updatedAt': None, 'minutes': 2}
MINE = {
    'events': {'events': [EVENT]}, f"events/{EVENT['id']}": {'event': EVENT},
    'people/ama.mensah': {'displayName': 'Ama Mensah', 'username': 'ama.mensah', 'index': False},
    'people/ama.mensah/lists/k7m2p9qa': {'list': {'name': 'Sunday cooking', 'kind': 'own', 'owner': {'displayName': 'Ama Mensah', 'username': 'ama.mensah'}, 'canonical': 'https://yuhshi.com/@ama.mensah/lists/k7m2p9qa'}, 'items': [{'title': 'Jollof at home', 'format': 'glints', 'seconds': 41, 'link': 'https://yuhshi.com/glint/m4x8wdzk', 'creator': 'Ama Mensah'}], 'index': False},
    'blog': {'page': 1, 'pages': 1, 'total': 1, 'posts': [BRIEF], 'topics': TOPICS}, 'blog/corrections': {'corrections': [{'slug': BRIEF['slug'], 'title': BRIEF['title'], 'at': '2026-12-18T08:00:00.000Z', 'note': 'The number of phones was wrong.'}]},
    f"blog/posts/{BRIEF['slug']}": {'post': {**BRIEF, 'words': '## What changed\n\nEvery video is shown whole.', 'inShort': ['Videos fill the screen.'], 'correction': None, 'discussion': None, 'series': None, 'binding': False}, 'related': [], 'series': None, 'topics': TOPICS},
    'letter': {'topics': TOPICS[:3], 'days': ['monday', 'saturday'], 'hours': [7, 18]},
    'items/live/p7rq2m9x': {'kind': 'live', 'code': 'p7rq2m9x', 'private': False, 'ended': False, 'title': 'Kente weaving live', 'creator': {'displayName': 'Kofi Boateng', 'username': 'kofi.boateng'}, 'index': False, 'canonical': '/live/p7rq2m9x'},
    'items/set/h4tw8n2k': {'kind': 'set', 'code': 'h4tw8n2k', 'private': False, 'from': 'g-yuhgo', 'title': 'Four kitchens, one Sunday lunch', 'creator': {'displayName': 'Kofi Boateng', 'username': 'kofi.boateng'}, 'index': False, 'canonical': '/set/h4tw8n2k'},
    'items/live/w5nk9tdq': {'kind': 'live', 'code': 'w5nk9tdq', 'private': False, 'ended': True, 'title': None, 'creator': {'displayName': 'Kofi Boateng', 'username': 'kofi.boateng'}, 'index': False, 'canonical': '/live/w5nk9tdq'},
    'items/glint/m4x8wdzk': {'kind': 'glint', 'code': 'm4x8wdzk', 'private': False, 'title': 'Jollof at home', 'creator': {'displayName': 'Ama Mensah', 'username': 'ama.mensah'}, 'index': False, 'canonical': '/glint/m4x8wdzk'},
}
# Things the site shows from the server, beside the pages of the register.
THINGS = ['/@ama.mensah', '/@ama.mensah/lists/k7m2p9qa', '/glint/m4x8wdzk', '/live/p7rq2m9x', '/live/w5nk9tdq', '/set/h4tw8n2k', '/events/language-cafe-01jdx4q2m8n5p6r7s8t9v0w1y2', '/invite/k7m2p9qa', '/partner/k7fq2m9x', '/countries/nigeria']


def others():
    """The other checks' own pretend servers, each on a port of its own."""
    ports = []
    # What each of them really knows; some say an empty yes to everything else.
    for name, knows in (('m1', 'help'), ('m3', 'basic-phones|items/(market|app|work)/|shop/'), ('m4', 'learn/|items/(lesson|course)|invites/|day$'), ('m5', 'ads|money/'), ('m', 'status$|transparency|exhibitions'), ('company', 'careers|newsroom'), ('partners', 'partners/'), ('shops', 'shops|items/shop/')):
        with open(os.path.join(HERE, f'{name}.py'), encoding='utf-8') as f:
            src = f.read()
        there = {'__name__': name, '__file__': os.path.join(HERE, f'{name}.py')}
        argv, sys.argv = sys.argv, ['x', f'/tmp/doors-{name}']
        exec(compile(src[:src.index('\napi = Threading')], f'{name}.py', 'exec'), there)
        sys.argv = argv
        one = ThreadingHTTPServer(('127.0.0.1', 0), there['Api'])
        threading.Thread(target=one.serve_forever, daemon=True).start()
        ports.append((re.compile(knows), one.server_address[1]))
    return ports


UNKNOWN = set()


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if MODE['is'] == 'silent':
            time.sleep(60)
            return None
        if MODE['is'] == 'failing':
            return self.say(503, json.dumps({'ok': False, 'code': 'unavailable'}).encode())
        path = unquote(self.path.split('?')[0]).replace('/v1/public/', '')
        if re.fullmatch(r'people/[a-z0-9._]+', path) and path not in MINE:
            return self.say(200, json.dumps({'ok': True, 'displayName': None, 'username': path[7:], 'index': False}).encode())
        if path in MINE:
            return self.say(200, json.dumps({'ok': True, **MINE[path]}).encode())
        for knows, port in PORTS:
            if not knows.match(path):
                continue
            try:
                r = urllib.request.urlopen(f'http://127.0.0.1:{port}{self.path}', timeout=5)
            except urllib.error.HTTPError as e:
                r = e
            except Exception:
                continue
            if r.status != 404:
                body = r.read()
                return self.say(r.status, body, r.headers.get('content-type'))
        UNKNOWN.add(path)
        return self.say(404, json.dumps({'ok': False, 'code': 'notFound'}).encode())

    def say(self, status, body, kind='application/json'):
        self.send_response(status)
        self.send_header('content-type', kind)
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Page(HTMLParser):
    def __init__(self, words):
        super().__init__()
        self.links, self.ids, self.robots, self.text, self.skip = [], set(), '', [], 0
        self.feed(words)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ('script', 'style'):
            self.skip += 1
        if a.get('id'):
            self.ids.add(a['id'])
        if tag == 'a' and a.get('href') is not None:
            self.links.append(a['href'])
        if tag == 'meta' and a.get('name') == 'robots':
            self.robots = a.get('content', '')

    def handle_endtag(self, tag):
        if tag in ('script', 'style'):
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip:
            self.text.append(data)


def get(path):
    start = time.time()
    try:
        r = urllib.request.urlopen(urllib.request.Request(BASE + path, headers={'accept-language': 'en'}), timeout=30)
    except urllib.error.HTTPError as e:
        r = e
    except Exception as e:
        return {'status': 0, 'why': str(e), 'took': time.time() - start}
    body = r.read()
    html = 'text/html' in (r.headers.get('content-type') or '')
    return {'status': r.status, 'took': time.time() - start, 'at': urlsplit(r.url).path, 'retry': r.headers.get('retry-after'), 'page': Page(body.decode('utf-8', 'replace')) if html else None}


def app_opens(url):
    path = re.sub(r'(.)/$', r'\1', urlsplit(url).path) or '/'
    first = path.split('/')[1]
    return path == '/' or path in SCREENS or any(first.startswith('@') if s == '@' else first == s for s in SHARED)


def crawl():
    faults, seen, todo, outside = [], {}, [], set()
    start = [p['path'] for p in ADDRESSES['pages'] if p['status'] == 'live'] + THINGS
    todo = [(p, 'the register') for p in start]
    while todo:
        path, came = todo.pop(0)
        bare = path.split('#')[0] or '/'
        if bare not in seen:
            seen[bare] = got = get(bare)
            unknown = {x.rsplit('/', 1)[-1] for x in UNKNOWN}
            if got['status'] == 404 and any(bare.endswith(x) for x in unknown):
                pass  # Only the pretend server doesn't know this one.
            elif got['status'] != 200:
                faults.append(f"{bare} answers {got['status']} (from {came})")
            elif got['page']:
                for href in got['page'].links:
                    url = urljoin(f'{BASE}{bare}', href)
                    u = urlsplit(url)
                    if u.scheme not in ('http', 'https'):
                        continue
                    if u.netloc.startswith('app.'):
                        if not app_opens(url):
                            faults.append(f'{bare} sends people to {href}, which the app doesn’t have')
                    elif u.netloc in ('yuhshi.com', '127.0.0.1:3260'):
                        todo.append((u.path + (f'?{u.query}' if u.query else '') + (f'#{u.fragment}' if u.fragment else ''), bare))
                    else:
                        outside.add(url)
        got = seen[bare]
        if '#' in path and got.get('page'):
            at = unquote(path.split('#')[1])
            if at and at not in got['page'].ids:
                faults.append(f'{came} points at #{at} on {bare}, which isn’t there')
    return seen, sorted(set(faults)), outside


NOTHING = re.compile(r'\b(no [a-z ]{0,30}(yet|right now|here)|nothing (here|matches|yet)|page not found|doesn’t exist|isn’t open to everyone|people allowed to see it|has ended|was removed|no longer)\b', re.I)
# A page with a clock on it moves on by itself.
CLOCK = {'AM', 'PM', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'}
SAYS = re.compile(r'can’t (be|reach|be shown)[^.]*right now|isn’t answering|in US dollars for now|couldn’t load', re.I)


def look(mode, well):
    MODE['is'] = mode
    faults = []
    paths = [p for p, x in well.items() if x['status'] == 200 and x.get('page')]
    if mode == 'silent':
        paths = [p for p in paths if p in CORE]
    for path in paths:
        was, got = well[path]['page'], get(path)
        if got['took'] > 15:
            faults.append(f"{path}: {got['took']:.0f} seconds until it opened")
        if got['status'] not in (200, 503) or not got.get('page'):
            faults.append(f"{path}: answers {got['status']} {got.get('why', '')}")
            continue
        words, before = (re.sub(r'\s+', ' ', ' '.join(p.text)) for p in (got['page'], was))
        claims = [m.group(0) for m in NOTHING.finditer(words) if m.group(0) not in before]
        if claims:
            faults.append(f'{path}: says “{claims[0]}”')
        # Something extra that is simply left out (a country's newest lessons) needs no words; something new on the page does.
        left_out = set(re.findall(r'[^\W\d]+', words)) <= set(re.findall(r'[^\W\d]+', before)) | CLOCK
        if not left_out and not SAYS.search(words):
            faults.append(f'{path}: shows something else and doesn’t say why')
        if got['status'] == 200 and 'noindex' in got['page'].robots and 'noindex' not in was.robots:
            faults.append(f'{path}: tells search engines to forget it')
    # Half a sitemap would tell search engines that the rest is gone (apps/api/src/search-news.ts).
    if get('/sitemap.xml')['status'] == 200:
        faults.append('/sitemap.xml: answers although its lists couldn’t be read')
    return faults


PORTS = others()
api = ThreadingHTTPServer(('127.0.0.1', 0), Api)
threading.Thread(target=api.serve_forever, daemon=True).start()
site = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3260'], cwd=os.path.join(HERE, '..'), env={**os.environ, 'YUHSHI_API_ORIGIN': f'http://127.0.0.1:{api.server_address[1]}'}, stdout=subprocess.DEVNULL)
CORE = {p['path'] for p in ADDRESSES['pages'] if p['status'] == 'live'} | set(THINGS)
try:
    for _ in range(80):
        try:
            urllib.request.urlopen(f'{BASE}/robots.txt', timeout=2)
            break
        except Exception:
            time.sleep(0.5)
    seen, bad, outside = crawl()
    print(f'{len(seen)} addresses, {len(outside)} links to other sites')
    taken = get('/market/b8nq4tyw')
    if taken['status'] != 410 or not any('/' == urlsplit(h).path for h in taken['page'].links):
        bad.append(f"/market/b8nq4tyw: something removed answers {taken['status']}, or has no way home")
    if os.environ.get('DOORS_WORDS'):
        print('The pretend server didn’t know:', *sorted(UNKNOWN), sep='\n  ')
    bad = [f'working: {x}' for x in bad]
    for mode in ('failing', 'silent'):
        bad += [f'{mode}: {x}' for x in look(mode, seen)]
finally:
    site.terminate()
print(*bad, sep='\n')
print(f'{len(bad)} faults')
sys.exit(1 if bad else 0)
