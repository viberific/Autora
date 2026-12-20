#!/usr/bin/env python3
"""Draw the two slate slabs: src/assets/stone-charcoal.webp and stone-sandstone.webp.

    python3 scripts/slate-slab.py            # writes both, and each one's portrait cut
    python3 scripts/slate-slab.py --preview  # also writes a whole-slab view and a 1:1 crop of each to /tmp

Each is one large picture of a slab of slate, 4096 x 2560, laid once behind the whole app and scaled to cover
the window (styles.css, "Stone"): it never repeats, so there is no seam and no pattern to spot. 4096 px across
is better than 2x on a 1920 px desktop and 3x on a phone's height.

It is drawn to look like a cleft slate board: an even, matte tone with broad drifts across the slab, and a
fibrous face of short, wavy ridges running with the grain (rising slightly to the right), each lit on top and
shadowed below by a light from above, over a tight grit only seen up close. No blobs, no flecks, nothing
blurred, and far less relief than real stone, so words on it read.

A phone held upright sees only the middle of the slab: scaled to cover a window narrower than 5:8, the picture's
height fills it and its sides are cut off. So each slab also has a portrait cut, the middle 1600 x 2560 of the
same picture (`*-portrait.webp`), which the stylesheet uses below that aspect ratio: the same pixels at the same
sharpness, for about 40% of the download.

Fixed seeds keep it reproducible: change a number below to retune it. Needs numpy and Pillow.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

W, H = 4096, 2560
# The portrait cut: as wide as a 5:8 window shows of the slab, so anything narrower sees only these pixels.
PORTRAIT_W = 1600
OUT = Path(__file__).resolve().parent.parent / "src" / "assets"
KX = np.fft.rfftfreq(W).astype(np.float32)[None, :]
KY = np.fft.fftfreq(H).astype(np.float32)[:, None]


def field(rng, shape) -> np.ndarray:
    """White noise filtered by shape(kx, ky) in the frequency domain: mean 0, std 1."""
    f = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((H, W)).astype(np.float32)) * shape(KX, KY), s=(H, W))
    f -= f.mean()
    return (f / f.std()).astype(np.float32)


def soft(scale):
    """Round, broad features about 1/scale px across."""
    return lambda kx, ky: np.exp(-((kx * kx + ky * ky) / (scale * scale)))


def layered(along, across, angle):
    """Long along the layers, thin across them: the laminations."""
    c, s = np.cos(angle), np.sin(angle)
    return lambda kx, ky: np.exp(-(((kx * c + ky * s) / along) ** 2) - ((((-kx * s + ky * c)) / across) ** 2))


def grit(kx, ky):
    r2 = kx * kx + ky * ky
    return np.exp(-r2 / 0.30**2) * (1 - np.exp(-r2 / 0.05**2))


def sample_rows(f: np.ndarray, dy: np.ndarray) -> np.ndarray:
    """f read at (x, y + dy), linear between rows: bends the layers without scipy."""
    y = np.arange(H, dtype=np.float32)[:, None] + dy
    y0 = np.floor(y)
    t = y - y0
    y0 = np.clip(y0.astype(np.int32), 0, H - 1)
    y1 = np.clip(y0 + 1, 0, H - 1)
    x = np.broadcast_to(np.arange(W)[None, :], (H, W))
    return f[y0, x] * (1 - t) + f[y1, x] * t


def slab(spec) -> Image.Image:
    rng = np.random.default_rng(spec["seed"])
    a = spec["amp"]
    angle = np.deg2rad(spec["tilt"])

    # Every streak wanders a little, and the whole grain sways slowly across the slab.
    bend = field(rng, soft(0.004)) * spec["wander_px"] + field(rng, soft(0.0005)) * spec["sway_px"]

    # The surface as a height map: short, wavy ridges a few px thick and some dozens long, all
    # running with the grain (cleft slate's fibrous face), creases where flakes have split, and a
    # broader swell under them.
    ridges = sample_rows(field(rng, layered(0.012, 0.10, angle)), bend)
    creases = -np.abs(sample_rows(field(rng, layered(0.008, 0.06, angle)), bend))
    swell = sample_rows(field(rng, layered(0.0025, 0.025, angle)), bend)
    height = ridges + a["creases"] * creases + a["swell"] * swell

    # Lit from above and a little to the left: the top of each ridge catches it, the underside
    # is in shadow. That is all the relief is, so the stone stays flat and quiet behind the words.
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5
    relief = np.tanh(-(gx * 0.35 + gy * 0.94) * 5.0) * a["relief"]

    tone = field(rng, soft(0.0006))   # broad light and dark across the slab
    hue = field(rng, soft(0.0005))    # and its colour drifting a little
    g = field(rng, grit)

    lum = relief + a["tone"] * tone + a["grit"] * g
    img = np.empty((H, W, 3), dtype=np.float32)
    for i in range(3):
        img[..., i] = spec["base"][i] + lum + hue * spec["hue"][i]
    return Image.fromarray(np.clip(np.rint(img), 0, 255).astype(np.uint8), "RGB")


SLABS = {
    # Charcoal slate: near black, a breath of cool grey, dark enough for light text at 14:1 or better.
    "stone-charcoal": dict(
        seed=7, base=(25, 26, 28), hue=(-0.3, 0.0, 0.5), tilt=-8.0, wander_px=6, sway_px=24,
        amp=dict(relief=6.0, creases=0.7, swell=0.6, tone=1.8, grit=1.2),
    ),
    # Sand slate: the same stone in a very light sand, a little off white, quiet enough for dark text.
    "stone-sandstone": dict(
        seed=19, base=(241, 236, 227), hue=(0.6, 0.2, -0.6), tilt=-8.0, wander_px=6, sway_px=24,
        amp=dict(relief=4.5, creases=0.7, swell=0.6, tone=1.6, grit=1.0),
    ),
}


def main():
    preview = "--preview" in sys.argv
    for name, spec in SLABS.items():
        im = slab(spec)
        path = OUT / f"{name}.webp"
        if "--portrait-only" not in sys.argv:
            im.save(path, "WEBP", quality=92, method=6)
        left = (W - PORTRAIT_W) // 2
        cut = OUT / f"{name}-portrait.webp"
        im.crop((left, 0, left + PORTRAIT_W, H)).save(cut, "WEBP", quality=92, method=6)
        mean = tuple(np.asarray(im).reshape(-1, 3).mean(0).round(1).tolist())
        print(f"{path.name}: {W}x{H}, {path.stat().st_size // 1024} KB, mean {mean}; {cut.name}: {cut.stat().st_size // 1024} KB")
        if preview:
            im.resize((1280, 800), Image.LANCZOS).save(f"/tmp/{name}-whole.png")
            im.crop((1400, 900, 2424, 1668)).save(f"/tmp/{name}-crop.png")


if __name__ == "__main__":
    main()
