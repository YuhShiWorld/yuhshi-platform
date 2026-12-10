"""YuhShi Giving: gift art generator (approved 2026-12-01; Master Blueprint L25).

Run from the repo root: python3 scripts/giving/gifts.py [out-dir]
CI reruns it and fails if any committed SVG differs. Changing the art needs the owner's approval.

Every gift is drawn only from YuhShi's own visual vocabulary (wings, heads,
orbits, sparks, passport stamps, globes) in the locked brand colours. The locked
logo is never redrawn: wings here are a separate, simpler leaf-wing shape.
Look: glossy 3D (owner, 2026-12-01): radial gradients, white gloss spots, soft shadow.
No lighting filters: they flood large shapes with white in some phone browsers.
Outputs per gift: animated light and dark SVGs (3 s gift moment, still under
prefers-reduced-motion), still light and dark SVGs, and Lite stills (two-stop
gradients only, no glaze, gloss spots or shadow, for 1 GB phones).
"""
import json, math, os, re

import sys

# Output folder: first argument, or the committed assets in packages/gifts.
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "..", "packages", "gifts", "assets", "art")

INDIGO, TEAL, CORAL, AMBER, BLUE, DEEP, VIOLET = "#5141D7", "#20C6B2", "#FF705E", "#F5B942", "#4389F5", "#25283A", "#7860E8"
SIX = [INDIGO, TEAL, CORAL, AMBER, BLUE, VIOLET]

def theme(dark):
    return {
        "indigo": "#8577FF" if dark else INDIGO,  # dark-mode brand fill (logo rule)
        "ink": "#F7F8FC" if dark else DEEP,
        "space": "#272A3B" if dark else DEEP,      # Rare Worlds backdrop
        "soft": "#36394B" if dark else "#E9ECF4",
    }

def f(x):
    return ("%.1f" % x).rstrip("0").rstrip(".")

def wing(x, y, ang, s, col, op=1):
    # leaf-wing: rounded, flat, not the logo's wing
    return (f'<path transform="translate({f(x)} {f(y)}) rotate({f(ang)}) scale({f(s)})" '
            f'd="M0 0C4-11 15-19 24-18C21-8 12-1 0 0Z" fill="{col}"' + (f' opacity="{op}"' if op != 1 else '') + '/>')

def shine(x, y, r, op=.85):
    return (f'<ellipse cx="{f(x - r*.32)}" cy="{f(y - r*.38)}" rx="{f(r*.42)}" ry="{f(r*.26)}" '
            f'transform="rotate(-30 {f(x - r*.32)} {f(y - r*.38)})" fill="#fff" opacity="{op}"/>')

def head(x, y, r, col):
    return f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(r)}" fill="{col}"/>' + shine(x, y, r)

def spark(x, y, r, col):
    k = 0.22
    pts = f"M{f(x)} {f(y-r)}Q{f(x+r*k)} {f(y-r*k)} {f(x+r)} {f(y)}Q{f(x+r*k)} {f(y+r*k)} {f(x)} {f(y+r)}Q{f(x-r*k)} {f(y+r*k)} {f(x-r)} {f(y)}Q{f(x-r*k)} {f(y-r*k)} {f(x)} {f(y-r)}Z"
    return f'<path d="{pts}" fill="{col}"/>'

def heart(x, y, s, col, extra=""):
    return (f'<path transform="translate({f(x)} {f(y)}) scale({f(s)})" '
            f'd="M0 9C-12 1-14-7-8-11C-4-13 0-10 0-7C0-10 4-13 8-11C14-7 12 1 0 9Z" fill="{col}"{extra}/>')

def ring(cx, cy, rx, ry, col, w, rot=0, dash=None, op=1):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    o = f' opacity="{op}"' if op != 1 else ""
    return (f'<ellipse cx="{f(cx)}" cy="{f(cy)}" rx="{f(rx)}" ry="{f(ry)}" transform="rotate({f(rot)} {f(cx)} {f(cy)})" '
            f'fill="none" stroke="{col}" stroke-width="{f(w)}" stroke-linecap="round"{d}{o}/>')

FUSION = ('<linearGradient id="fu" x1="0" y1="1" x2="1" y2="0">'
          f'<stop offset="0" stop-color="{INDIGO}"/><stop offset=".5" stop-color="{VIOLET}"/><stop offset="1" stop-color="{TEAL}"/></linearGradient>')

# ---------- the 22 gifts and Thanks ----------
def g_thanks(t):
    return [head(60, 48, 13, CORAL),
            f'<path d="M36 74C46 84 74 84 84 74" fill="none" stroke="{t["ink"]}" stroke-width="5" stroke-linecap="round"/>',
            wing(56, 64, -165, 0.95, CORAL, .8), wing(64, 64, -15, 0.95, CORAL, .8)]

def g_wingspark(t):
    return [wing(34, 84, -35, 1.9, AMBER), spark(80, 34, 12, t["indigo"]), spark(80, 34, 5, AMBER), spark(94, 52, 4, AMBER)]

def g_wishbridge(t):
    return [f'<path class="t" d="M26 82Q60 14 94 82" fill="none" stroke="{AMBER}" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 9"/>',
            f'<rect x="14" y="80" width="24" height="16" rx="5" fill="none" stroke="{t["indigo"]}" stroke-width="3"/>',
            f'<rect x="82" y="80" width="24" height="16" rx="5" fill="none" stroke="{t["indigo"]}" stroke-width="3"/>',
            spark(60, 46, 12, AMBER), spark(60, 46, 4, t["indigo"])]

def g_orbitwink(t):
    return [ring(60, 62, 40, 18, t["indigo"], 4, -18),
            spark(26, 72, 12, AMBER), spark(94, 51, 9, AMBER),
            f'<path d="M89 51h10" stroke="{t["indigo"]}" stroke-width="2.5" stroke-linecap="round"/>']

def g_dawnorbit(t):
    return [f'<clipPath id="hz"><rect x="0" y="0" width="120" height="78"/></clipPath>',
            f'<circle cx="60" cy="78" r="30" fill="{AMBER}" clip-path="url(#hz)"/>',
            ring(60, 78, 46, 14, AMBER, 3, 0, None, .6),
            wing(60, 80, -150, 1.4, t["indigo"]), wing(60, 80, -90, 1.4, t["indigo"], .85), wing(60, 80, -30, 1.4, t["indigo"]),
            f'<path d="M18 92h84" stroke="{t["ink"]}" stroke-width="4" stroke-linecap="round" opacity=".35"/>']

def g_kinlean(t):
    return [wing(60, 88, -158, 1.6, TEAL), wing(60, 88, -22, 1.6, TEAL),
            head(46, 52, 14, CORAL), head(76, 48, 12, CORAL)]

def g_wingwreath(t):
    out = []
    for i in range(10):
        a = i * 36
        x, y = 60 + 36 * math.cos(math.radians(a)), 60 + 36 * math.sin(math.radians(a))
        out.append(wing(x, y, a + 127, 0.85, CORAL if i % 2 else TEAL))
    out.append(heart(60, 60, 1.9, TEAL)); out.append(shine(54, 56, 12, .5))
    return out

def g_heartripple(t):
    return [ring(60, 60, 30, 30, TEAL, 4, 0, "30 18", .9), ring(60, 60, 44, 44, TEAL, 3, 20, "22 24", .55),
            heart(60, 60, 2.1, CORAL), shine(53, 55, 13, .5)]

def g_kinstellation(t):
    pts = [(60, 26), (34, 46), (86, 46), (24, 76), (60, 64), (96, 76), (44, 96), (76, 96)]
    lines = "".join(f'M{pts[a][0]} {pts[a][1]}L{pts[b][0]} {pts[b][1]}' for a, b in [(0,1),(0,2),(1,3),(2,5),(1,4),(2,4),(4,6),(4,7)])
    out = [f'<path d="{lines}" stroke="{t["ink"]}" stroke-width="2" opacity=".35"/>']
    for i, (x, y) in enumerate(pts):
        out.append(head(x, y, 9 if i == 4 else 6, CORAL if i in (0, 4, 6) else TEAL))
    return out

def g_fusorbit(t):
    return [f'<circle cx="60" cy="60" r="38" fill="url(#fu)"/>',
            f'<path d="M34 54C44 38 70 38 78 52M42 72C54 84 76 80 86 66" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".55"/>',
            ring(60, 60, 50, 16, t["indigo"], 3, -25, None, .7), spark(98, 44, 5, TEAL), shine(60, 60, 38, .5)]

def g_spectrawing(t):
    return [wing(60, 82, -168, 1.75, t["indigo"]), wing(60, 82, -90, 1.85, VIOLET), wing(60, 82, -12, 1.75, TEAL),
            head(60, 84, 7, CORAL)]

def g_orbiswave(t):
    w = "".join(f'<path d="M{f(14+i*16)} 96q8 {-8 if i%2==0 else 8} 16 0" fill="none" stroke="{SIX[i]}" stroke-width="7" stroke-linecap="round"/>' for i in range(6))
    return [f'<circle cx="60" cy="50" r="32" fill="{BLUE}"/>',
            f'<path d="M60 18v64M28 50h64M60 18c-17 17-17 47 0 64M60 18c17 17 17 47 0 64" fill="none" stroke="#fff" stroke-width="2.5" opacity=".7"/>',
            shine(60, 50, 32, .45), w]

def g_wingbloom(t):
    out = [wing(60, 60, i * 60 - 90, 1.35, SIX[i]) for i in range(6)]
    out.append(head(60, 60, 9, CORAL if not t["dark"] else "#FF8A7A"))
    return out

def g_wingstep(t):
    bars = "".join(f'<rect x="{18+i*14}" y="{86-i*12}" width="10" height="{14+i*12}" rx="4" fill="{BLUE}" opacity="{.45+i*.15}"/>' for i in range(4))
    return [bars, wing(62, 62, -48, 1.55, t["indigo"])]

def g_ringburst(t):
    rays = "".join(f'<path d="M{f(60+30*math.cos(math.radians(a)))} {f(60+30*math.sin(math.radians(a)))}L{f(60+48*math.cos(math.radians(a)))} {f(60+48*math.sin(math.radians(a)))}" stroke="{AMBER if i%2 else BLUE}" stroke-width="5" stroke-linecap="round"/>' for i, a in enumerate(range(-150, 31, 30)))
    return [f'<path d="M84 74A28 28 0 1 1 72 34" fill="none" stroke="{t["indigo"]}" stroke-width="8" stroke-linecap="round"/>', rays, spark(60, 60, 10, AMBER)]

def g_orbitlift(t):
    return [ring(56, 70, 40, 16, t["indigo"], 3, -20, "2 7"),
            f'<path class="t" d="M22 92C40 84 64 62 82 34" fill="none" stroke="{BLUE}" stroke-width="7" stroke-linecap="round" opacity=".55"/>',
            wing(86, 30, 150, 0.9, BLUE), wing(86, 30, 70, 0.9, BLUE), head(86, 30, 11, CORAL)]

def g_everhorizon(t):
    return [f'<clipPath id="sk"><circle cx="60" cy="60" r="44"/></clipPath>',
            f'<g clip-path="url(#sk)"><rect width="120" height="120" fill="{t["indigo"]}"/>'
            f'<rect y="72" width="120" height="48" fill="{AMBER}" opacity=".25"/>'
            f'<circle cx="60" cy="72" r="13" fill="{AMBER}"/></g>',
            f'<path d="M6 72H114" stroke="{AMBER}" stroke-width="5" stroke-linecap="round"/>',
            spark(36, 40, 4, "#fff"), spark(86, 34, 3, "#fff"), shine(60, 60, 44, .28)]

def g_worldlet(t):
    bands = "".join(f'<rect x="20" y="{f(28+i*11)}" width="80" height="11" fill="{SIX[i]}"/>' for i in range(6))
    return [f'<circle cx="60" cy="60" r="52" fill="{t["space"]}"/>',
            f'<clipPath id="wl"><circle cx="60" cy="58" r="28"/></clipPath><g clip-path="url(#wl)">{bands}</g>',
            ring(60, 58, 40, 10, "#fff", 2, -12, None, .5),
            wing(40, 92, -60, .7, TEAL), wing(80, 92, -120, .7, AMBER), spark(30, 34, 3, "#fff"), spark(92, 30, 4, "#fff"),
            shine(60, 58, 28, .45), shine(60, 60, 52, .14)]

def g_wingalaxy(t):
    out = [f'<circle cx="60" cy="60" r="54" fill="{t["space"]}"/>']
    n = 15
    for i in range(n):
        th = 2 * math.pi * i / n
        x = 16 * math.sin(th) ** 3
        y = -(13 * math.cos(th) - 5 * math.cos(2 * th) - 2 * math.cos(3 * th) - math.cos(4 * th))
        out.append(wing(60 + x * 2.3, 56 + y * 2.3, math.degrees(th) + 200, .62, SIX[i % 6]))
    out.append(head(60, 58, 7, CORAL))
    out.append(shine(60, 60, 54, .12))
    return out

# ---------- Treasures (owner, 2026-12-08: "new Treasures collection: Stargleam, Heartglow, Wingmedal, Gemspire") ----------
def star(cx, cy, ro, ri, col, rot=-90):
    pts = []
    for i in range(10):
        r = ro if i % 2 == 0 else ri
        a = math.radians(rot + i * 36)
        pts.append(f"{f(cx + r * math.cos(a))} {f(cy + r * math.sin(a))}")
    return f'<path d="M{"L".join(pts)}Z" fill="{col}" stroke="{col}" stroke-width="6" stroke-linejoin="round"/>'

def g_stargleam(t):
    return [star(56, 64, 34, 15, AMBER), shine(56, 62, 22, .55),
            spark(94, 28, 10, VIOLET), spark(94, 28, 4, "#fff"), spark(24, 30, 5, VIOLET), spark(100, 82, 4, AMBER)]

def g_heartglow(t):
    rays = "".join(f'<path d="M{f(60+38*math.cos(math.radians(a)))} {f(60+38*math.sin(math.radians(a)))}L{f(60+48*math.cos(math.radians(a)))} {f(60+48*math.sin(math.radians(a)))}" stroke="{AMBER}" stroke-width="5" stroke-linecap="round" opacity=".9"/>' for a in range(-90, 270, 45))
    return [ring(60, 61, 31, 31, AMBER, 3, 0, "6 8", .7), rays,
            heart(60, 62, 2.3, CORAL), shine(52, 55, 14, .55)]

def g_wingmedal(t):
    return [f'<path d="M44 14L58 50L48 54L34 18Z" fill="{t["indigo"]}"/>', f'<path d="M76 14L62 50L72 54L86 18Z" fill="{VIOLET}"/>',
            f'<circle cx="60" cy="74" r="30" fill="{AMBER}"/>', ring(60, 74, 23, 23, "#fff", 2.5, 0, None, .55),
            wing(46, 86, -40, 1.25, t["indigo"]), spark(78, 62, 5, "#fff"), shine(60, 74, 30, .5)]

def g_gemspire(t):
    return [f'<path d="M60 12L88 50L60 106L32 50Z" fill="{VIOLET}"/>',
            f'<path d="M60 12L74 50L60 106Z" fill="{TEAL}" opacity=".85"/>',
            f'<path d="M32 50H88L60 12Z" fill="{t["indigo"]}" opacity=".55"/>',
            f'<path d="M46 50L60 12L74 50" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" opacity=".55"/>',
            spark(60, 12, 9, AMBER), spark(92, 72, 5, AMBER), spark(26, 80, 4, TEAL), shine(52, 46, 18, .5)]

GIFTS = [
    # id, name, collection, meaning, usd, pack, draw
    ("thanks", "Thanks", "free", "A free thank-you, a few each day", 0, None, g_thanks),
    ("wingspark", "Wingspark", "sparks", "Small appreciation", 0.10, 10, g_wingspark),
    ("wishbridge", "Wishbridge", "sparks", "Hope and encouragement", 0.20, 5, g_wishbridge),
    ("orbitwink", "Orbitwink", "sparks", "Connection and recognition", 0.50, 2, g_orbitwink),
    ("dawnorbit", "Dawnorbit", "sparks", "New beginnings", 1.00, None, g_dawnorbit),
    ("stargleam", "Stargleam", "treasures", "You shine", 0.20, 5, g_stargleam),
    ("heartglow", "Heartglow", "treasures", "Warm thanks", 0.50, 2, g_heartglow),
    ("wingmedal", "Wingmedal", "treasures", "Well done", 1.00, None, g_wingmedal),
    ("gemspire", "Gemspire", "treasures", "A rare talent", 2.00, None, g_gemspire),
    ("kinlean", "Kinlean", "human-connection", "Human connection", 0.50, 2, g_kinlean),
    ("wingwreath", "Wingwreath", "human-connection", "Solidarity and support", 1.00, None, g_wingwreath),
    ("heartripple", "Heartripple", "human-connection", "Heartfelt appreciation", 2.00, None, g_heartripple),
    ("kinstellation", "Kinstellation", "human-connection", "Community celebration", 5.00, None, g_kinstellation),
    ("fusorbit", "Fusorbit", "color-fusion", "Different worlds blending", 1.00, None, g_fusorbit),
    ("spectrawing", "Spectrawing", "color-fusion", "Freedom and transformation", 2.00, None, g_spectrawing),
    ("orbiswave", "Orbiswave", "color-fusion", "Global unity", 5.00, None, g_orbiswave),
    ("wingbloom", "Wingbloom", "color-fusion", "Meaningful appreciation", 10.00, None, g_wingbloom),
    ("wingstep", "Wingstep", "momentum", "Determination and growth", 2.00, None, g_wingstep),
    ("ringburst", "Ringburst", "momentum", "Milestone achievement", 5.00, None, g_ringburst),
    ("orbitlift", "Orbitlift", "momentum", "Backing someone's ambition", 10.00, None, g_orbitlift),
    ("everhorizon", "Everhorizon", "momentum", "Exceptional recognition", 20.00, None, g_everhorizon),
    ("worldlet", "Worldlet", "rare-worlds", "Extraordinary inspiration", 50.00, None, g_worldlet),
    ("wingalaxy", "Wingalaxy", "rare-worlds", "A grand gesture of support", 100.00, None, g_wingalaxy),
]

DESCRIBE = {
    "thanks": "A coral head bowing above a soft smile line, two small wings at its sides.",
    "wingspark": "An amber wing lifting a spark off its tip.",
    "wishbridge": "A dotted amber trail arcing between two passport-stamp frames, with a spark at its top.",
    "orbitwink": "Two amber stars on one indigo orbit, the smaller one winking.",
    "dawnorbit": "An amber sun rising on its orbit behind three indigo wings.",
    "stargleam": "A glossy amber star with violet sparks gleaming around it.",
    "heartglow": "A coral heart glowing inside a ring of short amber rays.",
    "wingmedal": "An amber medal on an indigo and violet ribbon, an indigo wing across its face.",
    "gemspire": "A tall violet and teal gem with an amber spark at its point.",
    "kinlean": "Two coral heads leaning together over a pair of teal wings.",
    "wingwreath": "A wreath of coral and teal wings around a teal heart.",
    "heartripple": "A coral heart sending out soft teal ripples.",
    "kinstellation": "Coral and teal heads joined into one constellation.",
    "fusorbit": "An orb swirling from indigo through violet to teal, circled by an orbit.",
    "spectrawing": "Three wings in indigo, violet and teal opening wide above a coral head.",
    "orbiswave": "A blue globe with a wave of the six YuhShi colours beneath it.",
    "wingbloom": "A flower whose six petals are wings, one in each YuhShi colour.",
    "wingstep": "An indigo wing rising above four blue steps.",
    "ringburst": "An indigo ring bursting open into blue and amber light.",
    "orbitlift": "A coral head with blue wings lifting off along an orbit, leaving a blue trail.",
    "everhorizon": "An endless amber horizon line under an indigo sky with a rising sun.",
    "worldlet": "A small floating world striped in the six YuhShi colours, ringed and starlit.",
    "wingalaxy": "A heart-shaped galaxy of wings in all six YuhShi colours.",
}

STYLE = ("<style>.m{transform-box:view-box;transform-origin:60px 60px;animation:u 3s cubic-bezier(.2,.8,.2,1)}"
         "@keyframes u{0%{transform:scale(.6) rotate(-10deg)}22%{transform:scale(1.06) rotate(2deg)}"
         "34%{transform:scale(1)}50%{transform:translate(3px,-3px) scale(1.035)}66%{transform:translate(0,0) scale(1)}"
         "84%{transform:scale(1.12)}92%{transform:scale(.97)}100%{transform:scale(1)}}"
         "@media (prefers-reduced-motion:reduce){.m{animation:none}}</style>")
# The gift is always fully visible: the moment only moves and scales it, never fades it,
# so a paused or throttled renderer can never show it faded or blank.

def shade(hexc, k):
    h = hexc.lstrip("#"); r, g, b = (int(h[i:i+2], 16) for i in (0, 2, 4))
    if k > 0: r, g, b = (int(c + (255 - c) * k) for c in (r, g, b))
    else: r, g, b = (int(c * (1 + k)) for c in (r, g, b))
    return "#%02X%02X%02X" % (r, g, b)

# Glossy 3D: every colour becomes a lit gradient (light top-left, deep bottom-right),
# a white glaze lies over every shape, and a soft blur shadow grounds the gift.
GLOSS = ('<filter id="gl" x="-25%" y="-25%" width="150%" height="160%">'
         '<feGaussianBlur in="SourceAlpha" stdDeviation="3"/><feOffset dy="5" result="o"/>'
         '<feFlood flood-color="#0B0C1A" flood-opacity=".26"/><feComposite in2="o" operator="in" result="sh"/>'
         '<feMerge><feMergeNode in="sh"/><feMergeNode in="SourceGraphic"/></feMerge></filter>')

def gloss_fills(body, lite):
    cols = sorted(set(re.findall(r'(?:fill|stroke)="(#[0-9A-Fa-f]{6})"', body)))
    defs = ""
    for c in cols:
        gid = "c" + c[1:]
        if lite:  # Lite: two-stop gradients, solid strokes, no lighting filter (under 3 KB)
            defs += f'<linearGradient id="{gid}" x2="1" y2="1"><stop stop-color="{shade(c, .3)}"/><stop offset="1" stop-color="{shade(c, -.25)}"/></linearGradient>'
            body = body.replace(f'fill="{c}"', f'fill="url(#{gid})"')
            continue
        defs += (f'<radialGradient id="{gid}" cx=".34" cy=".28" r=".85">'
                 f'<stop offset="0" stop-color="{shade(c, .7)}"/><stop offset=".2" stop-color="{shade(c, .25)}"/>'
                 f'<stop offset=".6" stop-color="{c}"/><stop offset="1" stop-color="{shade(c, -.45)}"/></radialGradient>')
        if f'stroke="{c}"' in body:
            defs += (f'<linearGradient id="s{c[1:]}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="120" y2="120">'
                     f'<stop offset="0" stop-color="{shade(c, .38)}"/><stop offset=".5" stop-color="{c}"/>'
                     f'<stop offset="1" stop-color="{shade(c, -.32)}"/></linearGradient>')
        body = body.replace(f'fill="{c}"', f'fill="url(#{gid})"').replace(f'stroke="{c}"', f'stroke="url(#s{c[1:]})"')
    return body, defs

GLAZE = ('<linearGradient id="gz" x1="0" y1="0" x2="0" y2="1">'
         '<stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".38" stop-color="#fff" stop-opacity=".28"/>'
         '<stop offset=".55" stop-color="#fff" stop-opacity="0"/></linearGradient>')

def glaze(body):
    out = []
    for m in re.finditer(r'<(?:path|circle|ellipse)\b[^>]*fill="url\(#c[0-9A-Fa-f]{6}\)"[^>]*/>|<[^>]+>|[^<]+', body):
        t = m.group(0); out.append(t)
        if re.match(r'<(?:path|circle|ellipse)\b[^>]*fill="url\(#c', t):
            out.append(re.sub(r' opacity="[^"]*"', '', re.sub(r'fill="url\(#c[0-9A-Fa-f]{6}\)"', 'fill="url(#gz)"', t)))
    return "".join(out)

def svg(gid, name, parts, animated, dark, lite=False):
    defs = FUSION if gid in ("fusorbit",) else ""
    body = "".join(parts)
    clip = re.findall(r"<clipPath.*?</clipPath>", body)
    for c in clip:
        body = body.replace(c, "")
        defs += c
    if lite:
        body = re.sub(r'(\d)\.\d', r'\1', body)  # whole numbers keep Lite small
        body = re.sub(r'<ellipse[^>]*fill="#fff"[^>]*/>', '', body)  # Lite drops gloss spots
    body, gdefs = gloss_fills(body, lite)
    defs += gdefs
    if not lite:
        body = glaze(body)
        defs += GLAZE + GLOSS
        body = f'<g filter="url(#gl)">{body}</g>'
    title = f"<title>{name}</title><desc>{DESCRIBE[gid]}</desc>"
    inner = f'<g class="m">{body}</g>' if animated else body
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" role="img" aria-label="{name}">'
            f'{title}{(STYLE if animated else "")}{("<defs>"+defs+"</defs>") if defs else ""}{inner}</svg>')

def build():
    os.makedirs(OUT, exist_ok=True)
    sizes = {}
    for gid, name, col, meaning, usd, pack, draw in GIFTS:
        for dark in (False, True):
            t = theme(dark); t["dark"] = dark
            parts = draw(t)
            mode = "dark" if dark else "light"
            for animated, lite, tag in ((True, False, ""), (False, False, "still-"), (False, True, "lite-")):
                s = svg(gid, name, parts, animated, dark, lite)
                fn = f"{gid}-{tag}{mode}.svg"
                open(os.path.join(OUT, fn), "w").write(s)
                sizes[fn] = len(s.encode())
    return sizes

if __name__ == "__main__":
    sizes = build()
    big = {k: v for k, v in sizes.items() if ("lite" in k and v > 3000) or ("still" in k and v > 12000) or v > 40000}
    print(len(sizes), "files; largest", max(sizes.values()), "bytes; over budget:", big)
