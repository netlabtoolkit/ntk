# Draws the Mac disk image's window background: an arrow from NTK.app
# (left) to Applications (right), with CircuitPython below them. The
# positions match buildScripts/dmg/dmgSettings.py. Rerun after changing
# either:  python3 buildScripts/dmg/makeBackground.py
import os
from PIL import Image, ImageDraw, ImageFont

W, H = 640, 410            # window content size in points (dmgSettings.py)
APP_Y = 130                # icon centers' y
ARROW_X0, ARROW_X1 = 245, 395
HERE = os.path.dirname(os.path.abspath(__file__))

def draw(scale):
    s = lambda v: int(round(v * scale))
    img = Image.new('RGB', (s(W), s(H)), (247, 247, 245))
    d = ImageDraw.Draw(img)
    # A straight arrow, drawn 4x larger and scaled down so its edges are
    # smooth (PIL draws without antialiasing).
    k = 4
    big = Image.new('RGBA', (s(W) * k, s(H) * k), (0, 0, 0, 0))
    bd = ImageDraw.Draw(big)
    q = lambda v: int(round(v * scale * k))
    col = (135, 135, 135, 255)
    head_len, head_half, shaft_half = 18, 13, 3.5
    x_end = ARROW_X1 - head_len
    bd.rounded_rectangle([q(ARROW_X0), q(APP_Y - shaft_half), q(x_end + 2), q(APP_Y + shaft_half)],
                         radius=q(shaft_half), fill=col)
    bd.polygon([(q(ARROW_X1), q(APP_Y)), (q(x_end), q(APP_Y - head_half)), (q(x_end), q(APP_Y + head_half))], fill=col)
    big = big.resize((s(W), s(H)), Image.LANCZOS)
    img.paste(big, (0, 0), big)
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype('/System/Library/Fonts/SFNS.ttf', s(13))
    text = 'Drag NTK to Applications'
    tw = d.textlength(text, font=font)
    d.text(((s(W) - tw) / 2, s(APP_Y + 18)), text, font=font, fill=(120, 120, 120))
    # A faint rule above the firmware folder.
    d.line([(s(60), s(218)), (s(W - 60), s(218))], fill=(225, 225, 222), width=s(1))
    small = ImageFont.truetype('/System/Library/Fonts/SFNS.ttf', s(11))
    note = 'Board firmware - see readme.md inside'
    nw = d.textlength(note, font=small)
    d.text(((s(W) - nw) / 2, s(H - 30)), note, font=small, fill=(140, 140, 140))
    return img

draw(1).save(os.path.join(HERE, 'background.png'))
draw(2).save(os.path.join(HERE, 'background@2x.png'))
print('wrote background.png and background@2x.png')
