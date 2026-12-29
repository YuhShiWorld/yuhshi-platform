"""Speak instead of typing (registers/speak.v1.json). Used by m.py. The checks' browsers have no speech of their own."""
P = 'speak-'
STATES = [(P + 'bar', '/assist', True, P + 'bar'), (P + 'bar-on', '/assist', True, P + 'bar-on'), (P + 'field', '/settings', True, P + 'field'), (P + 'field-on', '/settings', True, P + 'field-on')]
FAKE = """() => { Object.defineProperty(navigator, 'webdriver', { get: () => false });
 class R { static async available() { return 'available'; } static async install() { return true; }
  start() { setTimeout(() => this.onresult && this.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'how do I change my language' } }] }), 100); }
  stop() {} }
 window.SpeechRecognition = R; window.webkitSpeechRecognition = R; }"""


def answer(setup, method, path, req):
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    page.add_init_script('(' + FAKE + ')()')
    page.reload()
    if n.startswith('bar'):
        tid('assist-words').wait_for()
        tid('assist-words').click()
        box = 'assist-words'
    else:
        page.get_by_test_id('screen-title').last.wait_for()
        page.keyboard.press('Alt+Shift+F')
        tid('feedback-words').wait_for()
        tid('feedback-words').click()
        box = 'feedback-words'
    tid(box + '-speak').wait_for()
    if n.endswith('-on'):
        tid(box + '-speak').click()
        page.wait_for_timeout(300)
        if tid('permission-continue').count():
            tid('permission-continue').click()
        page.wait_for_function("(id) => document.querySelector(`[data-testid=${id}]`).value.includes('language')", arg=box)
        tid(box + '-speak-note').wait_for()
    page.wait_for_timeout(400)


def check(page, name):
    return []
