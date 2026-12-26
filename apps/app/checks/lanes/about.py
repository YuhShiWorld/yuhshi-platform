"""What's this? and Listen to this screen (registers/screen-help.v1.json). Used by m.py."""
P = 'about-'
STATES = [(P + n, '/settings/display', True, P + n) for n in ('row', 'sheet', 'reading', 'paused')]


def answer(setup, method, path, req):
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    # A voice that never finishes: the checks' browser has none of its own.
    page.evaluate("() => { const s = window.speechSynthesis; if (s) { s.speak = () => {}; s.cancel = () => {}; } }")
    # Large text on a small phone has no room for Search in the bar: the button beside the title opens it there.
    page.get_by_test_id('screen-title').last.wait_for()
    direct = page.locator('[data-testid=open-about]:visible')
    if n == 'row':
        if not direct.count():
            tid('open-search').last.click()
            tid('jump-about').wait_for()
    else:
        if direct.count():
            direct.first.click()
        else:
            tid('open-search').last.click()
            tid('jump-about').click()
        tid('about-words').wait_for()
    if n in ('reading', 'paused'):
        if not tid('about-listen').count():
            return
        tid('about-listen').click()
        tid('listen-bar').wait_for()
        if n == 'paused':
            tid('listen-pause').click()
    page.wait_for_timeout(500)


def check(page, name):
    return []
