"""The picture on /assets/golf: a real summer photo of the course, with the colors enhanced and everything outside it blurred.

Photo: the federal NAIP flight of August 23, 2023 (30 cm, public domain), cropped to `aerial.bounds` in golf.yaml. Nothing is
added or moved: grass is pushed toward green, the traced greens, fairways and bunkers in golf.yaml get a cleaner color with the
photo's own light and shade, and what lies outside the town's parcel is blurred and faded. The page says so under the picture.

Run:  python scripts/research/golf_aerial.py            (needs pillow, numpy and pyyaml; one request, about a minute)
      python scripts/research/golf_aerial.py raw.png    keeps the untouched photo there and reuses it next time
"""
import io
import json
import math
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import yaml
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SERVICE = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage"
WIDTH = 2600   # wide enough to stay sharp when the page moves in on a hole

aerial = yaml.safe_load((ROOT / "towns/southborough-ma/golf.yaml").read_text())["aerial"]
west, south, east, north = aerial["bounds"]
R = 6378137
mx, my = (lambda lon: R * math.radians(lon)), (lambda lat: R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))
HEIGHT = round(WIDTH * (my(north) - my(south)) / (mx(east) - mx(west)))
# Drawn by hand on a 2000-wide picture. HIDE is blurred though it is inside the parcel line: a neighbor's house the line clips, and parked cars.
WATER = [[(118, 640), (150, 690), (180, 760), (260, 860), (350, 950), (430, 1020), (490, 1080), (530, 1140), (548, 1200), (575, 1599), (350, 1599), (270, 1560),
          (180, 1430), (140, 1280), (110, 1150), (50, 1080), (0, 1010), (0, 745), (60, 720), (95, 690)],
         [(599, 1240), (640, 1260), (700, 1310), (760, 1360), (850, 1390), (940, 1440), (1020, 1500), (1100, 1599), (612, 1599)],
         [(2000, 1060), (1960, 1120), (1870, 1170), (1940, 1210), (1980, 1280), (2000, 1330)]]
HIDE = [[(1125, 235), (1270, 235), (1262, 288), (1200, 324), (1156, 324), (1146, 312), (1140, 285)], [(770, 0), (868, 0), (868, 196), (812, 212), (790, 200)]]
u = WIDTH / 2000   # sizes below are in pixels of a 2000-wide picture


def px(p):
    return ((mx(p[0]) - mx(west)) / (mx(east) - mx(west)) * WIDTH, (my(north) - my(p[1])) / (my(north) - my(south)) * HEIGHT)


def mask(shapes, grow=0.0, soft=1.0):
    im = Image.new("L", (WIDTH, HEIGHT), 0)
    d = ImageDraw.Draw(im)
    for s in shapes:
        pts = [px(p) for p in s]
        d.polygon(pts, fill=255)
        if grow:
            d.line(pts + pts[:2], fill=255, width=round(2 * grow * u), joint="curve")
    return np.asarray(im.filter(ImageFilter.GaussianBlur(soft * u)), dtype=np.float32)[..., None] / 255


def drawn(shapes, soft):
    im = Image.new("L", (WIDTH, HEIGHT), 0)
    for s in shapes:
        ImageDraw.Draw(im).polygon([(x * u, y * u) for x, y in s], fill=255)
    return np.asarray(im.filter(ImageFilter.GaussianBlur(soft * u)), dtype=np.float32)[..., None] / 255


def blur(a, r):
    return np.asarray(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r * u)), dtype=np.float32)


def step(x, lo, hi):
    return np.clip((x - lo) / (hi - lo), 0, 1)


def mix(a, b, t):
    return a * (1 - t) + b * t


q = {"bbox": f"{mx(west)},{my(south)},{mx(east)},{my(north)}", "bboxSR": 3857, "imageSR": 3857, "size": f"{WIDTH},{HEIGHT}", "format": "png",
     "bandIds": "0,1,2", "mosaicRule": json.dumps({"where": "Name = 'm_4207144_se_19_030_20230823'"}), "f": "image"}
kept = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if kept and kept.exists():
    raw = kept.read_bytes()
else:
    with urllib.request.urlopen(f"{SERVICE}?{urllib.parse.urlencode(q)}", timeout=120) as r:
        raw = r.read()
    if kept:
        kept.write_bytes(raw)
photo = np.asarray(Image.open(io.BytesIO(raw)).convert("RGB"), dtype=np.float32)

light = photo @ np.array([0.3, 0.59, 0.11], dtype=np.float32)
light = light[..., None]
near = blur(np.repeat(light, 3, 2), 5)[..., :1]   # the light around each pixel, to tell woods from grass
detail = light - blur(np.repeat(light, 3, 2), 9)[..., :1]
gray = photo.max(2, keepdims=True) - photo.min(2, keepdims=True)

# Inside: woods deep green, grass fresh green, and paths, roofs and sand left as they are.
woods = 1 - step(near, 88, 112)
hard = np.maximum(step(light, 168, 190), step(light, 125, 145) * (1 - step(gray, 18, 30)))
tree = np.array([58, 100, 48], np.float32) * (light / 78) ** 0.95 + np.array([4, 10, 4], np.float32)
rough = np.array([108, 145, 76], np.float32) * (light / 128) ** 0.75
grass = mix(photo, rough, 0.72)
inside = mix(mix(grass, mix(photo, tree, 0.8), woods), photo * 1.05, hard * (1 - woods))

fair = mask([f["shape"] for f in aerial["fairways"]], soft=1.6)
inside = mix(inside, np.array([136, 180, 92], np.float32) + detail * 0.9, fair * (1 - hard) * (1 - woods) * 0.85)
greens = [g["shape"] for g in aerial["greens"]]
inside = mix(inside, np.array([76, 126, 62], np.float32) + detail * 0.8, mask(greens, 5, 1.4) * 0.8)
inside = mix(inside, np.array([164, 212, 122], np.float32) + detail * 0.5, mask(greens, 0, 0.8) * 0.95)

# Bunkers: the pale sand found around each traced point, with a thin shaded lip.
yy, xx = np.mgrid[0:HEIGHT, 0:WIDTH]
sand = np.zeros((HEIGHT, WIDTH), np.float32)
smooth = blur(np.repeat(light, 3, 2), 0.8)[..., 0]
for b in aerial["bunkers"]:
    x, y = px(b["at"])
    close = np.hypot(xx - x, yy - y) < 17 * u
    top, base = np.percentile(smooth[close], [97, 40])
    sand = np.maximum(sand, close * step(smooth, base + (top - base) * 0.42, base + (top - base) * 0.62))
lip = np.asarray(Image.fromarray((sand * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * round(1.6 * u) + 1)).filter(ImageFilter.GaussianBlur(0.8 * u)), np.float32)[..., None] / 255
inside = mix(inside, np.array([70, 112, 52], np.float32), lip * 0.75)
inside = mix(inside, np.array([247, 233, 196], np.float32) + detail * 0.15, sand[..., None])

# Outside: blurred and faded, with the reservoir kept blue so it still reads as water.
far = blur(photo, 11)
water = drawn(WATER, 6)
tone = far.mean(2, keepdims=True)
outside = mix(mix(far, tone, 0.35), np.array([222, 229, 214], np.float32), 0.42)
outside = mix(outside, np.array([134, 172, 196], np.float32) + (tone - 45) * 0.12, water * 0.92)

parcels = json.loads((ROOT / "web/content/assets/parcels.json").read_text())
rings = next(p for p in parcels["parcels"] if p["id"] == aerial["parcel"])["rings"]
course = np.maximum(mask(rings, 3, 3), mask(greens, 12, 3)) * (1 - drawn(HIDE, 3))
out = ROOT / "web/src/app/assets/golf/course.webp"
Image.fromarray(np.clip(mix(outside, inside, course), 0, 255).astype(np.uint8)).save(out, quality=72, method=6)
print(out, (WIDTH, HEIGHT), out.stat().st_size // 1024, "KB")
