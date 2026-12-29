"""Console screen checks of M's own tabs: YuhCheck, the safety team's desk (registers/yuhcheck.v1.json), and the status
page's notes (registers/status.v1.json).

    (cd apps/console && npx next start -p 3199 &)
    CONSOLE=http://127.0.0.1:3199/staff python3 apps/console/checks/m.py [out-dir]
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('CONSOLE', 'http://127.0.0.1:3199/staff')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-console-m'
os.makedirs(OUT, exist_ok=True)
CHECK = open(os.path.join(HERE, '..', '..', 'app', 'checks', 'l20.py')).read().split('CHECK = r"""')[1].split('"""')[0]
IDS = ['links', 'files', 'pictures', 'videos', 'sound', 'words', 'sale', 'check-ins', 'calls', 'age', 'names', 'sellers']
AT = '2026-12-24T09:12:00.000Z'


def desk(state):
    full = state in ('full', 'stop')
    q = lambda n, s=0: {'waiting': n, 'oldest': AT if n else None, 'stopped': s}
    return {
        'ok': True, 'running': {i: full or i not in ('links', 'files', 'age', 'sellers') for i in IDS},
        'files': {**q(3, 2), 'service': 'clamav' if full else None, 'unsure': 4 if full else 0, 'day': 812}, 'pictures': q(2, 1), 'videos': q(0),
        'links': {'partner': full, 'day': 1204, 'blocked': 17},
        'reported': [{'host': 'free-gifts-for-yuhshi-members.example', 'urls': ['https://free-gifts-for-yuhshi-members.example/claim/2026/december?from=chat', 'https://free-gifts-for-yuhshi-members.example/login'], 'people': 3, 'at': AT, 'verdict': None}] if full else [],
        'sites': [{'host': 'prize-wheel.example', 'verdict': 'blocked', 'why': 'Asks for card numbers', 'at': AT, 'ask': None, 'ask_why': None},
                  {'host': 'kumasi-weavers.example', 'verdict': 'blocked', 'why': 'Reported by mistake', 'at': AT, 'ask': 'off', 'ask_why': 'The owner wrote to YuhSupport; the site is a weaving school'},
                  {'host': 'museum-of-everyday-things.example', 'verdict': None, 'why': '', 'at': AT, 'ask': 'trusted', 'ask_why': 'A national museum'}] if full else [],
    }


STATUS = {'at': AT, 'parts': [{'id': 'app', 'state': 'works', 'since': None}, {'id': 'media', 'state': 'trouble', 'since': AT}, {'id': 'calls', 'state': 'not-open', 'since': None}, {'id': 'paying', 'state': 'slow', 'since': AT}, {'id': 'emails', 'state': 'works', 'since': None}],
          'notes': [{'id': 'n1', 'parts': ['paying', 'emails'], 'state': 'slow', 'opened': AT, 'ended': None, 'words': [{'at': AT, 'words': 'Paying by card takes longer than usual. Nobody is charged twice.'}, {'at': AT, 'words': 'It is getting better. Receipts by email still come late.'}]}], 'past': []}

MEETINGS = {'ok': True, 'reasons': [{'id': 'child-safety', 'words': 'A child is at risk'}, {'id': 'harassment', 'words': 'Bullying or harassment'}], 'items': [{'id': 'xch_1', 'status': 'active', 'at': AT, 'people': [{'userId': 'usr_1', 'username': 'amara.ngozi.ada.okafor.eze'}, {'userId': 'usr_2', 'username': 'mariana.quispe'}],
            'turns': [{'by': 0, 'step': 'share', 'words': 'Akwaaba means welcome. We say it at the door.', 'card': None, 'at': AT, 'removed': False, 'has': ['photo', 'sound'], 'read': True}, {'by': 1, 'step': 'try', 'words': None, 'card': 'amazing', 'at': AT, 'removed': False, 'has': [], 'read': False}]}]}
WELCOME = {'ok': True, 'people': [
    {'userId': 'usr_1', 'username': 'amara.ngozi.ada.okafor.eze', 'state': 'asked', 'held': False, 'note': 'I was new once and nobody answered for three days. I would like the first day to feel different for others.', 'country': 'NG', 'languages': ['en', 'ig'], 'askedAt': AT, 'reports': [], 'reason': None},
    {'userId': 'usr_2', 'username': 'mariana.quispe', 'state': 'active', 'held': True, 'note': None, 'country': 'BO', 'languages': ['es'], 'askedAt': AT, 'reports': ['harassment'], 'reason': None},
    {'userId': 'usr_3', 'username': 'jonas.berg', 'state': 'stopped', 'held': False, 'note': None, 'country': 'NO', 'languages': ['no'], 'askedAt': AT, 'reports': [], 'reason': 'Asked two new people for their phone number'}]}
TWINS = {'ok': True, 'twins': [{'id': 't1', 'a_city': 'Douala', 'a_country': 'CM', 'b_city': 'Osaka', 'b_country': 'JP', 'day': '2027-03-06', 'state': 'waiting', 'mine': False, 'past': False}, {'id': 't2', 'a_city': 'San Miguel de Tucumán', 'a_country': 'AR', 'b_city': 'Thiruvananthapuram', 'b_country': 'IN', 'day': '2027-04-10', 'state': 'approved', 'mine': True, 'past': False}]}
CLOSED = {'on': True, 'scope': 'all', 'reason': 'better', 'words': 'Your videos are moving too.', 'startsAt': AT, 'backAt': '2026-12-24T10:00:00.000Z', 'id': 'mnt_1', 'door': 'k' * 24}

TABLES = [{'id': 'reports', 'title': 'What people reported', 'about': 'By the reason they chose. One thing can be reported by several people.', 'lines': [{'name': 'Scam or asking for money', 'n': 1284}, {'name': 'Harassment or bullying', 'n': 310}, {'name': 'Someone may hurt themselves', 'n': None}, {'name': 'Threats or violence', 'n': None}]},
          {'id': 'videos', 'title': 'Videos taken down', 'about': 'By the rule they broke, whether our own checks or a report found them.', 'lines': [{'name': 'No scams', 'n': 96}], 'total': 96},
          {'id': 'copyright', 'title': 'Copyright and trademark notices', 'about': 'Sent by the people who own the work or the mark.', 'lines': []}]
REPORT = {'half': '2027-1', 'by': '2027-08-30', 'words': 'Most reports were about scams. We now hold back links in first messages from new accounts.', 'why': '', 'state': 'draft', 'at': AT, 'shownAt': None, 'changedAt': None, 'figures': {'reports': {'scam': 1284}}, 'tables': TABLES, 'mine': False}


def reports(state):
    mine = {'transparency': {}, 'transparency-wrong': {'words': '', 'figures': {}}, 'transparency-review': {'state': 'review'}, 'transparency-again': {'shownAt': AT, 'why': 'We added a line about appeals.'}}
    return {'ok': True, 'now': {'half': '2027-2', 'by': '2028-03-01'}, 'items': [{**REPORT, **mine[state]}] if state in mine else [], 'steps': [{'half': '2027-1', 'did': 'return', 'note': 'Say what changed for people.', 'by': 'amara.ngozi.ada.okafor.eze', 'at': AT}]}

EXB = 'exb_01JDX4Q2M8N5P6R7S8T9V0W1Y2'
ABOUT_SHOW = 'Three makers on the paths their grandmothers walked, drawn, carved and woven. Each work was made close to the well it shows.'
SHOW = {'id': EXB, 'at': AT, 'waiting': True, 'changed': False, 'title': 'The way to the well', 'about': ABOUT_SHOW, 'opens': '2027-01-10', 'closes': '2027-03-04', 'onSite': True, 'owner': 'amara.ngozi.ada.okafor.eze', 'canAct': True, 'reports': [], 'works': [
    {'id': 'pfp_1', 'title': 'Clay path in the first rain', 'part': 'Painted by hand', 'about': '', 'label': 'Look at the left edge: the line is a rope, not a snake.', 'by': 'amara.ngozi.ada.okafor.eze', 'pictures': ['pho_1']},
    {'id': 'pfp_2', 'title': 'Carved gourd with the names of nine wells', 'part': '', 'about': 'I cut it over two dry seasons.', 'label': '', 'by': 'yaw.mensah', 'pictures': ['pho_2', 'pho_3']}]}


def shows(state):
    mine = {'exhibitions': {}, 'exhibitions-reason': {}, 'exhibitions-reported': {'waiting': False, 'reports': [{'reason': 'scam', 'note': 'The gourd is my uncle’s.'}]}, 'exhibitions-own': {'canAct': False, 'changed': True}}
    return {'ok': True, 'items': [{**SHOW, **mine[state]}] if state in mine else [], 'steps': [{'did': 'return', 'title': 'Bread at six', 'reason': 'unclear', 'by': 'esi.owusu', 'at': AT}]}


def maintenance(state):
    return {'ok': True, 'now': CLOSED if state == 'maintenance-closed' else None, 'running': {'calls': 2 if state != 'maintenance-closed' else 0, 'paying': 0}, 'trouble': ['media'] if state == 'maintenance-closed' else [],
            'log': [{'did': 'opened', 'at': AT, 'by': 'kofi.asante', 'note': None}, {'did': 'closed', 'at': AT, 'by': 'kofi.asante', 'note': 'Stronger servers'}]}


problems = {}
with sync_playwright() as p:
    browser = getattr(p, os.environ.get('L20_BROWSER', 'chromium')).launch()
    for width, scheme, d, zoom in [(360, 'light', 'ltr', 1), (390, 'dark', 'rtl', 1), (768, 'light', 'ltr', 1), (1280, 'dark', 'ltr', 1), (360, 'light', 'ltr', 2)]:
        for state in (os.environ['ONLY'].split(',') if os.environ.get('ONLY') else ('full', 'new', 'error', 'stop', 'status', 'status-wrong', 'meetings', 'meetings-report', 'meetings-empty', 'welcome', 'welcome-why', 'welcome-empty', 'twins', 'twins-wrong', 'twins-empty', 'twins-day', 'twins-months', 'twins-years', 'maintenance', 'maintenance-wrong', 'maintenance-later', 'maintenance-closed', 'exhibitions', 'exhibitions-none', 'exhibitions-reason', 'exhibitions-reported', 'exhibitions-own', 'transparency', 'transparency-none', 'transparency-wrong', 'transparency-review', 'transparency-again')):
            ctx = browser.new_context(viewport={'width': width // zoom, 'height': 900 // zoom}, device_scale_factor=zoom, color_scheme=scheme, reduced_motion='reduce')
            page = ctx.new_page()
            found = []
            page.on('pageerror', lambda e: found.append(str(e)))

            def handle(route, request, state=state):
                url = request.url
                if 'whoami' in url:
                    data = {'ok': True, 'signedIn': True, 'staff': True, 'passkey': True, 'roles': ['safety', 'connections', 'content', 'maintenance']}
                elif '/internal/v1/maintenance' in url:
                    data = maintenance(state)
                elif '/internal/v1/exhibitions/pictures/' in url:
                    return route.fulfill(status=200, content_type='image/svg+xml', body='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480"><rect width="640" height="480" fill="#0F766E"/></svg>')
                elif '/internal/v1/exhibitions' in url:
                    data = shows(state)
                elif '/internal/v1/transparency' in url:
                    data = reports(state)
                elif '/internal/v1/status' in url:
                    data = {'ok': False, 'code': 'invalid', 'message': 'Choose what it is about.', 'field': 'parts'} if request.method == 'POST' else {'ok': True, 'status': STATUS}
                elif '/internal/v1/first-meetings' in url:
                    data = {**MEETINGS, 'items': [] if state == 'meetings-empty' else MEETINGS['items']}
                elif '/internal/v1/welcome-circle' in url:
                    data = {**WELCOME, 'people': [] if state == 'welcome-empty' else WELCOME['people']}
                elif '/internal/v1/twin-days' in url:
                    data = {'ok': False, 'code': 'invalid', 'message': 'Choose the second city’s country, a different one.', 'field': 'bCountry'} if request.method == 'POST' else {**TWINS, 'twins': [] if state == 'twins-empty' else TWINS['twins']}
                elif '/internal/v1/yuhcheck' in url:
                    data = {'ok': False, 'code': 'unavailable', 'message': 'Can’t reach YuhShi just now. Try again.'} if state == 'error' else desk(state)
                else:
                    data = {'ok': True, 'items': [], 'videos': [], 'connectors': [], 'waiting': []}
                route.fulfill(status=503 if data['ok'] is False else 200, content_type='application/json', body=json.dumps(data))

            page.route('**/internal/v1/**', handle)
            page.goto(BASE)
            page.get_by_role('tab', name='Status page' if state.startswith('status') else 'YuhCheck').click()
            if state.startswith('status'):
                page.get_by_text('Write a note').wait_for()
                if state == 'status-wrong':
                    page.get_by_role('button', name='Show it to everyone').click()
                    page.get_by_text('Choose what it is about.').wait_for()
            elif state.startswith('meetings'):
                page.get_by_role('tab', name='First meetings').click()
                page.get_by_text('Everything is read.' if state == 'meetings-empty' else 'Nothing wrong').first.wait_for()
                if state == 'meetings-report':
                    page.get_by_role('button', name='Report…').click()
                    page.get_by_role('button', name='Send the report').click()
                    page.get_by_role('alert').get_by_text('Choose who it is about.').wait_for()
            elif state.startswith('exhibitions'):
                page.get_by_role('tab', name='Exhibitions').click()
                page.get_by_text('Read each one before').wait_for()
                if state == 'exhibitions-reason':
                    page.get_by_role('button', name='Something to change').click()
                    page.get_by_role('button', name='Send back').click()
                    page.get_by_role('alert').get_by_text('Choose the reason.').wait_for()
            elif state.startswith('transparency'):
                page.get_by_role('tab', name='Transparency reports').click()
                page.get_by_text('Counting now').wait_for()
                if state != 'transparency-none':
                    page.get_by_text('The figures, as people read them').click()
                if state == 'transparency-wrong':
                    page.get_by_role('button', name='Send for approval').click()
                    page.get_by_role('alert').get_by_text('Put this right').wait_for()
                if state == 'transparency-review':
                    page.get_by_role('button', name='Send back').click()
                    page.get_by_role('alert').get_by_text('Say what to change.').wait_for()
            elif state.startswith('maintenance'):
                page.get_by_role('tab', name='Maintenance').click()
                page.get_by_text('What was done').wait_for()
                if state == 'maintenance-closed':
                    page.get_by_role('button', name='Open YuhShi now').click()
                    page.get_by_text('isn’t working yet').wait_for()
                else:
                    # Said before anyone tries: closing now would cut calls short.
                    page.get_by_text('People are in calls or lives right now.').wait_for()
                if state == 'maintenance-later':
                    page.get_by_label('At a time, and people are told ahead').check()
                    page.get_by_role('button', name='Back about').click()
                    page.get_by_role('button', name='Next month').click()
                    page.locator('.day-cells button:not(:disabled)').first.click()
                    page.get_by_label('Back about, time').wait_for()
                if state in ('maintenance-wrong', 'maintenance-later'):
                    page.get_by_role('button', name='Plan it' if state == 'maintenance-later' else 'Close YuhShi now').click()
                    page.get_by_role('alert').get_by_text('Put this right').wait_for()
                    page.get_by_role('button', name='Go there').first.click()
                    assert page.evaluate("document.activeElement.tagName") == 'SELECT', 'Go there does not lead to the box'
            elif state.startswith('twins'):
                page.get_by_role('tab', name='City twin days').click()
                page.get_by_text('No city twin days yet.' if state == 'twins-empty' else 'Douala and Osaka').first.wait_for()
                if state in ('twins-day', 'twins-months', 'twins-years'):
                    page.locator('.day-field').click()
                    if state == 'twins-day':  # a year and a month in two taps each, a day, and the same again to look at
                        page.get_by_role('button', name='Choose a year').click()
                        page.get_by_role('button', name='2028', exact=True).click()
                        page.get_by_role('button', name='Choose a month').click()
                        page.get_by_role('button', name='February 2028').click()
                        page.get_by_role('button', name='29 February 2028').click()
                        page.locator('.day-field').click()
                        page.keyboard.press('ArrowUp')
                        assert '22 February 2028' in page.evaluate("document.activeElement.getAttribute('aria-label')"), 'the arrows do not move in the calendar'
                    else:
                        page.get_by_role('button', name='Choose a month' if state == 'twins-months' else 'Choose a year').click()
                if state == 'twins-wrong':
                    page.get_by_role('button', name='Make it').click()
                    page.get_by_text('a different one').wait_for()
            elif state.startswith('welcome'):
                page.get_by_role('tab', name='Welcome circle').click()
                page.get_by_text('Nobody has asked yet.' if state == 'welcome-empty' else 'Asks to join').first.wait_for()
                if state == 'welcome-why':
                    page.get_by_role('button', name='Decline…').click()
                    page.get_by_role('button', name='Decline', exact=True).click()
                    page.get_by_text('Say why.').wait_for()
            else:
                page.get_by_role('alert').first.wait_for() if state == 'error' else page.get_by_text('Blocked and trusted sites').wait_for()
            if d == 'rtl':
                page.evaluate("document.documentElement.dir = 'rtl'")
            if state == 'stop':  # a block without a reason
                page.get_by_role('button', name='Block it').first.click()
                page.locator('p.error').wait_for()
            page.wait_for_timeout(200)
            name = f'yuhcheck-{state}-{width}-{scheme}-{d}-x{zoom}'
            found += page.evaluate(CHECK)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            if found:
                problems[name] = found
            ctx.close()
print(json.dumps(problems, indent=1, ensure_ascii=False))
sys.exit(1 if problems else 0)
