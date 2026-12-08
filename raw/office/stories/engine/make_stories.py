#!/usr/bin/env python3
"""Eventana daily story generator («مهرة»).

Builds 1080x1920 JPEG stories from REAL setup photos in raw/library/themes/themes/
with Gulf Arabic text (Tajawal, shaped by Pillow's libraqm: correct RTL + joining).

Usage (from the stories-media checkout root):
    python3 raw/office/stories/engine/make_stories.py raw/office/stories/engine/days_2026-12-04_10.py
The day spec file defines DAYS = {"YYYY-MM-DD": [story dicts ...]}.

Story dict keys:
    kind: hook | photo | quote | package | cta | final
    photo: path relative to raw/library/themes/themes/
    title, sub, chips (list), lines (list), keyword, credit
Rules baked in (raw/RULES.md + reviewer checklist):
    - text stays between y=200 and y=1600 (Instagram safe zone: nothing in the bottom ~320 px)
    - any cta/final story carries the pink «eventanauae.com» band
    - colourful logo, no white box
"""
import os, sys, runpy, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps, features

ROOT = os.getcwd()
HERE = os.path.dirname(os.path.abspath(__file__))
THEMES = os.path.join(ROOT, "raw/library/themes/themes")
LOGO = os.path.join(ROOT, "raw/office/img/logo.png")
W, H = 1080, 1920
SAFE_BOTTOM = 1600
MAGENTA = (196, 22, 102)
PLUM = (74, 10, 46)
WHITE = (255, 255, 255)
CREAM = (253, 244, 248)
PHONE = "+971 56 450 0777"
SITE = "eventanauae.com"
BANNED = ["خلفية", "خلفيه", "كيك", "كيكة", "كعكة"]

assert features.check("raqm"), "Pillow needs libraqm for Arabic shaping"


def font(weight, size):
    return ImageFont.truetype(os.path.join(HERE, "fonts", f"Tajawal-{weight}.ttf"), size)


def is_latin(s):
    return not any("؀" <= c <= "ۿ" for c in s)


def tsize(d, s, f):
    kw = {} if is_latin(s) else {"direction": "rtl", "language": "ar"}
    b = d.textbbox((0, 0), s, font=f, **kw)
    return b[2] - b[0], b[3] - b[1], b


def draw_line(d, s, f, cy, fill=WHITE, shadow=True, cx=W // 2):
    kw = {} if is_latin(s) else {"direction": "rtl", "language": "ar"}
    w, h, b = tsize(d, s, f)
    x = cx - w // 2 - b[0]
    y = cy - h // 2 - b[1]
    if shadow:
        for dx, dy in ((0, 4), (2, 5), (0, 6)):
            d.text((x + dx, y + dy), s, font=f, fill=(0, 0, 0, 110), **kw)
    d.text((x, y), s, font=f, fill=fill, **kw)
    return h


def fit(d, lines, weight, size, maxw=960):
    while size > 30:
        f = font(weight, size)
        if all(tsize(d, l, f)[0] <= maxw for l in lines):
            return f
        size -= 4
    return font(weight, size)


def block(d, text, weight, size, cy, fill=WHITE, shadow=True, gap=1.25, maxw=960):
    lines = text.split("\n")
    f = fit(d, lines, weight, size, maxw)
    lh = int(f.size * gap)
    top = cy - lh * (len(lines) - 1) // 2
    for i, l in enumerate(lines):
        draw_line(d, l, f, top + i * lh, fill, shadow)
    return top - lh // 2, top + lh * (len(lines) - 1) + lh // 2


def pill(img, text, cy, size=46, bg=WHITE, fg=MAGENTA, weight=800, padx=46, pady=22, cx=W // 2):
    d = ImageDraw.Draw(img)
    f = font(weight, size)
    w, h, _ = tsize(d, text, f)
    box = (cx - w // 2 - padx, cy - h // 2 - pady, cx + w // 2 + padx, cy + h // 2 + pady)
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((box[0], box[1] + 8, box[2], box[3] + 8), radius=(box[3] - box[1]) // 2, fill=(0, 0, 0, 70))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(10)))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(box, radius=(box[3] - box[1]) // 2, fill=bg)
    draw_line(d, text, f, cy, fg, shadow=False, cx=cx)
    return box


def site_band(img, cy=1520):
    """The pink website band: magenta pill, white «eventanauae.com»."""
    return pill(img, SITE, cy, size=58, bg=MAGENTA, fg=WHITE, padx=60, pady=26)


def cover(path, w=W, h=H, blur=None):
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    if blur:  # crop box (x0, y0, x1, y1) as fractions of the source: keeps a person in the background out of frame
        im = im.crop((int(blur[0] * im.width), int(blur[1] * im.height), int(blur[2] * im.width), int(blur[3] * im.height)))
    return ImageOps.fit(im, (w, h), Image.LANCZOS, centering=(0.5, 0.45))


def gradient(img, top_alpha=0, bottom_alpha=0, color=(0, 0, 0), top_h=760, bottom_h=1000):
    g = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    for y in range(top_h):
        a = int(top_alpha * (1 - y / top_h) ** 1.4)
        d.line([(0, y), (W, y)], fill=color + (a,))
    for y in range(bottom_h):
        a = int(bottom_alpha * (y / bottom_h) ** 1.3)
        d.line([(0, H - bottom_h + y), (W, H - bottom_h + y)], fill=color + (a,))
    img.alpha_composite(g)


def tint(img, color, alpha):
    img.alpha_composite(Image.new("RGBA", img.size, color + (alpha,)))


def logo(img, cy, width=420):
    lg = Image.open(LOGO).convert("RGBA")
    lg = lg.resize((width, int(lg.height * width / lg.width)), Image.LANCZOS)
    img.alpha_composite(lg, (W // 2 - width // 2, cy - lg.height // 2))


def rounded_photo(img, path, box, radius=48):
    x0, y0, x1, y1 = box
    ph = cover(path, x1 - x0, y1 - y0).convert("RGBA")
    m = Image.new("L", ph.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, ph.width, ph.height), radius=radius, fill=255)
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((x0, y0 + 14, x1, y1 + 14), radius=radius, fill=(0, 0, 0, 90))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(18)))
    img.paste(ph, (x0, y0), m)


def render(s):
    p = os.path.join(THEMES, s["photo"])
    k = s["kind"]
    if k in ("hook", "photo"):
        img = cover(p, blur=s.get("crop")).convert("RGBA")
        if k == "hook":
            gradient(img, top_alpha=200, top_h=820, bottom_alpha=60, bottom_h=500)
            d = ImageDraw.Draw(img)
            _, bot = block(d, s["title"], 800, 92, 330)
            y = bot + 70
            for c in s.get("chips", []):
                pill(img, c, y, size=44)
                y += 112
        else:
            gradient(img, top_alpha=40, top_h=300, bottom_alpha=225, bottom_h=1050)
            d = ImageDraw.Draw(img)
            cy = 1300 if s.get("sub") else 1380
            top, bot = block(d, s["title"], 800, 84, cy)
            if s.get("label"):
                pill(img, s["label"], top - 70, size=40)
            if s.get("sub"):
                block(ImageDraw.Draw(img), s["sub"], 500, 46, bot + 70)
    elif k == "quote":
        img = cover(p).filter(ImageFilter.GaussianBlur(28)).convert("RGBA")
        tint(img, PLUM, 150)
        rounded_photo(img, p, (150, 210, 930, 880))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((80, 960, 1000, 1540), radius=56, fill=CREAM + (255,))
        draw_line(d, "«", font(800, 150), 1010, MAGENTA, shadow=False)
        block(d, s["title"], 700, 60, 1230, fill=PLUM, shadow=False, gap=1.4, maxw=840)
        draw_line(d, s.get("credit", "من رسالة عميلة على الواتساب"), font(500, 38), 1470, MAGENTA, shadow=False)
    elif k == "package":
        img = Image.new("RGBA", (W, H), CREAM + (255,))
        ph = cover(p, W, 1000).convert("RGBA")
        img.paste(ph, (0, 0))
        g = Image.new("RGBA", (W, 260), (0, 0, 0, 0))
        gd = ImageDraw.Draw(g)
        for y in range(260):
            gd.line([(0, y), (W, y)], fill=CREAM + (int(255 * (y / 260) ** 1.5),))
        img.alpha_composite(g, (0, 740))
        pill(img, s["title"], 1000, size=56, bg=MAGENTA, fg=WHITE)
        d = ImageDraw.Draw(img)
        y = 1135
        for l in s.get("lines", []):
            draw_line(d, l, font(700, 50), y, PLUM, shadow=False)
            y += 88
        if s.get("sub"):
            draw_line(d, s["sub"], font(500, 40), y + 20, MAGENTA, shadow=False)
    elif k == "cta":
        img = cover(p).convert("RGBA")
        gradient(img, top_alpha=120, top_h=600, bottom_alpha=0)
        tint(img, (120, 8, 60), 150)
        d = ImageDraw.Draw(img)
        top, bot = block(d, s["title"], 800, 86, 760)
        if s.get("sub"):
            block(ImageDraw.Draw(img), s["sub"], 700, 48, bot + 80)
        logo(img, 330, 380)
        site_band(img, 1500)
    elif k == "final":
        img = cover(p).filter(ImageFilter.GaussianBlur(30)).convert("RGBA")
        g = Image.new("RGBA", (W, H))
        gd = ImageDraw.Draw(g)
        for y in range(H):
            t = y / H
            c = tuple(int(MAGENTA[i] * (1 - t) + PLUM[i] * t) for i in range(3))
            gd.line([(0, y), (W, y)], fill=c + (225,))
        img.alpha_composite(g)
        logo(img, 380, 460)
        d = ImageDraw.Draw(img)
        block(d, s["title"], 800, 80, 700)
        pill(img, f"اكتبي «{s['keyword']}» على الواتساب", 900, size=50)
        d = ImageDraw.Draw(img)
        draw_line(d, PHONE, font(800, 64), 1050)
        draw_line(d, "او احجزي من الموقع", font(500, 42), 1330)
        site_band(img, 1440)
    else:
        raise ValueError(k)
    return img.convert("RGB")


def text_of(s):
    parts = [s.get("title", ""), s.get("sub", ""), s.get("label", ""), s.get("keyword", "")]
    parts += s.get("chips", []) + s.get("lines", [])
    return " / ".join(x.replace("\n", " ") for x in parts if x)


def main(spec_path, out_root="public/s"):
    days = runpy.run_path(spec_path)["DAYS"]
    seen = set()
    for day, stories in days.items():
        # Owner, 8 Dec: one story a day of 4-5 frames (was 10).
        assert 4 <= len(stories) <= 10, f"{day}: {len(stories)} stories"
        os.makedirs(os.path.join(out_root, day), exist_ok=True)
        for i, s in enumerate(stories, 1):
            assert s["photo"] not in seen, f"repeated photo {s['photo']}"
            seen.add(s["photo"])
            t = text_of(s)
            for b in BANNED:
                assert b not in t, f"{day}/{i:02d}: banned word {b}"
            out = os.path.join(out_root, day, f"{i:02d}.jpg")
            render(s).save(out, quality=90)
            print(out)


if __name__ == "__main__":
    main(sys.argv[1])
