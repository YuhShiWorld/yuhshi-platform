"""YuhCampaign's screen checks (session M5), read by m5.py: what the pretend server says and how each picture is reached."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
HOME = '/profile/campaigns'
BRAND = '/profile/business/briefs'
DOWN = (503, {'ok': False, 'code': 'unavailable', 'message': 'Something went wrong on our side. Please try again.'})
C = 'm5-camp'

# Creator side: name, the tab to open. Then the page of one place, by its state. Then the business's side.
CREATOR = ['', '-more', '-empty', '-error', '-applied', '-making', '-done', '-none', '-brief', '-brief-foot', '-checks', '-samples', '-report']
MINE = ['-mine-waiting', '-mine-chosen', '-mine-late', '-mine-add', '-mine-add-none', '-mine-show', '-mine-shown', '-mine-ok', '-mine-post', '-mine-posted', '-mine-done', '-mine-write', '-mine-foot', '-mine-lend', '-mine-lent']
SHOP = ['-brand', '-brand-new', '-brand-none', '-creators', '-creators-close', '-their-applied', '-their-look', '-their-changes', '-their-posted', '-their-accept', '-their-problem', '-their-lend', '-edit', '-edit-foot', '-edit-declined', '-edit-problem', '-biz']
STATES = [(C + n, HOME, True, C + n) for n in CREATOR + MINE] + [(C + n, '/profile/business' if n == '-biz' else BRAND, True, C + n) for n in SHOP]

# The label on videos stands in M2's and M1's screens (claude/patches/m5-campaign-doors.patch); looked at once it is there.
if 'PaidLabel' in open(os.path.join(HERE, '..', '..', 'src', 'screens', 'Discover.tsx'), encoding='utf-8').read():
    STATES += [(C + '-label', '/discover', True, C + '-label'), (C + '-label-yarn', '/home', True, C + '-label-yarn')]

NAMES = [
    {'userId': 'usr_go1', 'username': 'amara.ngozi.ada.okafor.eze', 'displayName': 'Amara Ngozi Adaeze Okafor-Eze', 'country': 'NG'},
    {'userId': 'usr_go2', 'username': 'kwesi.films', 'displayName': 'Kwesi Boateng', 'country': 'GH'},
    {'userId': 'usr_go3', 'username': 'lena.k', 'displayName': 'Lena Kowalska', 'country': 'PL'},
]
WORDS = 'Cook our tomato mix the way your family does, and tell us in your own words who taught you. Show the pot, the steam and the first plate.\n\nWe would love to hear the kitchen: the lid, the spoon, somebody laughing. The packet can be on the table, once.'
IDEA = 'My grandmother’s pot, my sister’s jokes and your mix. One minute, filmed at lunch on Saturday, with the sounds of the yard.'


def card(i=1, **more):
    x = {
        1: ('Jollof the way your family makes it', 'Adom Foods', 'food', {'kind': 'glints', 'count': 2, 'days': 14}, ['GH', 'NG'], 12000, 10440),
        2: ('A morning walk in your city', 'Boateng Travel Company', 'travel', {'kind': 'sagas', 'count': 1, 'days': 30}, [], 45000, 39150),
        3: ('Teach us one word you love', 'Lingua House', 'language', {'kind': 'yarns', 'count': 3, 'days': 7}, ['RW', 'KE', 'UG', 'TZ', 'BI'], 6000, 5220),
    }[i]
    return {'id': f'cmp_{i}', 'orgId': 'org_1', 'brand': x[1], 'logo': None, 'title': x[0], 'line': 'Cook our tomato mix the way your family does, and tell us in your own words who taught you. Show…', 'lang': 'en', 'category': x[2], 'post': x[3], 'changes': 1, 'countries': x[4], 'languages': ['en'], 'payCents': x[5], 'youGetCents': x[6], 'applyBy': '2027-01-09', 'place': None, **more}


def mine(i, state, **more):
    c = card(i)
    return {'id': f'cpl_{state}', 'campaignId': c['id'], 'title': c['title'], 'brand': c['brand'], 'state': state, 'step': None, 'post': {'kind': c['post']['kind'], 'count': c['post']['count']}, 'dueAt': '2027-01-14T10:00:00.000Z', 'late': False, 'youGetCents': c['youGetCents'], 'isNew': False, 'at': '2026-12-23T10:00:00.000Z', **more}


# What stands behind each place's picture.
PLACE = {
    '-mine-waiting': 'applied', '-mine-chosen': 'chosen', '-mine-late': 'chosen', '-mine-add': 'chosen', '-mine-add-none': 'chosen', '-mine-show': 'chosen', '-mine-shown': 'shown', '-mine-ok': 'ok', '-mine-post': 'ok', '-mine-posted': 'posted', '-mine-done': 'done', '-mine-write': 'chosen', '-mine-foot': 'chosen', '-mine-lend': 'done', '-mine-lent': 'done', '-their-lend': 'done',
    '-their-applied': 'applied', '-their-look': 'shown', '-their-changes': 'shown', '-their-posted': 'posted', '-their-accept': 'posted', '-their-problem': 'posted',
}


def video(n, up=False, status='posted'):
    return {'id': f'vid_C{n}', 'title': ['Lunch at grandmother’s', 'The first plate'][n - 1], 'format': 'glints', 'seconds': 48, 'up': up, 'status': status, 'visibility': 'everyone' if up else 'only-me', 'aspect': 0.5625}


def place(kind):
    state = PLACE[kind]
    brand = kind.startswith('-their')
    made = [] if state in ('applied',) or kind in ('-mine-chosen', '-mine-late', '-mine-add', '-mine-add-none') else [video(1)] if kind == '-mine-write' else [video(1, state in ('posted', 'done')), video(2, state in ('posted', 'done'))]
    if made and state in ('posted', 'done'):
        # Using a video as an ad (registers/ads.v1.json creators): asked for, answered, and what may be asked.
        made[0]['mayAd'] = made[1]['mayAd'] = True
        if kind in ('-mine-lend', '-mine-lent', '-their-lend'):
            made[1 if kind == '-their-lend' else 0]['ad'] = {'state': 'yes' if kind == '-mine-lent' else 'asked', 'until': '2027-03-31'}
    note = lambda i, by, event, words='': {'id': f'cpn_{i}', 'mine': by == ('brand' if brand else 'creator'), 'by': by, 'event': event, 'words': words, 'at': '2026-12-23T10:00:00.000Z'}
    notes = [note(1, 'creator', 'applied')]
    if state != 'applied':
        notes += [note(2, 'brand', 'chosen'), note(3, 'brand', None, 'Welcome! We love the idea of the yard. Is Saturday still good for you?'), note(4, 'creator', None, 'Yes, Saturday at noon. My sister is already practising her jokes.')]
    if state in ('shown', 'ok', 'posted', 'done'):
        notes += [note(5, 'creator', 'shown')]
    step = {'applied': None, 'chosen': 'accepted', 'shown': 'in-progress', 'ok': 'in-progress', 'posted': 'in-dispute' if kind == '-their-problem' else 'delivered', 'done': 'received'}[state]
    return {'ok': True, 'place': {
        'id': 'cpl_1', 'campaign': {**card(1), 'brief': WORDS, 'open': True, 'placesLeft': 2 if brand else None}, 'role': 'brand' if brand else 'creator', 'person': NAMES[0], 'words': IDEA, 'samples': [{'id': 'vid_S1', 'title': 'Sunday market, Lagos', 'format': 'glints', 'aspect': 0.5625}], 'state': state,
        'dueAt': None if state == 'applied' else '2027-01-14T10:00:00.000Z', 'late': kind == '-mine-late', 'changesLeft': 1, 'mayPost': state == 'ok', 'answerBy': '2026-12-27T10:00:00.000Z' if state == 'shown' else None, 'videos': made, 'step': step, 'money': None if state == 'applied' else 'held', 'reviewUntil': '2027-01-20T10:00:00.000Z' if state == 'posted' else None,
        'orderId': None if state == 'applied' else 'ord_1', 'number': None if state == 'applied' else 'YS-7K2M9QXA', **({'costCents': 12960, 'feeCents': 960} if brand else {'youGetCents': 10440}), 'maySelfStop': state in ('chosen',) or (not brand and state in ('shown', 'ok')), 'closedToWords': state == 'done', 'notes': notes}}


def brief(i, state, **more):
    c = card(i)
    return {**c, 'brief': WORDS, 'places': 5, 'placesLeft': 3, 'feeCents': 960, 'costCents': 12960, 'state': state, 'over': False, 'reason': None, 'note': None, 'missing': [], 'isNew': False, 'canChange': state != 'open', **more}


def said(st, method, path):
    k = st[len(C):]
    if path == '/v1/orgs' and k in ('-brand-none',):
        return 200, {'ok': True, 'orgs': []}
    if not path.startswith('/v1/campaigns'):
        return None
    if k == '-error':
        return DOWN
    if path.startswith('/v1/campaigns/places/'):
        return 200, place(k) if k in PLACE else place('-mine-chosen')
    if path == '/v1/campaigns/videos':
        return 200, {'ok': True, 'videos': [] if k == '-mine-add-none' else [{'id': 'vid_C1', 'title': 'Lunch at grandmother’s', 'format': 'glints', 'seconds': 48, 'everyone': False}, {'id': 'vid_C2', 'title': 'The first plate, filmed from above by my sister', 'format': 'glints', 'seconds': 31, 'everyone': True}]}
    if path == '/v1/campaigns/mine':
        if k in ('-empty', '-none'):
            return 200, {'ok': True, 'items': []}
        one = [mine(1, PLACE[k], id='cpl_1')] if k.startswith('-mine') else []
        return 200, {'ok': True, 'items': one or [mine(1, 'chosen', isNew=True), mine(3, 'shown'), mine(2, 'applied'), mine(1, 'no', id='cpl_no'), mine(2, 'done', step='received')]}
    if path == '/v1/campaigns':
        if method == 'POST':
            return 422, {'ok': False, 'code': 'invalid', 'field': 'brief', 'message': 'A brief can’t share phone numbers, addresses, other apps, links or payment details. Everything stays in YuhCampaign.'}
        return 200, {'ok': True, 'items': [] if k == '-empty' else [card(1), card(2), card(3, place={'id': 'cpl_shown', 'state': 'shown'})], 'more': k == '-more', 'brand': k == '-more'}
    if path == '/v1/campaigns/brand':
        return 200, {'ok': True, 'orgId': 'org_1', 'name': 'Adom Foods', 'daySponsorFrom': 500000, 'test': True, 'briefs': [] if k == '-brand-new' else [brief(1, 'open', isNew=True), brief(2, 'team'), brief(3, 'declined' if k == '-edit-declined' else 'draft', reason='unclear', note='Say what people should see in the first seconds.')]}
    if path.endswith('/creators'):
        state = 'declined' if k == '-edit-declined' else 'draft' if k.startswith('-edit') else 'open'
        rows = [{'id': 'cpl_1', 'state': PLACE.get(k, 'applied'), 'person': NAMES[0], 'line': IDEA, 'dueAt': None, 'late': False, 'isNew': True}, {'id': 'cpl_2', 'state': 'chosen', 'person': NAMES[1], 'line': IDEA, 'dueAt': '2027-01-14T10:00:00.000Z', 'late': False, 'isNew': False}, {'id': 'cpl_3', 'state': 'done', 'person': NAMES[2], 'line': IDEA, 'dueAt': None, 'late': False, 'isNew': False}]
        return 200, {'ok': True, 'brief': brief(3 if state != 'open' else 1, state, **({'reason': 'unclear', 'note': 'Say what people should see in the first seconds.'} if state == 'declined' else {})), 'creators': rows if state == 'open' else []}
    if method == 'GET':
        return 200, {'ok': True, 'brief': {**card(1), 'brief': WORDS, 'cannot': 'checks' if k == '-checks' else None, 'own': False}}
    return 200, {'ok': True}


def label(page, k):
    """Every video of the pretend server was paid for by a business with a long name."""
    page.add_init_script("""(() => {
      const ask = window.fetch.bind(window);
      window.fetch = async (...a) => {
        const r = await ask(...a);
        if (!/\\/v1\\/(videos|yarns)/.test(String(a[0]?.url ?? a[0])) || !(r.headers.get('content-type') || '').includes('json')) return r;
        const b = await r.clone().json().catch(() => null);
        const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (x.format && x.creator) x.paidBy = 'Okafor and Daughters Textile Studio'; Object.values(x).forEach(walk); } };
        walk(b);
        return b ? new Response(JSON.stringify(b), { status: r.status, headers: r.headers }) : r;
      };
    })()""")
    page.reload()
    if k == '-label-yarn':
        page.locator('[data-testid^="home-yarn-usr"]').first.click()
    page.get_by_test_id('paid-label').first.wait_for()
    page.wait_for_timeout(500)


def prepare(page, setup):
    k = setup[len(C):]
    if k.startswith('-label'):
        return label(page, k)
    tid = page.get_by_test_id
    data = {n: open(os.path.join(HERE, '..', 'fixtures', f'ad-{n}.jpg'), 'rb').read() for n in ('wide', 'square')}
    page.route('**/v1/campaigns/places/*/videos/*/still', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=data['square']))
    page.route('**/v1/videos/vid_S1/still', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=data['wide']))
    if k == '-biz':
        tid('biz-campaigns').scroll_into_view_if_needed()
    elif k in SHOP:
        if k == '-brand-none':
            tid('brand-none').wait_for()
        else:
            tid('brand-new').wait_for()
        if k.startswith('-creators') or k.startswith('-their'):
            tid('brand-brief-cmp_1').click()
            tid('creators-state').wait_for()
        if k == '-creators-close':
            tid('creators-close').scroll_into_view_if_needed()
            tid('creators-close').click()
            tid('creators-close-yes').wait_for()
        if k.startswith('-their'):
            tid('creator-cpl_1').click()
            tid('place-next').wait_for()
            for t in {'-their-lend': ['lend-ask-vid_C1'], '-their-changes': ['place-changes'], '-their-accept': ['place-accept']}.get(k, []):
                tid(t).click()
                tid('lend-yes' if k == '-their-lend' else 'place-act-yes').wait_for()
        if k in ('-edit', '-edit-problem'):
            tid('brand-new').click()
            tid('edit-title').wait_for()
        if k in ('-edit-foot', '-edit-declined'):
            tid('brand-brief-cmp_3').click()
            tid('edit-state').wait_for()
        if k == '-edit-foot':
            tid('edit-cost').scroll_into_view_if_needed()
        if k == '-edit-problem':
            tid('edit-send').scroll_into_view_if_needed()
            tid('edit-send').click()
            page.get_by_text('Everything stays in YuhCampaign').first.wait_for()
    elif k == '-error':
        tid('campaign-problem').wait_for()
    else:
        tid('campaign-empty' if k == '-empty' else 'campaign-briefs').wait_for()
        tab = 'applied' if k in ('-applied', '-none', '-mine-waiting') else 'done' if k in ('-done', '-mine-done', '-mine-lend', '-mine-lent') else 'making' if k == '-making' or k.startswith('-mine') else None
        if tab:
            tid(f'campaign-tab-{tab}').click()
        if k == '-none':
            tid('campaign-none').wait_for()
        if k == '-more':
            tid('campaign-brand').scroll_into_view_if_needed()
        if k.startswith('-mine'):
            tid('campaign-mine-cpl_1' if tab != 'making' else 'deliver-cpl_1').click()
            tid('place-next').wait_for()
            if k in ('-mine-add', '-mine-add-none'):
                tid('place-add').click()
                tid('place-add-none' if k == '-mine-add-none' else 'place-add-vid_C1').wait_for()
            if k == '-mine-lend':
                tid('lend-answer-vid_C1').click()
                tid('lend-yes').wait_for()
            if k == '-mine-lent':
                tid('lend-stop-vid_C1').scroll_into_view_if_needed()
            if k == '-mine-post':
                tid('place-post').click()
                tid('place-act-yes').wait_for()
            if k == '-mine-write':
                tid('place-talk-bar').click()
            if k == '-mine-foot':
                tid('place-report').scroll_into_view_if_needed()
        if k in ('-brief', '-brief-foot', '-checks', '-samples', '-report'):
            tid('brief-open-cmp_1').click()
            tid('brief-table').wait_for()
            if k == '-checks':
                tid('brief-cannot').scroll_into_view_if_needed()
            if k in ('-brief-foot', '-samples'):
                tid('brief-apply').scroll_into_view_if_needed()
            if k == '-samples':
                tid('brief-samples-menu').click()
            if k == '-report':
                tid('brief-report').scroll_into_view_if_needed()
                tid('brief-report').click()
                tid('work-report-send').wait_for()
    page.wait_for_timeout(700)


# "Paid partnership" is said once, whole, and nothing on the video lies over it (M, by eye at 360 px and 200% text).
LABEL = r"""() => {
  const out = [];
  const seen = [...document.querySelectorAll('[data-testid="paid-label"]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); });
  if (seen.length !== 1) return [`"Paid partnership" shows ${seen.length} times`];
  const a = seen[0].getBoundingClientRect();
  if (a.top < 0 || a.bottom > innerHeight || a.left < 0 || a.right > innerWidth) out.push('"Paid partnership" runs off the screen');
  for (const id of ['video-name', 'video-captions', 'video-kind-word', 'video-rail', 'open-market', 'yarn-name']) for (const e of document.querySelectorAll(`[data-testid="${id}"]`)) {
    const b = e.getBoundingClientRect();
    if (b.width && b.height && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) out.push(`"Paid partnership" and ${id} lie over each other`);
  }
  return out;
}"""
