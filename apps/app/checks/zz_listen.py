"""Video that follows the connection (registers/video.v1.json stream; rule "video-stream"), in a real browser: the first video
starts from its file, the next ones from their sizes, Listen only fetches the sound and nothing else and carries on from the
same moment, and a list that breaks goes back to the file.

    python3 apps/app/checks/stream.py [out-dir]        STREAM_ENGINE=chromium|firefox
"""
import json
import os
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/l20-stream'
sys.argv = [sys.argv[0], OUT]
os.makedirs(OUT, exist_ok=True)
src = open(os.path.join(HERE, 'l20.py')).read()
L20 = {'__name__': 'l20', '__file__': os.path.join(HERE, 'l20.py')}
exec(compile(src[:src.index('\nrun()\n')], 'l20.py', 'exec'), L20)

# The sample's sizes. Test browsers have no H.264, so the sample is VP9 with Opus; the list says so.
VP9 = 'vp09.00.10.08,opus'
MASTER = '#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n' + ''.join(f'#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="{s}",NAME="Sound",DEFAULT=YES,AUTOSELECT=YES,CHANNELS="2",URI="{s}.m3u8"\n' for s in ('full', 'listen')) + \
    f'#EXT-X-STREAM-INF:BANDWIDTH=180000,RESOLUTION=360x640,CODECS="{VP9}",AUDIO="listen"\n360p.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=240x426,CODECS="{VP9}",AUDIO="listen"\n240p.m3u8\n'
bad = []


def ok(what, good):
    print('ok   ' if good else 'WRONG', what, flush=True)
    if not good:
        bad.append(what)


class With:
    """The sample server's answer, with every video's sizes made."""
    def __init__(self, route):
        self.route, self.request = route, route.request

    def fulfill(self, **how):
        try:
            d = json.loads(how.get('body') or '')
            for i in d['set']['items']:
                i['stream'] = {'listenBytes': 410000}
            how['body'] = json.dumps(d)
        except (ValueError, KeyError, TypeError):
            pass
        return self.route.fulfill(**how)

    def __getattr__(self, name):
        return getattr(self.route, name)


def open_page(browser, base, asked, width=360, breaks=lambda file: False, lang='en', scheme='light', zoom=1):
    ctx = browser.new_context(viewport={'width': width // zoom, 'height': 800 // zoom}, device_scale_factor=zoom, color_scheme=scheme, has_touch=width < 1024, reduced_motion='reduce')
    page = ctx.new_page()
    page.on('pageerror', lambda e: bad.append(f'page error: {e}') or print('page error', e))
    api = L20['FakeApi'](signed_in=True)
    api.setup = None
    page.route('**/v1/**', lambda r: api.handle(With(r)))

    def stream(route):
        file = route.request.url.split('/stream/')[1].split('?')[0]
        asked.append((route.request.url.split('/videos/')[1].split('/')[0], file))
        if breaks(file):
            return route.fulfill(status=500, body='')
        if file == 'video.m3u8':
            return route.fulfill(status=200, content_type='application/vnd.apple.mpegurl', body=MASTER)
        return L20['video_answer'](route, f'stream/{file}', 'application/vnd.apple.mpegurl' if file.endswith('.m3u8') else 'video/mp4')

    def whole(route):
        asked.append((route.request.url.split('/videos/')[1].split('/')[0], 'file'))
        return L20['video_answer'](route, 'glint.webm', 'video/webm')

    page.route('**/v1/videos/*/stream/**', stream)
    page.route('**/v1/videos/*/file*', whole)
    page.add_init_script(f"localStorage.setItem('yuh_lang', '{lang}'); localStorage.setItem('yuh_country', 'NG'); localStorage.setItem('yuh_prefs', JSON.stringify({{ gestureGuideSeen: true, discoverSide: 'glints', autoNext: false, videoQuality: 'high' }}));")
    page.add_init_script("if (window.MediaSource) { const was = MediaSource.isTypeSupported.bind(MediaSource); MediaSource.isTypeSupported = (t) => /avc1\\.4d401f,mp4a/.test(t) || was(t); }")
    page.goto(base + '/discover')
    page.get_by_test_id('video-more').first.wait_for()
    return ctx, page


NOW = "(id) => { const v = document.querySelector(`[data-testid=\"video-player-${id}\"] video, video[data-testid=\"video-player-${id}\"]`); return v ? { t: v.currentTime, blob: v.src.startsWith('blob:'), paused: v.paused, w: v.videoWidth } : null; }"
# The video on the stage; the ones waiting beside it (rule "instant-video") have a player of their own in the page too.
SHOWN = "() => { const v = document.querySelector('[data-testid^=\"watch-vid_\"]'); return v && v.getAttribute('data-testid').slice(6); }"


def plays(page, vid, after=0.3, blob=None):
    try:
        page.wait_for_function(f"([id, after, blob]) => {{ const s = ({NOW})(id); return s && s.t > after && (blob === null || s.blob === blob); }}", arg=[vid, after, blob], timeout=12000)
        return True
    except Exception:
        print('   ', page.evaluate(NOW, vid))
        return False


def main():
    httpd = L20['serve']()
    base = f'http://127.0.0.1:{httpd.server_address[1]}'
    with sync_playwright() as p:
        browser = p.firefox.launch(firefox_user_prefs={'media.autoplay.default': 0}) if os.environ.get('STREAM_ENGINE') == 'firefox' else p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
        for n in range(3):
            asked = []
            ctx, page = open_page(browser, base, asked)
            page.evaluate("""() => { window.__log=[]; const t0=performance.now(); const L=(m)=>window.__log.push(Math.round(performance.now()-t0)+' '+m); window.L=L;
              const n=(v)=>{const h=v.closest&&v.closest('[data-testid^="video-player-"]');return (h?h.dataset.testid.slice(13):'?')+(v.src.startsWith('blob')?' blob':v.src?' file':' none')};
              for (const e of ['error','pause','playing','emptied','loadeddata','ended','stalled','waiting']) document.addEventListener(e,(x)=>x.target.tagName==='VIDEO'&&L('event '+e+' '+n(x.target)+' t'+x.target.currentTime.toFixed(2)+(x.target.error?' ERR '+x.target.error.code+' '+x.target.error.message:'')),true); }""")
            one = page.evaluate(SHOWN)
            plays(page, one)
            page.wait_for_timeout(800)
            page.keyboard.press('ArrowDown')
            page.wait_for_function(f"(was) => {{ const id = ({SHOWN})(); return id && id !== was; }}", arg=one)
            two = page.evaluate(SHOWN)
            print('two plays', plays(page, two, blob=True))
            page.get_by_test_id('video-more').first.click()
            page.get_by_test_id('video-listen').wait_for()
            page.wait_for_timeout(400)
            page.evaluate("L('LISTEN')"); del asked[:]
            page.get_by_test_id('video-listen').click()
            page.wait_for_timeout(3000)
            page.evaluate("L('WATCH')")
            if page.get_by_test_id('video-listening').count():
                page.get_by_test_id('video-listening').click()
            page.wait_for_timeout(2500)
            print('=====', n, two, page.evaluate(NOW, two), [a for a in asked if a[0] == two])
            print('\n'.join(page.evaluate('window.__log')[-46:]), flush=True)
            ctx.close()
    httpd.shutdown()


main()
