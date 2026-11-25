import argparse
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
GARMENTS = HERE.parents[1] / "public" / "garments"
os.environ.setdefault("U2NET_HOME", str(HERE / "models"))

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageCms, ImageOps
from rembg import new_session, remove
from rembg.bg import decontaminate_cutout

# Commercial-friendly licenses only: u2net and isnet are Apache-2.0, BiRefNet is MIT. Never bria-rmbg (CC BY-NC).
# birefnet-general is the default: the lite variant filled tee-white's neck opening with background,
# isnet punched holes in the madras check and the jersey piping, u2net left soft light halos.
MODELS = ["birefnet-general", "birefnet-general-lite", "isnet-general-use", "u2net"]
MAX_SIDE = 2048
PAD = 16
ALPHA_MIN = 8
EXT = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
RETRY = {429, 500, 502, 503, 504}


def download(url: str, folder: Path) -> Path:
    for attempt in range(6):
        wait = 5 * 2**attempt
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "garment-prep/1.0"})
            with urllib.request.urlopen(req, timeout=120) as res:
                kind = res.headers.get_content_type()
                if kind not in EXT:
                    raise SystemExit(f"unexpected content type {kind} from {url}")
                data = res.read()
            path = folder / f"source.{EXT[kind]}"
            tmp = path.with_name(path.name + ".part")
            tmp.write_bytes(data)
            tmp.replace(path)
            return path
        except urllib.error.HTTPError as e:
            if e.code not in RETRY or attempt == 5:
                raise
            after = e.headers.get("Retry-After", "")
            wait = int(after) if after.isdigit() else wait
            print(f"  HTTP {e.code}, retrying in {wait} s")
        except (urllib.error.URLError, TimeoutError) as e:
            if attempt == 5:
                raise
            print(f"  {e}, retrying in {wait} s")
        time.sleep(wait)
    raise AssertionError


def make_cutout(src: Path, crop, session) -> Image.Image:
    img = Image.open(src)
    icc = img.info.get("icc_profile")
    img = ImageOps.exif_transpose(img).convert("RGB")
    if icc:
        img = ImageCms.profileToProfile(img, ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile("sRGB"))
    if crop:
        x, y, w, h = crop
        img = img.crop((x, y, x + w, y + h))
    mask = np.asarray(remove(img, session=session, only_mask=True).convert("L"))
    ys, xs = np.nonzero(mask >= ALPHA_MIN)
    if len(xs) == 0:
        raise SystemExit(f"{src}: background removal found no garment")
    box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    scale = min(1.0, (MAX_SIDE - 2 * PAD) / max(box[2] - box[0], box[3] - box[1]))
    size = (round((box[2] - box[0]) * scale), round((box[3] - box[1]) * scale))
    rgb = img.crop(box).resize(size, Image.Resampling.LANCZOS)
    alpha = Image.fromarray(mask).crop(box).resize(size, Image.Resampling.LANCZOS)
    out = Image.new("RGBA", (size[0] + 2 * PAD, size[1] + 2 * PAD), (0, 0, 0, 0))
    out.paste(decontaminate_cutout(rgb, alpha), (PAD, PAD))
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Download garment sources and cut out their backgrounds.")
    parser.add_argument("ids", nargs="*", help="garment ids (default: all)")
    parser.add_argument("--force", action="store_true", help="regenerate existing cutout.png")
    parser.add_argument("--discard-edits", action="store_true", help="allow --force on garments that already have anchors or polygons")
    parser.add_argument("--model", choices=MODELS, default=MODELS[0])
    args = parser.parse_args()

    files = sorted(GARMENTS.glob("*/garment.json"))
    known = {f.parent.name for f in files}
    unknown = [i for i in args.ids if i not in known]
    if unknown:
        sys.exit(f"unknown garment ids: {', '.join(unknown)}")
    if args.ids:
        files = [f for f in files if f.parent.name in args.ids]

    session = None
    for file in files:
        folder = file.parent
        g = json.loads(file.read_text())
        print(f"{folder.name}:")

        src = next(folder.glob("source.*"), None)
        if src is None or src.suffix == ".part":
            t = time.perf_counter()
            src = download(g["source"]["image"], folder)
            print(f"  downloaded {src.name} ({src.stat().st_size / 1e6:.1f} MB, {time.perf_counter() - t:.1f} s)")

        cut = folder / "cutout.png"
        if cut.exists() and args.force and (g["anchors"] or g["layers"] or g["erase"]) and not args.discard_edits:
            print("  has anchors or polygons in cutout pixels; not regenerated (add --discard-edits to force)")
            continue
        if cut.exists() and not args.force:
            print("  cutout.png exists, skipped (use --force to regenerate)")
            if g["image"] is not None:
                continue
            with Image.open(cut) as im:
                out_size = im.size
        else:
            if session is None:
                opts = ort.SessionOptions()
                # The arena keeps ~2 GB extra resident and pushed BiRefNet into swap on the 14 GB PC.
                opts.enable_cpu_mem_arena = False
                session = new_session(args.model, sess_opts=opts)
            t = time.perf_counter()
            out = make_cutout(src, g["crop"], session)
            out.save(cut)
            out_size = out.size
            print(f"  cutout.png {out_size[0]}x{out_size[1]} ({args.model}, {time.perf_counter() - t:.1f} s)")

        old = g["image"]
        if old and (old["width"], old["height"]) != out_size:
            print(f"  WARNING: size changed from {old['width']}x{old['height']}, anchors and polygons need checking")
        g["image"] = {"file": "cutout.png", "width": out_size[0], "height": out_size[1]}
        if g["status"] == "source":
            g["status"] = "cutout"
        file.write_text(json.dumps(g, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
