"""Generate synthetic placeholder product photos (no real imagery).

Sizes mirror a typical store upload: large camera exports, mixed aspect
ratios (square catalog shots, 4:5 portrait variation shots). JPEG noise
keeps file sizes realistic so image weight shows up in measurements.

Usage: python fixtures/make_images.py <out_dir>
"""
import json
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

CATALOG = json.loads((Path(__file__).parent / "catalog.json").read_text())


def photo(path, w, h, base, accent, label, seed):
    rnd = random.Random(seed)
    img = Image.new("RGB", (w, h), base)
    d = ImageDraw.Draw(img)
    # soft vertical gradient
    for y in range(0, h, 4):
        t = y / h
        c = tuple(int(b * (1 - 0.25 * t) + a * 0.25 * t) for b, a in zip(base, accent))
        d.rectangle([0, y, w, y + 4], fill=c)
    # a simple "garment" silhouette
    cx, top = w // 2, int(h * 0.18)
    bw, bh = int(w * 0.46), int(h * 0.62)
    d.polygon(
        [(cx - bw // 2, top + bh // 6), (cx - bw // 2 - w // 8, top + bh // 3),
         (cx - bw // 2 - w // 16, top + bh // 2.4), (cx - bw // 2, top + bh // 3.2),
         (cx - bw // 2, top + bh), (cx + bw // 2, top + bh), (cx + bw // 2, top + bh // 3.2),
         (cx + bw // 2 + w // 16, top + bh // 2.4), (cx + bw // 2 + w // 8, top + bh // 3),
         (cx + bw // 2, top + bh // 6), (cx + bw // 8, top), (cx - bw // 8, top)],
        fill=accent,
    )
    for _ in range(40):  # texture blobs
        r = rnd.randint(w // 60, w // 18)
        x, y = rnd.randint(0, w), rnd.randint(0, h)
        tone = tuple(min(255, max(0, c + rnd.randint(-28, 28))) for c in accent)
        d.ellipse([x - r, y - r, x + r, y + r], outline=tone, width=max(2, w // 400))
    noise = Image.effect_noise((w, h), 34).convert("RGB")
    img = Image.blend(img, noise, 0.10)
    d = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=max(24, w // 28))
    d.text((w * 0.06, h * 0.9), f"SYNTHETIC FIXTURE - {label}", fill=(255, 255, 255), font=font)
    img.save(path, "JPEG", quality=88)


def main(out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    v = CATALOG["variable_product"]
    for i, (name, spec) in enumerate(v["colors"].items()):
        # 4:5 portrait variation shots (different ratio from the square parent shot)
        photo(out / f"tee-{name.lower()}-portrait.jpg", 1600, 2000, tuple(spec["base"]), tuple(spec["accent"]), f"{v['name']} / {name}", 100 + i)
    for i, name in enumerate(["main", "detail", "back"]):
        photo(out / f"tee-{name}.jpg", 2000, 2000, (226, 222, 214), (74, 86, 96), f"{v['name']} / {name}", 200 + i)
    for i, p in enumerate(CATALOG["simple_products"]):
        photo(out / f"{p['slug']}.jpg", 1400, 1400, tuple(p["base"]), tuple(p["accent"]), p["name"], 300 + i)
    print(f"wrote {len(list(out.glob('*.jpg')))} images to {out}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "fixtures/images")
