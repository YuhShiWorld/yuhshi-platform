"""YuhShi closed for maintenance, in the app (registers/maintenance.v1.json). Used by m.py."""
from datetime import datetime, timedelta, timezone
P = 'closed-'
STATES = [(P + n, '/home', n != 'signed-out', P + n) for n in ('page', 'longer', 'help', 'inside', 'staff', 'soon', 'last', 'signed-out')]


def at(minutes):
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).strftime('%Y-%m-%dT%H:%M:00.000Z')


def answer(setup, method, path, req):
    if path.split('?')[0] != '/v1/public/maintenance' or not str(setup).startswith(P):
        return None
    n = setup[len(P):]
    start = 180 if n == 'soon' else 8 if n == 'last' else -20
    m = {'on': start < 0, 'scope': 'all', 'reason': 'move' if n == 'longer' else 'better', 'words': 'Your videos are moving too, so they load faster.' if n == 'longer' else None, 'startsAt': at(start), 'backAt': at(-2 if n == 'longer' else start + 60)}
    return 200, {'ok': True, 'maintenance': m, **({'staff': True} if n == 'staff' else {})}


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n in ('soon', 'last'):
        tid('closing-' + n).wait_for(timeout=15000)
    elif n == 'staff':
        tid('closed-line').wait_for(timeout=15000)
        assert tid('closed').count() == 0
    else:
        tid('closed').wait_for(timeout=15000)
        if n == 'help':
            tid('closed-get-help').click()
            tid('closed-help').wait_for()
        if n == 'inside':
            tid('closed-stay').click()
            tid('closed-line').wait_for()
    page.wait_for_timeout(500)


def check(page, name):
    return []
