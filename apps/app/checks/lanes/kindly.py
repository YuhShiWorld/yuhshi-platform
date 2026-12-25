"""Screen checks of Pause kindly and discreet mode (registers/notice.v1.json pauseKindly, discreet)."""
P = 'gentle-'
SAFETY = '/settings/safety'
STATES = [(P + n, SAFETY, True, P + n) for n in ('list', 'empty', 'nobody', 'offline', 'choose', 'discreet', 'covered')]
WHO = [('usr_n2', 'Amara Ngozi Adaeze Okafor-Eze of Enugu and Lagos', 'amara.ngozi.ada.okafor.eze'), ('usr_n3', 'Kofi Boateng', 'kofi.b'), ('usr_n4', None, 'ines.duarte')]


def people(*at):
    return [{'userId': WHO[i][0], 'displayName': WHO[i][1], 'username': WHO[i][2]} for i in at]


def answer(api, method, path, req):
    setup = getattr(api, 'setup', None) or ''
    if not setup.startswith(P) or path != '/v1/me/kind-pauses':
        return None
    if setup.endswith('offline'):
        return 503, {'ok': False}
    return 200, {'ok': True, 'paused': people(0, 2) if setup.endswith('list') else [], 'known': [] if setup.endswith('nobody') else people(1) if setup.endswith('list') else people(0, 1, 2)}


def prepare(page, setup):
    if not setup or not setup.startswith(P):
        return
    n = setup[len(P):]
    tid = page.get_by_test_id
    if n in ('discreet', 'covered'):
        tid('discreet-on').scroll_into_view_if_needed()
        tid('discreet-on').click()
        tid('discreet-says').wait_for()
        tid('discreet-says').scroll_into_view_if_needed()
        if n == 'covered':
            tid('quick-hide').first.click()
            tid('neutral-screen').wait_for()
    else:
        tid('open-kind-pauses').click()
        tid('kind-pauses').first.wait_for()
        tid('kind-problem' if n == 'offline' else 'kind-usr_n2' if n == 'list' else 'kind-none').wait_for()
        if n == 'choose':
            tid('kind-choose-menu').click()
            tid('kind-choose-usr_n2').wait_for()
    page.wait_for_timeout(300)


def check(page, name):
    out = []
    if name in (P + 'discreet', P + 'covered'):
        seen = page.evaluate("() => [document.title, ...['icon', 'manifest', 'apple-touch-icon'].map((r) => document.querySelector(`link[rel=\"${r}\"]`)?.getAttribute('href'))]")
        if any('uhshi' in (x or '').lower() or 'icon-192' in (x or '') or x == '/app.webmanifest' for x in seen):
            out.append(f'the tab still says whose it is: {seen}')
    return out
