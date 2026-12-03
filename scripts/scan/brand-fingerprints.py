#!/usr/bin/env python3
"""Brand fingerprints for YuhShi's image scan service (L26, W5).

Renders the official logo masters from @yuhshi/brand (never redrawn) the ways someone might copy them into a
profile or cover picture: each emblem centred on light, dark and brand backgrounds at two sizes, mirrored, and
each full logo on a wide cover. Computes the PDQ fingerprint of each picture's drawn part (cropped to the logo, as the scanner does) and writes them to
registers/image-scan.v1.json (brand.fingerprints). Pictures within the register's distance are held
for a person (label "brand"), so nobody can look like an official YuhShi account.

Run after the brand masters change: python3 scripts/scan/brand-fingerprints.py
"""
import json, os, re, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SVG_DIR = ROOT / 'packages/brand/src/svg'
REGISTER = ROOT / 'registers/image-scan.v1.json'

def master(name):
    src = (SVG_DIR / f'{name}.ts').read_text()
    return json.loads(re.search(r'export const svg = (".*");', src).group(1))

BACKGROUNDS = {'light': ['#FFFFFF', '#F6F7FB'], 'dark': ['#171923', '#25283A'], 'mono': ['#FFFFFF', '#E9ECF4'], 'contrast-light': ['#FFFFFF'], 'contrast-dark': ['#171923']}
SQUARE = [(f'emblem-{v}', bg, scale, flip) for v, bgs in BACKGROUNDS.items() for bg in bgs for scale in (0.6, 0.85) for flip in (False, True)]
COVER = [(f'logo-{v}', bg) for v, bgs in BACKGROUNDS.items() for bg in bgs]

def page(svg, w, h, bg, scale, flip):
    t = 'transform:scaleX(-1);' if flip else ''
    return f'<html><body style="margin:0;width:{w}px;height:{h}px;background:{bg};display:flex;align-items:center;justify-content:center">' \
           f'<div style="width:{int(w*scale)}px;height:{int(h*scale)}px;display:flex;align-items:center;justify-content:center;{t}">' \
           f'{svg.replace("<svg ", "<svg style=\"width:100%;height:100%\" ", 1)}</div></body></html>'

def main():
    out = Path(tempfile.mkdtemp(prefix='yuhshi-brand-'))
    files = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 512, 'height': 512})
        for i, (name, bg, scale, flip) in enumerate(SQUARE):
            pg.set_viewport_size({'width': 512, 'height': 512})
            pg.set_content(page(master(name), 512, 512, bg, scale, flip))
            f = out / f's{i}.png'; pg.screenshot(path=str(f)); files.append(f)
        for i, (name, bg) in enumerate(COVER):
            pg.set_viewport_size({'width': 1200, 'height': 400})
            pg.set_content(page(master(name), 1200, 400, bg, 0.7, False))
            f = out / f'c{i}.png'; pg.screenshot(path=str(f)); files.append(f)
        b.close()
    lines = subprocess.run(['node', str(ROOT / 'packages/scan/scripts/pdq-of.mjs'), *map(str, files)], check=True, capture_output=True, text=True, cwd=ROOT / 'packages/scan').stdout.split('\n')
    hashes = []
    for line in filter(None, lines):
        h, q, _ = line.split(' ', 2)
        if int(q) >= 50 and h not in hashes: hashes.append(h)
    reg = json.loads(REGISTER.read_text())
    reg['brand']['fingerprints'] = hashes
    REGISTER.write_text(json.dumps(reg, indent=2, ensure_ascii=False) + '\n')
    print(f'{len(hashes)} brand fingerprints from {len(files)} renders')

if __name__ == '__main__':
    main()
