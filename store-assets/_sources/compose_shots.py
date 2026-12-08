# Store screenshots from real app captures: a caption on top, the screen below.
#   python3 store-assets/_sources/compose_shots.py
# Captures live in _sources/captures/<device>/ (simulator, status bar at 09:41).
# Fonts come from mobile/node_modules (the app's own Space Grotesk / Space Mono).
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

SRC = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.dirname(SRC)
FONTS = os.path.join(ASSETS, '..', 'mobile', 'node_modules', '@expo-google-fonts')
HEAD = os.path.join(FONTS, 'space-grotesk', '700Bold', 'SpaceGrotesk_700Bold.ttf')
MONO = os.path.join(FONTS, 'space-mono', '400Regular', 'SpaceMono_400Regular.ttf')
GREEN = (61, 220, 151)
TEXT = (242, 244, 247)

# Order = store order. The first two show in search results.
# Google Play bans "Top", "Best", "#1", "New" and calls to action in
# screenshot and video copy, so the lines avoid them.
SHOTS = [
    ('match', 'Outguess your rival', 'LIVE 1V1 WORD DUELS'),
    ('rankup', 'Climb the ranks', 'FROM STONE TO LEGEND'),
    ('victory', 'Learn a word every match', 'MEANINGS AFTER EVERY GAME'),
    ('leaderboard', 'Race up the leaderboard', 'COIN PRIZES EVERY DAY'),
    ('daily', 'A fresh puzzle every day', 'THE DAILY CHALLENGE'),
    ('home', 'Ranked, Mystery & Friends', 'THREE WAYS TO PLAY'),
]
# (output folder, canvas size, capture folder, capture rows to drop at top/bottom)
TARGETS = [
    ('ios-screenshots-6.9', (1320, 2868), 'iphone', (170, 100)),
    ('android-screenshots', (1080, 2160), 'iphone', (170, 100)),
    ('ipad-screenshots', (2064, 2752), 'ipad', (60, 0)),
]


def background(w, h):
    t = np.linspace(0, 1, h)[:, None]
    top, mid, bot = np.array([15, 27, 14]), np.array([11, 14, 11]), np.array([10, 12, 10])
    col = np.where(t < 0.5, top + (mid - top) * (t / 0.5), mid + (bot - mid) * ((t - 0.5) / 0.5))
    arr = np.repeat(col[:, None, :], w, axis=1)
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt(((xx - w / 2) / (0.6 * w)) ** 2 + ((yy - 0.08 * h) / (0.6 * h)) ** 2)
    a = (0.2 * np.clip(1 - d, 0, 1))[..., None]
    arr = arr * (1 - a) + np.array(GREEN) * a
    return Image.fromarray(arr.astype(np.uint8), 'RGB')


def fit_font(path, text, size, max_w):
    while True:
        f = ImageFont.truetype(path, size)
        if f.getlength(text) <= max_w or size < 20:
            return f
        size -= 2


def spaced(draw, cy, w, text, font, fill, spacing):
    total = sum(font.getlength(c) for c in text) + spacing * (len(text) - 1)
    x = (w - total) / 2
    for c in text:
        draw.text((x, cy), c, font=font, fill=fill, anchor='lm')
        x += font.getlength(c) + spacing


def compose(capture, head, sub, size, crop):
    w, h = size
    s = w / 1320
    img = background(w, h)
    d = ImageDraw.Draw(img)
    hf = fit_font(HEAD, head, round(96 * s), w - round(140 * s))
    d.text((w / 2, 0.068 * h), head, font=hf, fill=TEXT, anchor='mm')
    spaced(d, 0.112 * h, w, sub, ImageFont.truetype(MONO, round(36 * s)), GREEN, round(5 * s))

    shot = Image.open(capture).convert('RGB')
    shot = shot.crop((0, crop[0], shot.width, shot.height - crop[1]))
    top, bottom = 0.15 * h, h - 0.03 * h
    scale = min((bottom - top) / shot.height, (w - 2 * 60 * s) / shot.width)
    sw, sh = round(shot.width * scale), round(shot.height * scale)
    shot = shot.resize((sw, sh), Image.LANCZOS)
    x, y, r = (w - sw) // 2, round(top), round(64 * s)

    glow = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(glow).rounded_rectangle((x, y, x + sw, y + sh), r, fill=GREEN + (70,))
    glow = glow.filter(ImageFilter.GaussianBlur(50 * s))
    img.paste(glow, (0, 0), glow)
    mask = Image.new('L', (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), r, fill=255)
    img.paste(shot, (x, y), mask)
    edge = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(edge).rounded_rectangle((x, y, x + sw - 1, y + sh - 1), r, outline=GREEN + (90,), width=max(2, round(4 * s)))
    img.paste(edge, (0, 0), edge)
    return img


if __name__ == '__main__':
    for folder, size, device, crop in TARGETS:
        cap_dir = os.path.join(SRC, 'captures', device)
        if not os.path.isdir(cap_dir):
            print('skip', folder, '(no', device, 'captures)')
            continue
        out_dir = os.path.join(ASSETS, folder)
        os.makedirs(out_dir, exist_ok=True)
        for i, (name, head, sub) in enumerate(SHOTS, 1):
            out = os.path.join(out_dir, f'{i:02d}-{name}-{size[0]}x{size[1]}.png')
            compose(os.path.join(cap_dir, f'{name}.png'), head, sub, size, crop).save(out, optimize=True)
            print(out)
