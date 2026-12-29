"""Before anything is sent (rule "before-sending"), in the app: a button pressed too early says what is still needed. Used by m.py."""
P = 'needs-'
STATES = [(P + 'birth', '/welcome', 'signup', P + 'birth'), (P + 'agree', '/welcome', 'signup', P + 'agree'), (P + 'feedback', '/settings', True, P + 'feedback'), (P + 'support', '/support/write', True, P + 'support'), (P + 'offline', '/settings', True, P + 'offline'), (P + 'yarn', '/home', True, P + 'yarn'), (P + 'report', '/settings/safety/report', True, P + 'report'), (P + 'event', '/world/events', True, P + 'event')]


def answer(setup, method, path, req):
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id

    def early(button):
        tid(button).last.scroll_into_view_if_needed()
        tid(button).last.click()
        tid(button + '-needs').last.wait_for(timeout=5000)

    if n in ('birth', 'agree'):
        tid('signup-next').click()
        tid('signup-birth').wait_for()
        if n == 'agree':
            for i, v in (('birth-day', '14'), ('birth-month', '3'), ('birth-year', '1994')):
                tid(i).fill(v)
        early('signup-next') if n == 'birth' else (tid('signup-next').click(), tid('real-name').wait_for(), early('signup-next'))
    elif n in ('feedback', 'offline'):
        tid('screen-title').last.wait_for()
        page.keyboard.press('Alt+Shift+F')
        tid('feedback-words').wait_for()
        early('feedback-send')
    elif n == 'support':
        tid('support-words').wait_for()
        early('support-send')
    elif n == 'report':
        page.wait_for_timeout(800)
        early('report-send')
    elif n == 'event':
        tid('events-host').click()
        tid('host-title').wait_for()
        early('host-create')
    elif n == 'yarn':
        tid('tab-create').click()
        tid('create').wait_for()
        page.keyboard.press('2')
        tid('create-text-nocamera').click()
        early('create-text-next')
    page.wait_for_timeout(700)


def check(page, name):
    # Every box that isn't right says so itself, and what is needed is on the screen.
    return page.evaluate("""() => { const box = [...document.querySelectorAll('[data-testid$="-needs"]')].pop(); if (!box) return ['what is needed is not said'];
      const r = box.getBoundingClientRect(); return r.width < 120 ? ['what is needed is squeezed: ' + Math.round(r.width)] : []; }""")
