"""Days the world shares (registers/world-days.v1.json). Used by m.py."""
from datetime import date, timedelta
P = 'days-'
STATES = [(P + n, '/world/days', True, P + n) for n in ('all', 'asked', 'yours', 'none', 'failed')] + [(P + n, '/world', True, P + n) for n in ('card-open', 'card-twin')]


def answer(setup, method, path, req):
    n = setup[len(P):]
    if path != '/v1/world-days':
        return None
    if n == 'failed':
        return 500, {'ok': False, 'code': 'unavailable', 'message': 'Try again.'}
    now = date.today()
    twin = lambda i, d, a, b, **more: {**{'id': i, 'day': (now + timedelta(days=d)).isoformat(), 'a': {'city': a[0], 'country': a[1]}, 'b': {'city': b[0], 'country': b[1]}, 'topic': f'{a[0]} and {b[0]}', 'mine': None}, **more}
    twins = [] if n in ('none', 'card-open') else [twin('t1', 0, ('Douala', 'CM'), ('Osaka', 'JP')), twin('t2', 6, ('San Miguel de Tucumán', 'AR'), ('Thiruvananthapuram', 'IN'))]
    opened = [] if n in ('none', 'card-twin') else [{'country': 'NG' if n == 'yours' else 'GH', 'on': now.isoformat()}, {'country': 'CD', 'on': now.isoformat()}]
    return 200, {'ok': True, 'openings': opened, 'twins': twins}


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n.startswith('card'):
        tid('world-days-card').wait_for()
        tid('world-days-card').scroll_into_view_if_needed()
    else:
        tid({'none': 'days-none', 'failed': 'days-failed'}.get(n, 'days-twin-t1')).wait_for()
        if n == 'asked':
            tid('days-a-t1').click()
            tid('days-asked').wait_for()
            tid('days-asked').scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    return []
