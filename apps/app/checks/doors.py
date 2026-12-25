#!/usr/bin/env python3
"""
Every page from its own door: each address in registers/navigation.v1.json is opened cold (a refresh, a saved link), with
nothing chosen before it, once with an answering server and once with one that fails. A page may show its things, the things
to choose from, or say what went wrong; it may never stay blank, wait for ever, break, or leave someone without a way back.

  cd apps/app && EXPO_PUBLIC_PREVIEW=1 npx expo export --platform web --output-dir dist && python3 checks/doors.py [part of a screen's name]

DOORS_ENGINE=chromium|webkit|firefox. DOORS_OUT=folder also keeps a picture of every page.
"""
import http.server, json, os, sys, threading, functools
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', 'dist')
os.chdir(HERE)
sys.path.insert(0, HERE)
# The sample server of the screen checks; that file runs them when it is loaded, so its last part is left out.
src = open(os.path.join(HERE, 'l20.py')).read()
L20 = {'__name__': 'l20', '__file__': os.path.join(HERE, 'l20.py')}
exec(compile(src[:src.index('\nrun()\n')], 'l20.py', 'exec'), L20)
FakeApi = L20['FakeApi']
SCREENS = [s for s in json.load(open(os.path.join(HERE, '..', '..', '..', 'registers', 'navigation.v1.json')))['screens'] if s.get('path') and s.get('status') == 'live']
# Signing in, who you are and what this place allows keep answering when "the server fails": the page itself is what is looked at.
KEEPS = ('/v1/auth/', '/v1/session', '/v1/sync', '/v1/switches', '/v1/config')
OUT = os.environ.get('DOORS_OUT')


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_head(self):
        if not os.path.exists(self.translate_path(self.path)):
            self.path = '/index.html'
        return super().send_head()


LOOK = """() => {
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const all = (q) => [...document.querySelectorAll(q)].filter(seen);
  const chrome = '[data-testid="tab-bar"], [data-testid="side-rail"], [data-part="top-bar"], header';
  const words = (() => { const c = document.body.cloneNode(true); c.querySelectorAll(chrome + ', noscript, script, style').forEach((x) => x.remove()); return (c.innerText || c.textContent || '').trim().replace(/\\s+/g, ' '); })();
  return { words, waiting: all('[data-testid^="skeleton-"], [role="progressbar"]:not([aria-valuenow])').map((e) => e.getAttribute('data-testid') || 'spinner'), controls: all('button, [role="button"], a, input, textarea, [role="link"]').length, at: location.pathname };
}"""


def look(p, wanted, fails):
    browser = getattr(p, os.environ.get('DOORS_ENGINE', 'chromium')).launch()
    found = []
    for i in range(0, len(wanted), 6):
        pages = []
        for s in wanted[i:i + 6]:
            ctx = browser.new_context(viewport={'width': 390, 'height': 800}, has_touch=True, reduced_motion='reduce')
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e, l=errors: l.append(str(e)[:200]))
            api = FakeApi(signed_in='guest' not in (s.get('needs') or []) and 'sign-in' in (s.get('needs') or ['sign-in']))
            api.setup = None

            def answer(route, _req, api=api):
                path = '/' + route.request.url.split('://', 1)[1].split('/', 1)[1].split('?')[0]
                if fails and path != '/v1/me' and not path.startswith(KEEPS):
                    return route.fulfill(status=503, content_type='application/json', body=json.dumps({'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now.'}))
                return api.handle(route)

            page.route('**/v1/**', answer)
            page.add_init_script("localStorage.setItem('yuh_lang', 'en'); localStorage.setItem('yuh_country', 'NG'); localStorage.setItem('yuh_prefs', JSON.stringify({ gestureGuideSeen: true, autoNext: false })); window.__yuhPermissions = { camera: 'granted', microphone: 'granted', keep: 'granted', said: 'yes' };")
            page.goto(BASE + s['path'])
            pages.append((s, ctx, page, errors))
        pages[-1][2].wait_for_timeout(7000)
        for s, ctx, page, errors in pages:
            x = page.evaluate(LOOK)
            wrong = [f'broke: {e}' for e in errors[:2]]
            if not x['controls'] or len(x['words']) < 3:
                wrong.append('blank')
            if x['waiting']:
                wrong.append(f"still waiting after 7 s ({', '.join(sorted(set(x['waiting'])))})")
            if OUT:
                os.makedirs(OUT, exist_ok=True)
                page.screenshot(path=os.path.join(OUT, f"{s['id']}{'-down' if fails else ''}.png"))
            if s.get('parent') and not s['id'].startswith('tab.'):
                back = page.get_by_role('button', name='Back', exact=False)
                if back.count():
                    try:
                        back.first.click(timeout=3000)
                        page.wait_for_timeout(500)
                        if page.evaluate('() => location.pathname') == s['path']:
                            wrong.append('Back does nothing')
                    except Exception:
                        wrong.append('Back can’t be tapped')
                elif x['at'] == s['path']:
                    wrong.append('no way back')
            print(('FOUND ' if wrong else 'ok    ') + s['id'] + (' (server fails)' if fails else ''), '; '.join(wrong), f"| {x['words'][:160]}" if wrong or os.environ.get('DOORS_WORDS') else '', flush=True)
            found += [(s['id'], w) for w in wrong]
            ctx.close()
    browser.close()
    return found


httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=DIST))
BASE = f'http://127.0.0.1:{httpd.server_address[1]}'
threading.Thread(target=httpd.serve_forever, daemon=True).start()
wanted = [s for s in SCREENS if len(sys.argv) < 2 or any(a in s['id'] for a in sys.argv[1].split(','))]
with sync_playwright() as p:
    bad = look(p, wanted, False) + look(p, wanted, True)
httpd.shutdown()
print(f'{len(wanted)} pages, {len(bad)} faults')
sys.exit(1 if bad else 0)
