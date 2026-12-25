"""
Every tab of the staff Console, with YuhShi's server working and failing (build session M4). Runs against `next start` and
answers from the pretend servers of the other checks here.

- Working: every tab opens without breaking.
- Failing: every tab says that it couldn't be read, with a way to ask again; it never says that there is nothing to do.
- A refresh, and Back, stay on the tab that was open.

    pnpm --filter @yuhshi/console build && npx next start -p 3199   (in apps/console)
    python3 checks/doors.py
"""
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = os.environ.get('DOORS_OUT')
ROLES = ['safety', 'connections', 'legal', 'content', 'blog', 'feedback', 'support', 'translation', 'culture']
NOTHING = re.compile(r'\b(nothing [a-z ]{0,30}(waiting|here|to do|yet|now|open)|no [a-z ]{0,40}(waiting|yet|right now|open|here)|none [a-z ]{0,20}(yet|waiting)|all done|everything is (checked|done|answered)|is empty)\b', re.I)
SAYS = re.compile(r'could not be reached|couldn’t (be|load)|can’t be|Can’t reach|went wrong|try again', re.I)


def answer(route, fails):
    url = route.request.url
    say = lambda status, body: route.fulfill(status=status, content_type='application/json', body=json.dumps(body))
    if '/internal/v1/whoami' in url:
        return say(200, {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ROLES})
    if '/internal/v1/connections' in url and url.endswith('/connections'):
        return say(503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi could not be reached. Nothing was changed; try again in a moment.'}) if fails else HANDLE(route)
    if fails:
        return say(503, {'ok': False, 'code': 'unavailable', 'message': 'YuhShi could not be reached. Nothing was changed; try again in a moment.'})
    return HANDLE(route)


def handler():
    with open(os.path.join(HERE, 'l20.py'), encoding='utf-8') as f:
        src = f.read()
    there = {'__name__': 'l20', '__file__': os.path.join(HERE, 'l20.py')}
    argv, sys.argv = sys.argv, ['x', '/tmp/doors-console']
    exec(compile(src[:src.index('\nreport = [')], 'l20.py', 'exec'), there)
    sys.argv = argv
    return there['handler'](None)


HANDLE = handler()
faults = []
with sync_playwright() as p:
    b = getattr(p, os.environ.get('DOORS_ENGINE', 'chromium')).launch()
    for fails in (False, True):
        c = b.new_context(viewport={'width': 1280, 'height': 900})
        page = c.new_page()
        page.route(re.compile(r'/(internal/)?v1/'), lambda r, _q, f=fails: answer(r, f))
        page.goto(BASE)
        page.get_by_role('tab').first.wait_for()
        names = [t.inner_text() for t in page.locator('nav.tabs [role=tab]').all()]
        if not fails and len(names) > 2:
            # The browser's Back goes to the tab before.
            for name in names[:2]:
                page.locator('nav.tabs').get_by_role('tab', name=name, exact=True).click()
            page.go_back()
            page.wait_for_timeout(200)
            if page.locator('nav.tabs [aria-selected=true]').inner_text() != names[0]:
                faults.append('Back doesn’t go to the tab before')
        for name in names:
            errors = []
            hear = lambda e, l=errors: l.append(str(e)[:160])
            page.on('pageerror', hear)
            tag = f"{name}{' (server fails)' if fails else ''}"
            page.goto('about:blank')
            page.goto(BASE)
            page.locator('nav.tabs').get_by_role('tab', name=name, exact=True).click()
            page.wait_for_timeout(1200)
            words = re.sub(r'\s+', ' ', page.locator('main').inner_text()) if page.locator('main').count() else ''
            page.remove_listener('pageerror', hear)
            wrong = [f'broke: {e}' for e in errors[:1]]
            if len(words) < 3:
                wrong.append('blank')
            if page.locator('main [aria-busy=true]').count() or re.search(r'^Loading\b', words):
                wrong.append('still waiting')
            if fails:
                claim = NOTHING.search(words)
                if claim:
                    wrong.append(f'says “{claim.group(0)}”')
                if not SAYS.search(words):
                    wrong.append('doesn’t say that it couldn’t be read')
                elif not page.locator('main').get_by_role('button', name=re.compile('again', re.I)).count():
                    wrong.append('has no Try again')
            elif not errors:
                page.reload()
                page.get_by_role('tab').first.wait_for()
                page.wait_for_timeout(700)
                at = page.locator('nav.tabs [aria-selected=true]')
                if not at.count() or at.inner_text() != name:
                    wrong.append(f"a refresh leaves it for {at.inner_text() if at.count() else 'nothing'}")
            if OUT:
                os.makedirs(OUT, exist_ok=True)
                page.screenshot(path=os.path.join(OUT, re.sub(r'\W+', '-', tag) + '.png'))
            print(('FOUND ' if wrong else 'ok    ') + tag, '; '.join(wrong), f'| {words[:170]}' if wrong else '', flush=True)
            faults += [f'{tag}: {w}' for w in wrong]
        c.close()
    b.close()
print(f'{len(names)} tabs, {len(faults)} faults')
sys.exit(1 if faults else 0)
