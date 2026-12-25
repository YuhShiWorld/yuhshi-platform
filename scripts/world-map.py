#!/usr/bin/env python3
"""
The dot map of YuhPassport (registers/world-map.v1.json): every one of YuhShi's 248 places as dots, never a border line.

  npm pack world-atlas && tar xzf world-atlas-*.tgz     (ISC; the shapes are Natural Earth's, public domain)
  pip install shapely pycountry                          (used only here; nothing of them ships)
  python3 scripts/world-map.py package/countries-10m.json

A dot belongs to the place it falls in. A place too small for the grid gets one dot at its middle, so all 248 are there,
and each counts the same. The projection is Equal Earth: no place is drawn larger than it is. Run again only when
registers/places.v1.json changes; the result is checked by packages/registers/test/passport.test.ts.
"""
import json, math, os, sys
import pycountry
from shapely.geometry import Point, shape
from shapely.ops import unary_union
from shapely.prepared import prep

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
STEP = 2.05   # the distance between dots, in map units (the map is 360 wide)
# Places Natural Earth draws as part of another, or not at all: where they are (degrees east, degrees north).
PLACED = {'GP': (-61.55, 16.2), 'MQ': (-61.02, 14.65), 'RE': (55.53, -21.12), 'YT': (45.15, -12.82), 'SJ': (16.0, 78.6), 'BQ': (-68.27, 12.18),
          'CC': (96.87, -12.16), 'CX': (105.67, -10.45), 'TK': (-171.85, -9.17), 'UM': (166.63, 19.29), 'GI': (-5.35, 36.14), 'TV': (179.2, -8.52), 'BV': (3.4, -54.4), 'MC': (7.42, 43.74), 'VA': (12.45, 41.9)}
# The United Nations' parts of the world (M49). Antarctica and the islands round it belong to none.
REGION = {
    'africa': 'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW IO TF',
    'americas': 'AI AG AR AW BS BB BZ BM BO BQ BR VG CA KY CL CO CR CU CW DM DO EC SV FK GF GL GD GP GT GY HT HN JM MQ MX MS NI PA PY PE PR BL KN LC MF PM VC SX GS SR TT TC US VI UY VE',
    'asia': 'AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA KR SA SG LK SY TW TJ TH TL TR TM AE UZ VN YE',
    'europe': 'AX AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG VA HU IS IE IM IT JE XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SJ SE CH UA GB',
    'oceania': 'AS AU CX CC CK FJ PF GU KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV UM VU WF',
}
OF = {c: r for r, l in REGION.items() for c in l.split()}
topo = json.load(open(sys.argv[1]))
places = [p['code'] for p in json.load(open(os.path.join(ROOT, 'registers', 'places.v1.json')))['places']]
A3 = {c.alpha_2: c.alpha_3 for c in pycountry.countries} | {'XK': 'XKX'}
BY_NUMBER = {c.numeric: c.alpha_2 for c in pycountry.countries}

sx, sy = topo['transform']['scale']; tx, ty = topo['transform']['translate']
arcs = []
for a in topo['arcs']:
    x = y = 0; line = []
    for dx, dy in a:
        x += dx; y += dy; line.append((x * sx + tx, y * sy + ty))
    arcs.append(line)
def ring(ids):
    out = []
    for i in ids:
        part = arcs[i] if i >= 0 else arcs[~i][::-1]
        out += part if not out else part[1:]
    return out
shapes = {}
for g in topo['objects']['countries']['geometries']:
    code = BY_NUMBER.get(str(g.get('id', '')).zfill(3)) or {'Kosovo': 'XK'}.get(g['properties']['name'])
    if not code or 'arcs' not in g: continue
    polys = g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']]
    geo = [shape({'type': 'Polygon', 'coordinates': [r for r in map(ring, p) if len(r) > 3]}).buffer(0) for p in polys if len(ring(p[0])) > 3]
    if code == 'FR':  # French Guiana is a place of its own in YuhShi's list
        shapes['GF'] = unary_union([s for s in geo if -56 < s.centroid.x < -50 and 1 < s.centroid.y < 7])
        geo = [s for s in geo if s.centroid.y > 40]
    shapes[code] = unary_union(geo) if code not in shapes else unary_union([shapes[code], *geo])
missing = [c for c in places if c not in shapes and c not in PLACED]
assert not missing, missing
assert set(OF) <= set(places) and [c for c in places if c not in OF] == ['AQ'], ([c for c in places if c not in OF], set(OF) - set(places))

A = (1.340264, -0.081106, 0.000893, 0.003796); M = math.sqrt(3) / 2
def project(lon, lat):
    lon -= 11 if lon > -169 else 11 - 360  # the cut runs through the Bering Strait, so no country is split
    t = math.asin(M * math.sin(math.radians(lat)))
    x = math.radians(lon) * math.cos(t) / (M * (A[0] + 3 * A[1] * t**2 + t**6 * (7 * A[2] + 9 * A[3] * t**2)))
    y = t * (A[0] + A[1] * t**2 + t**6 * (A[2] + A[3] * t**2))
    k = 180 / 2.7066299836
    return x * k, -y * k
def back(px, py):
    k = 180 / 2.7066299836; y = -py / k; t = y
    for _ in range(12):
        t -= (t * (A[0] + A[1] * t**2 + t**6 * (A[2] + A[3] * t**2)) - y) / (A[0] + 3 * A[1] * t**2 + t**6 * (7 * A[2] + 9 * A[3] * t**2))
    if abs(math.sin(t) / M) > 1: return None
    lat = math.degrees(math.asin(math.sin(t) / M))
    lon = math.degrees(M * px / k * (A[0] + 3 * A[1] * t**2 + t**6 * (7 * A[2] + 9 * A[3] * t**2)) / math.cos(t))
    if abs(lon) > 180: return None
    lon += 11
    return (lon - 360 if lon > 180 else lon), lat

ready = {c: (prep(s), s.bounds) for c, s in shapes.items() if c in places}
dots = {c: [] for c in places}
TOP, FOOT = project(11, 84)[1], project(11, -80)[1]
row = 0; y = TOP
while y <= FOOT:
    x = -180 + (STEP / 2 if row % 2 else 0)
    while x <= 180:
        at = back(x, y)
        if at:
            pt = Point(at)
            for c, (s, b) in ready.items():
                if b[0] <= at[0] <= b[2] and b[1] <= at[1] <= b[3] and s.contains(pt):
                    dots[c].append((x, y)); break
        x += STEP
    y += STEP * math.sqrt(3) / 2; row += 1
for c in places:
    if not dots[c]:
        p = PLACED.get(c) or shapes[c].representative_point().coords[0]
        dots[c].append(project(*p))
out = {
    'version': 1,
    'source': 'Made by scripts/world-map.py from Natural Earth (public domain) through world-atlas 2.0.2 (ISC). Never edited by hand.',
    'rule': 'Every one of the 248 places is dots, never a border line, so no line anyone disagrees about is drawn. A place too small for the grid has one dot at its middle.',
    'size': [360, round(FOOT - TOP + 4)],
    'step': STEP,
    # x and y in tenths, one after the other, from the top left corner.
    'places': {c: {'a3': A3[c], **({'region': OF[c]} if c in OF else {}), 'dots': [v for x, y in dots[c] for v in (round((x + 180) * 10), round((y - TOP + 2) * 10))]} for c in sorted(places)},
}
path = os.path.join(ROOT, 'registers', 'world-map.v1.json')
s = json.dumps(out, ensure_ascii=False, separators=(',', ':')).replace('"places":{', '"places":{\n').replace(']},"', ']},\n"')
open(path, 'w').write(s + '\n')
print(len(places), 'places', sum(len(d) for d in dots.values()), 'dots', os.path.getsize(path), 'bytes')
