"""Easier to read and use (Settings › Display): high contrast, more space in text, and simple mode. Used by m.py."""
import json

P = 'easier-'
AT = {'display': '/settings/display', 'contrast': '/home', 'contrast-safety': '/settings/safety', 'contrast-yuhshi': '/yuhshi', 'roomy': '/yuhshi', 'roomy-notifications': '/notifications', 'simple': '/home', 'simple-end': '/home', 'simple-world': '/world', 'simple-world-all': '/world'}
STATES = [(P + n, at, True, P + n) for n, at in AT.items()]


def answer(setup, method, path, req):
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    prefs = {'discoverSide': 'glints', 'gestureGuideSeen': True, 'autoNext': False}
    prefs.update({'contrast': 'on'} if n.startswith('contrast') else {'roomy': True} if n.startswith('roomy') else {'simple': True} if n.startswith('simple') else {'contrast': 'on', 'roomy': True, 'simple': True})
    page.add_init_script(f"localStorage.setItem('yuh_prefs', {json.dumps(json.dumps(prefs))});")
    page.reload()
    page.wait_for_timeout(900)
    if n == 'display':
        tid('simple').scroll_into_view_if_needed()
    if n == 'simple-end':
        tid('home-show-all').scroll_into_view_if_needed()
    if n.startswith('simple-world'):
        tid('world-show-all').scroll_into_view_if_needed()
    if n == 'simple-world-all':
        tid('world-show-all').click()
        tid('open-quiz').scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    n = name[len(P):]
    out = []
    if n.startswith('simple') and n != 'simple-world-all' and page.locator('[data-testid^=home-chip-], [data-testid=open-quiz]').count():
        out.append('simple mode shows what it leaves out')
    return out
