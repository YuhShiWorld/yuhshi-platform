"""Another calendar beside whole dates (registers/calendars.v1.json). Used by m.py."""
P = 'calendar-'
STATES = [(P + 'chosen', '/settings/language', True, P + 'chosen')]


def answer(setup, method, path, req):
    return None


def prepare(page, setup):
    tid = page.get_by_test_id
    field = tid('calendar-menu') if tid('calendar-menu').count() else tid('calendar')
    field.first.scroll_into_view_if_needed()
    field.first.click()
    tid('calendar-ethiopic').click()
    page.wait_for_function("() => document.querySelector('[data-testid=calendar-today]').textContent.includes('(')")
    tid('calendar-today').scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    return []
