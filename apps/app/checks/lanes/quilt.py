"""World quilt (registers/quilt.v1.json). Used by m.py."""
P = 'quilt-'
STATES = [(P + n, '/discover/quilt', True, P + n) for n in ('making', 'new', 'chosen', 'mine', 'finished', 'failed')] + [(P + 'door', '/discover/missions', True, P + 'door')]
MISSIONS = ['a-day-in-my-country', 'what-we-eat', 'morning-across-borders', 'teach-me-a-word', 'music-from-my-home', 'our-traditions', 'my-neighbourhood', 'school-life', 'learn-together', 'friendship-across-borders']
MADE = {'videoId': 'vid_1', 'title': 'Bread at six', 'country': 'ZA', 'name': 'Amara Ngozi Adaeze Okafor-Eze'}


def answer(setup, method, path, req):
    n = setup[len(P):]
    if not path.startswith('/v1/quilt'):
        return None
    if n == 'failed':
        return 500, {'ok': False, 'code': 'unavailable', 'message': 'Try again.'}
    if path.count('/') == 4:
        mine = n == 'mine'
        return 200, {'ok': True, 'place': 0, 'mission': 'friendship-across-borders', 'mine': mine, 'made': MADE}
    many = 217 if n == 'finished' else 0 if n == 'new' else 96
    patches = [{'place': i, 'hue': (i * 7 + (i * i) % 5) % 6, 'mission': MISSIONS[(i * 3) % 10]} for i in range(many)]
    return 200, {'ok': True, 'number': 1 if n == 'finished' else 4, 'design': 'sunrise' if n == 'finished' else 'star', 'finished': '2026-12-20T08:00:00.000Z' if n == 'finished' else None, 'now': 4, 'earlier': [] if n == 'new' else [3, 2, 1], 'patches': patches,
                 'newest': [{**MADE, 'place': 95, 'mission': 'friendship-across-borders'}, {**MADE, 'place': 94, 'mission': 'what-we-eat', 'country': 'KR', 'name': 'Minjun'}] if many == 96 else [],
                 'canAdd': [{'videoId': 'vid_2', 'title': 'The long road from Bonwire market to my grandmother’s kitchen', 'mission': 'our-traditions'}, {'videoId': 'vid_3', 'title': None, 'mission': 'my-neighbourhood'}] if n in ('making', 'new') else []}


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n == 'door':
        tid('open-quilt').wait_for()
    elif n == 'failed':
        tid('quilt-failed').wait_for()
    else:
        tid('quilt-art').wait_for()
        if n in ('chosen', 'mine'):
            tid('quilt-art').evaluate("e => e.scrollIntoView({ block: 'center' })")
            page.wait_for_timeout(300)
            box = tid('quilt-art').bounding_box()
            page.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
            tid('quilt-chosen').wait_for()
            tid('quilt-chosen').scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    return []
