"""The picture a YuhPub sends to other platforms (registers/live-elsewhere.v1.json), drawn in a real browser.

Runs the built app (apps/app/dist, made with EXPO_PUBLIC_PREVIEW=1), opens /live-out as the recorder does, tall and wide,
gives it people whose pictures are plain colours, and reads the pixels: only the people named in the room's note are
ever drawn, nobody before the note, nobody once it says closing, and the closing ends the recording by itself.
Usage: python3 apps/app/checks/live_out.py [folder for pictures]
"""
import base64
import os
import sys
import types
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'apps/app/checks'))
l20 = types.ModuleType('l20_parts')
l20.__file__ = str(ROOT / 'apps/app/checks/l20.py')
exec(compile(Path(l20.__file__).read_text().split('\ndef run():')[0], l20.__file__, 'exec'), l20.__dict__)
OUT = sys.argv[1] if len(sys.argv) > 1 else None

# Plain colours: red the host's camera, green the host's screen, blue a guest.
PEOPLE = """([w, h]) => { const c = (col, w, h) => { const x = document.createElement('canvas'); x.width = w; x.height = h; const g = x.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, w, h); return { image: x, width: w, height: h } };
  window.P = (screen) => __yuhshiLiveOut.people([{ id: 'host', camera: c('#ff0000', w, h), screen: screen ? c('#00ff00', 1280, 800) : null }, { id: 'guest', camera: c('#0000ff', 720, 1280), screen: null }]); P(false); }"""
SHARES = """() => { const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i+1] < 60 && d[i+2] < 60) r++; if (d[i+1] > 200 && d[i] < 60 && d[i+2] < 60) g++; if (d[i+2] > 200 && d[i] < 60 && d[i+1] < 60) b++; } const n = d.length / 4; return { w: c.width, h: c.height, red: r / n, green: g / n, blue: b / n } }"""


def main():
    problems = []
    httpd = l20.serve()
    base = f'http://127.0.0.1:{httpd.server_address[1]}/live-out'
    want = lambda ok, words: None if ok else problems.append(words)
    with sync_playwright() as p:
        b = p.chromium.launch()
        for shape, w, h in (('tall', 720, 1280), ('wide', 1280, 720)):
            page = b.new_page(viewport={'width': w, 'height': h})
            said = []
            page.on('console', lambda m: said.append(m.text))
            page.on('pageerror', lambda e: problems.append(f'{shape}: {e}'))
            page.goto(f'{base}?layout={shape}')
            page.wait_for_function('() => window.__yuhshiLiveOut && document.querySelector("canvas")')

            def look(name, note=None):
                if note:
                    page.evaluate('(n) => __yuhshiLiveOut.note(n)', {'username': 'ama.mensah', 'countries': ['GH', 'BR'], **note})
                page.wait_for_timeout(700)
                s = page.evaluate(SHARES)
                if OUT:
                    os.makedirs(OUT, exist_ok=True)
                    url = page.evaluate('() => document.querySelector("canvas").toDataURL("image/png")')
                    Path(OUT, f'{shape}-{name}.png').write_bytes(base64.b64decode(url.split(',')[1]))
                return s

            page.evaluate(PEOPLE, [720, 1280])
            s = look('nobody')
            want((s['w'], s['h']) == (w, h), f'{shape}: the picture is {s["w"]}x{s["h"]}')
            want(s['red'] + s['blue'] == 0, f'{shape}: someone was drawn before the room said who may be seen')
            s = look('host', {'shown': ['host']})
            want(s['red'] > (0.9 if shape == 'tall' else 0.28), f'{shape}: the host is not drawn ({s["red"]:.2f})')
            want(s['blue'] == 0, f'{shape}: a guest who did not say yes was drawn')
            s = look('guest', {'shown': ['host', 'guest']})
            want(0.02 < s['blue'] < 0.12, f'{shape}: the guest is not drawn beside the host ({s["blue"]:.3f})')
            page.evaluate('() => P(true)')
            s = look('screen', {'shown': ['host']})
            want(s['green'] > 0.2 and 0.02 < s['red'] < 0.12, f'{shape}: the shared screen with the host beside it is not drawn')
            s = look('closing', {'shown': [], 'closing': True})
            want(s['red'] + s['green'] + s['blue'] < 0.001, f'{shape}: someone is still drawn in the closing')
            page.wait_for_timeout(1400)
            look('closed')
            page.wait_for_timeout(1500)
            want(said.count('END_RECORDING') == 1, f'{shape}: the closing does not end the recording ({said})')
            page.close()
        b.close()
    httpd.shutdown()
    print('\n'.join(problems) if problems else 'The outside picture is right: tall and wide.')
    sys.exit(1 if problems else 0)


main()
