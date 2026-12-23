"""Screen checks of build session M1 (YuhChat and talking). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm1-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""

STATES = [
    ('m1-chat', '/chat', True, None),
]


KWAME = {'userId': 'usr_01HZZZZZZZZZZZZZZZZZZZZZ11', 'username': 'kwame.mensah', 'displayName': 'Kwame Mensah', 'country': 'GH'}


def answer(api, method, path, req):
    if path == '/v1/chat/people':
        return 200, {'ok': True, 'people': [KWAME]}
    return None


def prepare(page, setup):
    pass


def check(page, name):
    return []
