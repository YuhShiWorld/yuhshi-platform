"""Preview sheets for the owner: every screenshot in a fixed device frame of the same size, cropped to the top
of the screen (never squeezed), with a caption, on an even grid. Usage:
    python3 preview_sheet.py out.png phone|desktop "label=path" ...
"""
import sys
from PIL import Image, ImageDraw, ImageFont

out, kind, items = sys.argv[1], sys.argv[2], [a.split('=', 1) for a in sys.argv[3:]]
FRAME = {'phone': (390, 844), 'desktop': (1280, 800)}[kind]
import os
SCALE = float(os.environ.get('SHEET_SCALE', {'phone': 0.75, 'desktop': 0.5}[kind]))
cw, ch = int(FRAME[0] * SCALE), int(FRAME[1] * SCALE)
pad, cap, cols = 24, 36, int(os.environ.get('SHEET_COLS', {'phone': 4, 'desktop': 2}[kind]))
rows = (len(items) + cols - 1) // cols
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 15)
sheet = Image.new('RGB', (pad + cols * (cw + pad), pad + rows * (ch + cap + pad)), (236, 238, 244))
d = ImageDraw.Draw(sheet)
for i, (label, path) in enumerate(items):
    im = Image.open(path).convert('RGB')
    # Same CSS width for every shot: scale to the frame width, then show the top of the screen.
    # A screenshot of one screen is shown whole (never cut at the bottom, where tab bars live); only full-page
    # captures much taller than the frame are cut to the top of the page.
    if im.height / im.width <= ch / cw * 1.15:
        k = min(cw / im.width, ch / im.height)
        im = im.resize((round(im.width * k), round(im.height * k)))
    else:
        im = im.resize((cw, int(im.height * cw / im.width)))
        im = im.crop((0, 0, cw, min(ch, im.height)))
    x = pad + (i % cols) * (cw + pad)
    y = pad + (i // cols) * (ch + cap + pad)
    d.text((x, y), label, fill=(37, 40, 58), font=font)
    frame = Image.new('RGB', (cw, ch), im.convert('RGB').getpixel((0, 0)))  # the screen's own background
    frame.paste(im, ((cw - im.width) // 2, 0))
    sheet.paste(frame, (x, y + cap))
    d.rectangle([x - 1, y + cap - 1, x + cw, y + cap + ch], outline=(213, 217, 229))
sheet.save(out)
print(sheet.size)
