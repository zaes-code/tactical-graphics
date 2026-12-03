"""Turns the frames film.mjs captured into the README clip and its site copies.

Fades between reveal states, holds, the camera moves as captured, and the caption. Writes:

  docs/images/hero.webp                   animated WebP for the README (npm and GitHub both play it)
  site/public/images/hero.mp4             the docs site's front page and introduction
  site/public/images/hero-poster.jpg      the still shown before the video plays, or instead of it

Needs Pillow and ffmpeg. Pillow encodes the WebP rather than ffmpeg: its encoder stores only
the part of each frame that changed and merges repeated frames, which makes the file about a
third of the size.
"""
import glob
import json
import os
import subprocess
from PIL import Image, ImageDraw, ImageFont

FPS = 25
FRAMES = '.playwright-out/hero'
OUT = os.path.join(FRAMES, 'timeline')
os.makedirs(OUT, exist_ok=True)
for f in glob.glob(OUT + '/*.png'):
    os.remove(f)
plan = json.load(open(FRAMES + '/plan.json'))
COUNT, STEPS = plan['count'], plan['steps']
img = lambda n: Image.open(f'{FRAMES}/{n}').convert('RGB')
W, H = img('s0-empty.png').size

FONTS = 'C:/Windows/Fonts' if os.name == 'nt' else '/usr/share/fonts/truetype/dejavu'
try:
    bold = ImageFont.truetype(os.path.join(FONTS, 'segoeuib.ttf'), 26)
    small = ImageFont.truetype(os.path.join(FONTS, 'segoeui.ttf'), 17)
except OSError:
    bold = ImageFont.truetype(os.path.join(FONTS, 'DejaVuSans-Bold.ttf'), 24)
    small = ImageFont.truetype(os.path.join(FONTS, 'DejaVuSans.ttf'), 15)


TITLES = [
    ('BASTOGNE  ·  DECEMBER 1944', 'Illustrative scenario, not a historical reconstruction'),
    (f'{COUNT} TACTICAL GRAPHICS', 'MIL-STD-2525E  ·  FM 1-02.2  ·  APP-06, every one drawn at once'),
]


def caption(im, w):
    """Draws the caption; `w` runs from the scenario's title (0) to the sweep's (1)."""
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for y in range(110):  # soft shade behind the title
        d.line([(0, y), (W, y)], fill=(4, 8, 18, int(150 * ((110 - y) / 110) ** 1.6)))
    for y in range(80):  # and behind the package name
        d.line([(0, H - 80 + y), (W, H - 80 + y)], fill=(4, 8, 18, int(130 * (y / 80) ** 1.6)))
    for (title, sub), alpha in zip(TITLES, (1 - w, w)):
        if alpha <= 0:
            continue
        d.text((28, 18), title, font=bold, fill=(235, 242, 255, int(255 * alpha)))
        d.text((30, 52), sub, font=small, fill=(160, 175, 200, int(255 * alpha)))
    name = '@zaes/tactical-graphics'
    d.text((W - 28 - d.textlength(name, font=bold), H - 48), name, font=bold, fill=(34, 211, 255, 255))
    return Image.alpha_composite(im.convert('RGBA'), layer).convert('RGB')


frames = []  # (image, caption weight)
smooth = lambda t: t * t * (3 - 2 * t)


def hold(im, seconds, w=0):
    frames.extend([(im, w)] * round(seconds * FPS))


def fade(a, b, seconds, w=0):
    n = round(seconds * FPS)
    for i in range(1, n + 1):
        frames.append((Image.blend(a, b, smooth(i / n)), w))


prev, poster_at, w = None, 0, 0
for step in STEPS:
    if step['kind'] == 'state':
        cur = img(step['name'] + '.png')
        w = step.get('caption', w)
        if prev is None:
            hold(cur, 0.8)
        elif step['name'] == 's8-sweep':
            fade(prev, cur, 0.2, w)
            hold(cur, 2.4, w)
        else:
            fade(prev, cur, 0.45, w)
            hold(cur, 0.75, w)
        prev = cur
        if step['name'] == 's7-relief':
            poster_at = len(frames)
            hold(cur, 1.4)
    elif step['kind'] == 'move':
        seq = [img(f"{step['name']}-{i:03d}.png") for i in range(step['frames'])]
        fade(prev, seq[0], 0.2)
        frames.extend((f, w) for f in seq)
        prev = seq[-1]
    else:  # a flight: blend what it leaves into what it reaches, over the step's ramp
        n = step['frames']
        r0, r1 = step['ramp']
        c0, c1 = step['caption']
        for i in range(n):
            t = smooth(min(1, max(0, (i / (n - 1) - r0) / (r1 - r0))))
            a, b = img(f"{step['name']}-a-{i:03d}.png"), img(f"{step['name']}-b-{i:03d}.png")
            frames.append((Image.blend(a, b, t), c0 + (c1 - c0) * t))
        prev = img(f"{step['name']}-b-{n - 1:03d}.png")
        w = c1

for i, (f, cw) in enumerate(frames):
    caption(f, cw).save(f'{OUT}/{i:04d}.png')
print(f'{len(frames)} frames, {len(frames) / FPS:.1f} s')

os.makedirs('site/public/images', exist_ok=True)
seq = os.path.join(OUT, '%04d.png')
ffmpeg = ['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', seq]
subprocess.run(ffmpeg + ['-c:v', 'libx264', '-crf', '25', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'site/public/images/hero.mp4'], check=True)
Image.open(f'{OUT}/{poster_at:04d}.png').save('site/public/images/hero-poster.jpg', quality=88, optimize=True)

# Every second frame at 12.5 fps, 900 wide, keeps the README file to a few MB.
stills = [Image.open(f).convert('RGB').resize((900, round(900 * H / W)), Image.LANCZOS) for f in sorted(glob.glob(OUT + '/*.png'))[::2]]
stills[0].save('docs/images/hero.webp', save_all=True, append_images=stills[1:], duration=80, loop=0,
               quality=55, method=5, minimize_size=True, allow_mixed=True)
for p in ['docs/images/hero.webp', 'site/public/images/hero.mp4', 'site/public/images/hero-poster.jpg']:
    print(f'{p}: {os.path.getsize(p) / 1e6:.1f} MB')
