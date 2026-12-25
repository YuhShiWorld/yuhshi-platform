"""The neutral icon of discreet mode (registers/notice.v1.json discreet): a grey tile with a ring. It must not look like YuhShi or any other brand."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / 'apps/app/public/alerts'


def tile(size, ground, ink):
    k = 8
    im = Image.new('RGBA', (size * k, size * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    s = size * k
    if ground:
        d.rounded_rectangle((0, 0, s - 1, s - 1), radius=s * 0.22, fill=ground)
    d.ellipse((s * 0.3, s * 0.3, s * 0.7, s * 0.7), outline=ink, width=int(s * 0.07))
    return im.resize((size, size), Image.LANCZOS)


for n in (192, 512):
    tile(n, (138, 143, 163, 255), (255, 255, 255, 255)).save(OUT / f'plain-{n}.png')
tile(96, None, (255, 255, 255, 255)).save(OUT / 'plain-badge.png')
