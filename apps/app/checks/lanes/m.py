"""M's own screen checks: YuhCheck's page, the notice before an address leaves YuhShi, and YuhPassport."""
from lanes import about, calendar, capsule, closed, culture_art, days, draw, easier, exhibitions, meeting, needs, passport_page, quilt, show_hide, speak, voices, welcome
PARTS = (passport_page, meeting, easier, capsule, show_hide, welcome, quilt, voices, days, about, speak, draw, calendar, closed, needs, exhibitions, culture_art)  # each with its own states, answers and checks
PAGE = '/settings/yuhcheck'
P = 'yuhcheck-'
STATES = [(P + n, PAGE, True, P + n) for n in ('page', 'end', 'waiting', 'one', 'offline', 'error', 'link-checked', 'link-unknown', 'link-blocked', 'link-ours', 'link-wrong', 'file', 'file-harmful', 'file-wait')]
STATES += [(P + 'leaving' + n, PAGE, True, P + 'leaving' + n) for n in ('', '-looking', '-checked', '-blocked', '-failed', '-page', '-reported')]
for part in PARTS:
    STATES += part.STATES
ALL = ['links', 'files', 'pictures', 'videos', 'sound', 'words', 'sale', 'check-ins', 'calls', 'age', 'names', 'sellers']
MINE = [
    {'kind': 'library', 'id': 'lst_1', 'name': 'The night market of Onitsha, the complete illustrated edition.epub', 'state': 'stopped'},
    {'kind': 'video', 'id': 'vid_1', 'name': 'Akwaaba: how we welcome guests in Kumasi', 'state': 'waiting'},
    {'kind': 'work', 'id': 'job_1', 'name': 'logo-final.zip', 'state': 'unsure'},
]
SAYS = {
    'checked': {'result': 'checked', 'host': 'museum.example', 'because': None, 'notes': ['not-private'], 'to': None},
    'unknown': {'result': 'unknown', 'host': 'traditional-weaving-workshops.example', 'because': None, 'notes': ['goes-on'], 'to': 'shop.weavers-of-northern-ghana.example'},
    'blocked': {'result': 'blocked', 'host': 'yuhshi-login.example', 'because': 'look-alike', 'notes': [], 'to': None},
}
HELD = []  # an answer that never comes, let go once it has been looked at
ADDRESS = {'checked': 'http://museum.example/kente', 'blocked': 'https://yuhshi-login.example/prize', 'ours': 'https://yuhshi.com/en/blog'}  # the address each answer is about
LONG = 'https://www.traditional-weaving-workshops.example/courses/2027/spring/kente-for-beginners-in-kumasi?place=online&from=yuhshi'


def answer(api, method, path, req):
    setup = getattr(api, 'setup', None) or ''
    for part in PARTS:
        if setup.startswith(part.P):
            return part.answer(setup, method, path, req)
    if not setup.startswith(P):
        return None
    n = setup[len(P):]
    if path == '/v1/yuhcheck':
        if n == 'error':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}
        off = {'files', 'links', 'age', 'sellers'} if n in ('waiting', 'one') else set()
        return 200, {'ok': True, 'running': {c: c not in off for c in ALL}, 'mine': [] if n == 'waiting' else MINE}
    if path == '/v1/yuhcheck/links':
        if n == 'link-wrong':
            return 422, {'ok': False, 'code': 'invalid', 'message': 'Paste a web address, like example.com/page.', 'field': 'url'}
        if n == 'link-ours':
            return 200, {'ok': True, 'url': 'https://yuhshi.com/', 'ours': True, 'check': None}
        if n == 'leaving-failed':
            return 503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'}
        return 200, {'ok': True, 'url': LONG, 'ours': False, 'check': SAYS[n.split('-')[-1]] if n.split('-')[-1] in SAYS else SAYS['unknown']}
    if path == '/v1/yuhcheck/sites/report':
        return 200, {'ok': True}
    if path == '/v1/yuhcheck/files':
        return 200, {'ok': True, 'id': 'med_1', 'state': 'waiting' if n == 'file-wait' else 'harmful' if n == 'file-harmful' else 'clean'}
    if path.startswith('/v1/yuhcheck/files/'):
        return 200, {'ok': True, 'id': 'med_1', 'state': 'waiting'}
    return None


def settled(page, el):
    """Wait until an element has stopped moving: the same place on three frames running (at most 2 seconds)."""
    last, same = None, 0
    for _ in range(40):
        box = el.bounding_box()
        same = same + 1 if box and box == last else 0
        if same >= 2:
            return
        last = box
        page.wait_for_timeout(50)


def prepare(page, setup):
    for part in PARTS:
        if setup and setup.startswith(part.P):
            return part.prepare(page, setup)
    if not setup or not setup.startswith(P):
        return
    n = setup[len(P):]
    tid = page.get_by_test_id
    tid('yuhcheck-page').wait_for()
    tid('yuhcheck-links').wait_for()
    if n == 'end':
        tid('yuhcheck-promise').scroll_into_view_if_needed()
    if n == 'one':
        tid('yuhcheck-files').click()
        tid('yuhcheck-one-waits').wait_for()
    if n == 'offline':
        page.context.set_offline(True)
        page.evaluate("window.dispatchEvent(new Event('offline'))")
        tid('yuhcheck-offline').wait_for()
    if n == 'error':
        tid('yuhcheck-failed').wait_for()
    if n.startswith('link-'):
        tid('yuhcheck-address').fill('hello' if n == 'link-wrong' else ADDRESS.get(n.split('-')[-1], LONG))
        # Focusing the box brings it and its button to the top of the page at the next frame: wait for that move to end,
        # or a click can land while the button is still moving and do nothing (Firefox on CI, 2026-12-25).
        settled(page, tid('yuhcheck-look'))
        tid('yuhcheck-look').click()
        what = n[5:]
        if what == 'wrong':
            page.get_by_text('Paste a web address').or_(page.get_by_text('example.com/page')).first.wait_for()
        else:
            tid(f'yuhcheck-says-{what}').wait_for()
            tid(f'yuhcheck-says-{what}').scroll_into_view_if_needed()
    if n.startswith('file'):
        with page.expect_file_chooser() as chosen:
            tid('yuhcheck-file').click()
        chosen.value.set_files({'name': 'invoice-december-from-the-new-supplier.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.7 sample'})
        shown = tid({'file': 'yuhcheck-file-clean', 'file-harmful': 'yuhcheck-file-harmful', 'file-wait': 'yuhcheck-file-waiting'}[n])
        shown.wait_for()
        shown.scroll_into_view_if_needed()
    if n.startswith('leaving'):
        if n == 'leaving-looking':
            page.route('**/v1/yuhcheck/links', lambda route: HELD.append(route))
        page.evaluate('([url, from]) => window.__yuhshiLeave(url, from)', [ADDRESS.get(n.split('-')[-1], LONG), 'page' if n == 'leaving-page' else 'person'])
        tid('leaving').wait_for()
        if n == 'leaving-looking':
            tid('leaving-checking').wait_for()
        elif n == 'leaving-failed':
            tid('leaving-failed').wait_for()
        else:
            tid('leaving-says').wait_for()
        if n == 'leaving-page':
            tid('leaving-dont-ask').click()
        if n == 'leaving-reported':
            tid('leaving-report').click()
            tid('leaving-reported').wait_for()
        page.wait_for_timeout(300)


def check(page, name):
    for part in PARTS:
        if name.startswith(part.P):
            return part.check(page, name)
    if not name.startswith(P):
        return []
    n = name[len(P):]
    out = []
    while HELD:
        HELD.pop().abort()
    if n == 'leaving-blocked' and page.get_by_test_id('leaving-open').count():
        out.append('a stopped site can still be opened')
    if n.startswith('leaving') and n != 'leaving-page' and page.get_by_test_id('leaving-dont-ask').count():
        out.append('"Don’t ask again" shows for a link a person sent')
    if n.startswith('leaving') and page.evaluate("""() => {
        const at = (id) => document.querySelector(`[data-testid^="${id}"]`)?.getBoundingClientRect();
        const says = at('leaving-says-') ?? at('leaving-failed'), open = at('leaving-open');
        return !!says && !!open && says.bottom > open.top + 1;
    }"""):
        out.append('Open the site covers what YuhCheck says')
    return out
