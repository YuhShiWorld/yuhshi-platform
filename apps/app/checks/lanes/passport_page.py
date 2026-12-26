"""YuhPassport's screens (registers/passport.v1.json): the page, its map, a place, a Fusion Moment and its card. Used by m.py."""
import os
import tempfile

P = 'passport-page-'
NAMES = ('top', 'africa', 'end', 'full', 'empty', 'kept', 'place', 'place-kept', 'place-artist', 'place-closer', 'place-turned', 'covers', 'moment', 'moment-asked', 'moment-waiting', 'moment-both', 'moment-saved', 'moment-gone', 'moment-refused')
STATES = [(P + n, '/world/passport', True, P + n) for n in NAMES]
FREE = ['plain', 'teal', 'coral', 'amber', 'blue', 'violet']
MET = ['BR', 'ZA', 'GH', 'VA', 'JP', 'FJ', 'BO', 'GB', 'MX', 'IN', 'KE', 'NO']
KINDS = ['cultural-exchange', 'yuhhop', 'yuhgo']
PEOPLE = {'xch_a1': ('ZA', 'Thandi Nkosi'), 'xch_b2': ('BR', 'Ana Souza'), 'xch_c3': ('JP', 'Haruto Tanaka'), 'xch_d4': ('BO', 'Mariana Quispe Mamani'), 'xch_e5': ('GB', None), 'xch_f6': ('IN', 'Priya Raghunathan'), 'xch_g7': ('NO', 'Ingrid Solberg'), 'xch_h8': ('KE', 'Wanjiru Kamau')}
CARD = {
    'moment-asked': {'possible': True, 'word': 'Ubuntu', 'chosenBy': 'them', 'mine': False, 'both': False},
    'moment-waiting': {'possible': True, 'word': 'Gastfreundschaft', 'chosenBy': 'me', 'mine': True, 'both': False},
    'moment-both': {'possible': True, 'word': 'Ubuntu', 'chosenBy': 'them', 'mine': True, 'both': True},
    'moment-saved': {'possible': True, 'word': 'Gastfreundschaft', 'chosenBy': 'them', 'mine': True, 'both': True},
    'moment-gone': {'possible': False, 'word': None, 'chosenBy': None, 'mine': False, 'both': False},
}

BEADS = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="none" stroke-width="7">' + ''.join(f'<circle cx="50" cy="50" r="{r}" stroke="{c}" stroke-dasharray="5 3"/>' for r, c in ((44, '#C2412F'), (34, '#F5B942'), (24, '#147E71'), (14, '#2F6AD0'))) + '</g></svg>'


def sample(n):
    if n == 'empty':
        return {'ok': True, 'stamps': [], 'memories': {}, 'cover': 'plain', 'covers': FREE, 'moments': []}
    stamps = [{'country': c, 'kind': KINDS[i % 3], 'awardedAt': f'2026-{1 + i % 12:02d}-{3 + i:02d}T10:00:00.000Z'} for i, c in enumerate(MET)]
    stamps += [{'country': 'ZA', 'kind': k, 'awardedAt': f'2026-12-{d}T10:00:00.000Z'} for k, d in (('cultural-exchange', 19), ('yuhgo', 20))]
    plain = {'possible': True, 'word': None, 'chosenBy': None, 'mine': False, 'both': False}
    moments = [{'id': k, 'at': f'2026-{i + 2:02d}-14T10:00:00.000Z', 'hues': [0, (i * 2 + 1) % 6], 'countries': ['GH', c], 'name': name, 'card': dict(CARD.get(n, plain) if k == 'xch_a1' else plain)} for i, (k, (c, name)) in enumerate(PEOPLE.items())]
    return {'ok': True, 'stamps': stamps, 'memories': {'ZA': 'Thandi showed me how her grandmother makes umngqusho, and I showed her fufu.'}, 'cover': 'waves' if n == 'full' else 'teal', 'covers': FREE + (['dawn', 'sky', 'waves', 'weave'] if n in ('full', 'covers') else []), 'moments': moments, 'art': {'ZA': {'id': 'lns_beads', 'artist': 'Nomvula Dlamini', 'meaning': 'Beadwork colours each say something: here, welcome and joy.', 'hidden': 'A break in the third ring: the thread her mother left loose for the next daughter.'}} if n in ('place-artist', 'place-closer') else {}}


def answer(setup, method, path, req):
    n = setup[len(P):]
    if path == '/v1/passport':
        return 200, sample(n)
    if path.startswith('/v1/passport/moments/'):
        return 422, {'ok': False, 'code': 'invalid', 'message': 'Please choose another word: this one could hurt someone.', 'field': 'word'}
    return None


def prepare(page, setup):
    n = setup[len(P):]
    tid = page.get_by_test_id
    tid('passport-cover').wait_for()
    if n == 'empty':
        tid('passport-none').wait_for()
        return
    tid('passport-map').wait_for()
    if n in ('place-artist', 'place-closer'):
        page.route('**/v1/lenses/lns_beads/art', lambda r: r.fulfill(status=200, content_type='image/svg+xml', body=BEADS))
    if n == 'africa':
        tid('passport-map-view-africa').click()
    if n == 'end':
        tid('sky-all').scroll_into_view_if_needed()
        tid('sky-all').click()
        tid('sky-art').scroll_into_view_if_needed()
    if n == 'kept':
        page.wait_for_timeout(300)
        page.route('**/v1/passport', lambda route: route.abort())
        page.context.set_offline(True)
        page.evaluate("window.dispatchEvent(new Event('offline'))")
        tid('passport-kept').wait_for()
    if n.startswith('place'):
        tid('stamp-ZA').click()
        tid('passport-memory').wait_for()
        if n == 'place-turned':
            # Unkept words wait on their page while another is open; the arrows show with a keyboard, a swipe turns on touch screens.
            tid('passport-memory').fill('Thandi sang')
            page.keyboard.press('Tab')
            tid('passport-after').focus()
            page.keyboard.press('Enter')
            page.wait_for_function("() => document.querySelector('[data-testid=passport-memory]').value === ''")
            tid('passport-before').focus()
            page.keyboard.press('Enter')
            page.wait_for_function("() => document.querySelector('[data-testid=passport-memory]').value === 'Thandi sang'")
            tid('passport-after').focus()
            page.keyboard.press('Enter')
        if n in ('place-artist', 'place-closer'):
            tid('passport-artist').wait_for()
            page.wait_for_function("() => [...document.querySelectorAll('[data-testid=passport-place] img')].some((i) => i.naturalWidth)")
        if n == 'place-closer':
            tid('passport-look-closer').click()
            tid('passport-hidden-show').click()
            tid('passport-hidden').wait_for()
            tid('passport-closer').scroll_into_view_if_needed()
        if n == 'place-kept':
            tid('passport-memory').fill('Thandi showed me how her grandmother makes umngqusho. We laughed about the spelling.')
            tid('passport-memory-keep').click()
            tid('passport-memory-note').wait_for()
    if n == 'covers':
        tid('passport-change-cover').click()
        tid('cover-weave').wait_for()
    if n.startswith('moment'):
        tid('sky-all').click()
        tid('moment-row-xch_a1').click()
        tid('passport-moment').wait_for()
        if n == 'moment-saved':
            page.evaluate("() => { navigator.canShare = () => false; }")
            with page.expect_download() as got:
                tid('card-share').click()
            got.value.save_as(os.path.join(tempfile.gettempdir(), 'fusion-card.png'))
            tid('card-note').wait_for()
            tid('card-note').scroll_into_view_if_needed()
        if n == 'moment-refused':
            tid('card-word').fill('Ubuntu')
            tid('card-ask').click()
            page.get_by_text('choose another word').first.wait_for()
    page.wait_for_timeout(300)


def check(page, name):
    out = []
    n = name[len(P):]
    if n in ('moment-asked', 'moment-waiting') and page.get_by_test_id('card-share').count():
        out.append('a Fusion Card can be shared before both said yes')
    if n == 'moment-both' and 'Thandi' in page.get_by_test_id('fusion-card').inner_text():
        out.append('the Fusion Card names a person')
    if n == 'top' and page.evaluate("() => document.querySelector('[data-testid=\"passport\"]').innerText.match(/\\b12\\b.*(countr|بلد)/)"):
        out.append('YuhPassport counts countries')
    return out
