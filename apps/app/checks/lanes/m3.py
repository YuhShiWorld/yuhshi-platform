"""Screen checks of build session M3 (YuhMarket, YuhStore and YuhWork). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself.

STATES: (name, path, signed in, setup), like l20.py's; names start with 'm3-'.
answer(api, method, path, req): what the pretend server says, as (status, data), or None to leave it to l20.py.
prepare(page, setup): taps and typing before the picture. check(page, name): a list of problems in plain words.
"""

STATES = []


def answer(api, method, path, req):
    return None


def prepare(page, setup):
    pass


def check(page, name):
    return []
