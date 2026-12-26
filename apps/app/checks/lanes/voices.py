"""One word, fifty voices (registers/voices.v1.json). Used by m.py."""
P = 'voices-'
STATES = [(P + n, '/discover/voices', True, P + n) for n in ('open', 'mine', 'taken', 'failed')]
LANGS = ['tw', 'fr', 'pt', 'ko', 'sw', 'ar', 'yo', 'es', 'ja', 'uk']


def answer(setup, method, path, req):
    n = setup[len(P):]
    if not path.startswith('/v1/voices'):
        return None
    if n == 'failed':
        return 500, {'ok': False, 'code': 'unavailable', 'message': 'Try again.'}
    if method == 'POST':
        return 422, {'ok': False, 'code': 'invalid', 'message': 'Someone has said it in this language already.', 'field': 'lang'}
    film = lambda i, **more: {**{'id': i, 'topic': 'x', 'whole': False, 'plays': False, 'languages': [], 'mine': [], 'free': ['en', 'ig'], 'ready': []}, **more}
    ready = [{'videoId': 'vid_1', 'title': 'Daalụ, the way my grandmother says it at the gate'}, {'videoId': 'vid_2', 'title': None}]
    return 200, {'ok': True, 'films': [film('thank-you', plays=True, languages=LANGS, ready=ready, mine=[{'videoId': 'vid_3', 'lang': 'yo'}] if n == 'mine' else []), film('hello', plays=True, whole=True, languages=LANGS * 5, free=[]), film('welcome', languages=['fr', 'tw']), film('good-morning')]}


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    tid('voices-failed' if n == 'failed' else 'voices-thank-you').wait_for()
    if n == 'taken':
        tid('voices-lang-thank-you-ig').click()
        tid('voices-put-vid_1').click()
        tid('voices-note').wait_for()
    if n == 'mine':
        tid('voices-out-vid_3').scroll_into_view_if_needed()
    page.wait_for_timeout(300)


def check(page, name):
    return []
