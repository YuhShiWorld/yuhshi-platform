"""Preview sheets for the owner: every screenshot in a fixed device frame of the same size, cropped to the top
of the screen (never squeezed), with a caption, on an even grid. Usage:
    python3 preview_sheet.py out.png phone|desktop "label=path" ...
"""
import sys
from PIL import Image, ImageDraw, ImageFont

out, kind, items = sys.argv[1], sys.argv[2], [a.split('=', 1) for a in sys.argv[3:]]
# Phone frame matches the app's 360 x 800 screens exactly, so its tab bar is never cut; taller captures are cut
# at the bottom only. Every capture fills the frame's width: no side bars.
FRAME = {'phone': (390, 867), 'desktop': (1280, 800)}[kind]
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
    im = im.resize((cw, round(im.height * cw / im.width)))
    im = im.crop((0, 0, cw, min(ch, im.height)))
    x = pad + (i % cols) * (cw + pad)
    y = pad + (i // cols) * (ch + cap + pad)
    d.text((x, y), label, fill=(37, 40, 58), font=font)
    frame = Image.new('RGB', (cw, ch), im.convert('RGB').getpixel((0, 0)))  # the screen's own background
    frame.paste(im, (0, 0))
    sheet.paste(frame, (x, y + cap))
    d.rectangle([x - 1, y + cap - 1, x + cw, y + cap + ch], outline=(213, 217, 229))
sheet.save(out)
print(sheet.size)
