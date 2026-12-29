#!/usr/bin/env python3
"""
YuhShi's own files on the device (src/kept-parts.ts, public/alerts.js; Master Blueprint P-F, storage register yuh_app_cache),
in a real browser with its real worker:
  1. the first download stays under the limit (Lite web app: under 1 MB, owner 2026-11-27);
  2. after one visit YuhShi opens with the internet off, and a part opened before opens again;
  3. a part that isn't here says so, and comes by itself when the internet is back;
  4. Storage shows the parts by name; Remove takes one off, and it comes back when opened;
  5. nothing of a person's is ever kept: only YuhShi's own files are in the cache.

  cd apps/app && EXPO_PUBLIC_PREVIEW=1 npx expo export --platform web --output-dir dist --clear && python3 checks/kept.py [OUT]
"""
import functools, gzip, http.server, os, re, sys, threading
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', 'dist')
OUT = sys.argv[1] if len(sys.argv) > 1 else None
os.chdir(HERE)
sys.path.insert(0, HERE)
src = open(os.path.join(HERE, 'l20.py')).read()
L20 = {'__name__': 'l20', '__file__': os.path.join(HERE, 'l20.py')}
exec(compile(src[:src.index('\nrun()\n')], 'l20.py', 'exec'), L20)
FakeApi = L20['FakeApi']
LIMIT = 1_000_000
faults = []


class Handler(http.server.SimpleHTTPRequestHandler):
    sent = 0

    def log_message(self, *a):
        pass

    def do_GET(self):
        path = self.path.split('?')[0]
        f = self.translate_path(path)
        if not os.path.isfile(f):
            if re.search(r'\.\w+$', path):
                return self.send_error(404)
            f = os.path.join(DIST, 'index.html')
        body = open(f, 'rb').read()
        small = gzip.compress(body, 9) if re.search(r'\.(js|html|ttf|json|css)$', f) else body
        Handler.sent += len(small)
        if os.environ.get('KEPT_LIST'):
            print(len(small), path)
        self.send_response(200)
        self.send_header('content-type', self.guess_type(f))
        if small is not body:
            self.send_header('content-encoding', 'gzip')
        self.send_header('content-length', str(len(small)))
        self.end_headers()
        self.wfile.write(small)


def ok(name, good, more=''):
    print(('ok   ' if good else 'FAULT'), name, more)
    if not good:
        faults.append(name)


with sync_playwright() as p:
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=DIST))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{srv.server_port}'
    browser = p.chromium.launch()

    # 1. What a new person downloads before the sign-in screen stands.
    ctx = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='block')
    page = ctx.new_page()
    # As YuhShi Lite, which the limit is for; elsewhere the flags follow quietly after the first screen.
    page.add_init_script("localStorage.setItem('yuh_prefs', JSON.stringify({ lite: 'on' }))")
    api = FakeApi(signed_in=False)
    api.setup = None
    page.route('**/v1/**', api.handle)
    page.goto(base, wait_until='networkidle')
    page.wait_for_selector('[data-testid^="signin"], [data-testid="screen-signin"], input', timeout=30000)
    ok('the first download', Handler.sent < LIMIT, f'{Handler.sent / 1000:.0f} KB with gzip, limit {LIMIT // 1000} KB')
    ctx.close()

    ctx = browser.new_context(viewport={'width': 390, 'height': 800}, reduced_motion='reduce', has_touch=True)
    page = ctx.new_page()
    api = FakeApi(signed_in=True)
    api.setup = None
    ctx.route('**/v1/**', api.handle)
    keep = lambda path: page.goto(base + path + '?keep=1')
    names = '() => caches.open("yuh_app_cache").then((c) => c.keys()).then((k) => k.map((r) => new URL(r.url).pathname))'
    keep('/')
    page.wait_for_selector('[data-testid="tab-bar"]', timeout=30000)
    page.wait_for_function('() => navigator.serviceWorker.controller', timeout=20000)
    page.wait_for_function('() => caches.open("yuh_app_cache").then((c) => c.match("/index.html")).then(Boolean)', timeout=20000)
    # The core comes by itself, one part after the other.
    page.wait_for_function('() => (JSON.parse(localStorage.getItem("yuh_parts") || "{}").parts || {})["Wallet.YuhWallet"]', timeout=60000)
    # A service opened by the person.
    keep('/market')
    page.wait_for_timeout(2500)
    page.evaluate('() => document.dispatchEvent(new Event("visibilitychange"))')
    ctx.set_offline(True)
    keep('/')
    page.wait_for_timeout(2500)
    ok('opens with the internet off', page.locator('[data-testid="tab-bar"]').count() > 0)
    keep('/market')
    page.wait_for_timeout(2500)
    ok('a part opened before opens again', page.locator('[data-testid="part-missing"]').count() == 0 and page.locator('[data-testid="tab-bar"]').count() > 0)
    keep('/settings/security')
    page.wait_for_timeout(2500)
    ok('a part that isn’t here says so', page.locator('[data-testid="part-missing"]').count() == 1)
    if OUT:
        os.makedirs(OUT, exist_ok=True)
        page.screenshot(path=os.path.join(OUT, 'kept-missing.png'))
    ctx.set_offline(False)
    page.evaluate('() => window.dispatchEvent(new Event("online"))')
    try:
        page.wait_for_selector('[data-testid="part-missing"]', state='detached', timeout=15000)
        ok('and comes when the internet is back', True)
    except Exception:
        ok('and comes when the internet is back', False)
    keep('/settings/storage')
    if os.environ.get('KEPT_LIST'):
        page.wait_for_timeout(6000)
        print(page.evaluate('() => localStorage.getItem("yuh_parts")'))
    page.wait_for_selector('[data-testid="part-core"]', timeout=20000)
    if OUT:
        page.locator('[data-testid="part-core"]').scroll_into_view_if_needed()
        page.screenshot(path=os.path.join(OUT, 'kept-storage.png'))
    gone = page.locator('[data-testid="part-remove-yuhmarket"]')
    ok('Storage names the part', gone.count() == 1)
    before = len(page.evaluate(names))
    if gone.count():
        gone.click()
        page.wait_for_selector('[data-testid="parts-said"]', timeout=10000)
        # The list is read again after the words are said.
        page.wait_for_selector('[data-testid="part-yuhmarket"]', state='detached', timeout=10000)
    ok('Remove takes it off', len(page.evaluate(names)) < before and page.locator('[data-testid="part-yuhmarket"]').count() == 0)
    keep('/market')
    page.wait_for_timeout(2000)
    ok('and it comes back when opened', page.locator('[data-testid="part-missing"]').count() == 0)
    odd = [n for n in page.evaluate(names) if not re.match(r'^/(index\.html|start\.js|(_expo/static|assets)/.*[.-][0-9a-f]{16,}\.\w+)$', n)]
    ok('only YuhShi’s own files are kept', not odd, str(odd[:3]) if odd else '')
    browser.close()

print(f'{len(faults)} faults')
sys.exit(1 if faults else 0)
