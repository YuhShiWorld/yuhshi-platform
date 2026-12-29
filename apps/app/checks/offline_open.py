"""Does YuhShi open cold without internet (registers/notice.v1.json install.offline)? A real build, behind the real page
server and its real worker, in Chromium: python3 checks/offline_open.py <build folder>. The build is one without the
preview (npx expo export --platform web --output-dir <folder> --clear), then `node --import tsx src/squeeze.ts <folder>`
in apps/edge. Prints what went wrong and ends with 1, or says that all is well."""
import os
import subprocess
import sys
import types

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
EDGE = os.path.join(HERE, '..', '..', 'edge')
FILES = os.path.abspath(sys.argv[1])
PORT = 4800
sys.argv = ['l20', '/tmp/offline-open']
sys.path.insert(0, HERE)
l20 = types.ModuleType('l20')
l20.__file__ = os.path.join(HERE, 'l20.py')
exec(compile(open(l20.__file__).read().rsplit('\nrun()\n', 1)[0], l20.__file__, 'exec'), l20.__dict__)

SERVER = f"""import {{ edge }} from './src/server.ts'; import {{ createServer }} from 'node:http';
createServer((_q, r) => {{ r.writeHead(200, {{ 'content-type': 'application/json' }}); r.end('{{"ok":true,"closed":false}}'); }}).listen({PORT + 1});
edge({{ serve: 'app', api: 'http://127.0.0.1:{PORT + 1}', files: {FILES!r}, password: null }}).listen({PORT}, () => console.log('up'));"""
KEPT = "async () => { for (const n of await caches.keys()) if (await (await caches.open(n)).match('/index.html')) return (await (await caches.open(n)).keys()).length; return 0; }"
wrong = []


def go(p, how, prefs, opens):
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 800})
    api = l20.FakeApi(signed_in=True, age='done')
    api.setup = None
    ctx.route('**/v1/**', lambda r: api.handle(r))
    page = ctx.new_page()
    page.add_init_script(f"localStorage.setItem('yuh_prefs', JSON.stringify({prefs})); {'' if how == 'browser' else 'window.__yuhInstall = ' + chr(39) + 'here' + chr(39) + ';'}")
    page.goto(f'http://127.0.0.1:{PORT}/settings')
    page.get_by_test_id('settings').wait_for()
    for _ in range(80):
        if page.evaluate(KEPT):
            break
        page.wait_for_timeout(500)
    page.wait_for_timeout(4000)
    n = page.evaluate(KEPT)
    print(how, n, 'files kept')
    if not n:
        wrong.append(f'{how}: nothing was kept')
    ctx.set_offline(True)
    ctx.unroute('**/v1/**')
    page.goto(f'http://127.0.0.1:{PORT}/settings')
    if not page.get_by_test_id('settings').count():
        page.wait_for_timeout(4000)
    if not page.get_by_test_id('settings').count():
        wrong.append(f'{how}: a screen opened before does not open without internet')
    page.goto(f'http://127.0.0.1:{PORT}/settings/this-device')
    page.wait_for_timeout(5000)
    if not page.get_by_test_id('this-device' if opens else 'part-missing').count():
        wrong.append(f"{how}: a screen never opened {'does not open' if opens else 'does not say so'}")
    b.close()


server = subprocess.Popen(['node', '--import', 'tsx', '--input-type=module', '-e', SERVER], cwd=EDGE, stdout=subprocess.PIPE, text=True)
try:
    assert server.stdout.readline().strip() == 'up'
    with sync_playwright() as pw:
        go(pw, 'browser', '{ gestureGuideSeen: true }', False)
        go(pw, 'installed', '{ gestureGuideSeen: true }', True)
        go(pw, 'installed Lite', "{ gestureGuideSeen: true, lite: 'on' }", False)
finally:
    server.terminate()
print('\n'.join(wrong) or 'YuhShi opens without internet')
sys.exit(1 if wrong else 0)
