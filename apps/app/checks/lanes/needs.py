"""Before anything is sent (rule "before-sending"), in the app: a button pressed too early says what is still needed. Used by m.py."""
P = 'needs-'
STATES = [(P + 'birth', '/welcome', 'signup', P + 'birth'), (P + 'agree', '/welcome', 'signup', P + 'agree'), (P + 'feedback', '/settings', True, P + 'feedback'), (P + 'support', '/support/write', True, P + 'support'), (P + 'offline', '/support/write', True, P + 'offline'), (P + 'yarn', '/discover', True, P + 'yarn'), (P + 'report', '/settings/safety/report', True, P + 'report'), (P + 'event', '/world/events', True, P + 'event')]


def answer(setup, method, path, req):
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id

    def early(button):
        tid(button).last.scroll_into_view_if_needed()
        tid(button).last.click()
        page.wait_for_function('(b) => document.querySelector(`[data-testid="${b}-needs"], [aria-invalid=true]`)', arg=button, timeout=5000)

    if n in ('birth', 'agree'):
        tid('signup-next').click()
        tid('signup-birth').wait_for()
        if n == 'agree':
            for i, v in (('birth-day', '14'), ('birth-month', '3'), ('birth-year', '1994')):
                tid(i).fill(v)
        early('signup-next') if n == 'birth' else (tid('signup-next').click(), tid('real-name').wait_for(), early('signup-next'))
    elif n == 'feedback':
        tid('screen-title').last.wait_for()
        page.keyboard.press('Alt+Shift+F')
        tid('feedback-words').wait_for()
        early('feedback-send')
    elif n in ('support', 'offline'):
        tid('support-words').wait_for()
        if n == 'offline':
            page.context.set_offline(True)
            tid('support-write-offline').wait_for()
        early('support-send')
    elif n == 'report':
        page.wait_for_timeout(800)
        early('report-send')
    elif n == 'event':
        tid('events-host').click()
        tid('host-title').wait_for()
        early('host-send')
    elif n == 'yarn':
        tid('tab-create').click()
        tid('create').wait_for()
        page.keyboard.press('2')
        page.wait_for_timeout(600)
        tid('create-text' if tid('create-text').count() else 'create-text-nocamera').click()
        early('create-text-next')
    page.wait_for_timeout(700)


def check(page, name):
    # Every box that isn't right says so itself, or a list says what is needed, and nothing of it is squeezed.
    return page.evaluate("""() => { const said = [...document.querySelectorAll('[data-testid$="-needs"], [data-testid$="-error"]')].filter((e) => e.getBoundingClientRect().height); if (!said.length) return ['what is needed is not said'];
      return said.map((e) => Math.round(e.getBoundingClientRect().width)).filter((n) => n < 44).map((n) => 'what is needed is squeezed: ' + n); }""")
