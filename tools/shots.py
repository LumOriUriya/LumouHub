"""Screenshot the opening screen of every public site in the org, for the hub's cards.
Usage: python tools/shots.py <out_dir> <RepoName> [<RepoName> ...]
Writes <out_dir>/<RepoName>.webp (3840x2400, from a 1440x900 viewport at 8/3x) and <out_dir>/manifest.json."""
import sys, json, hashlib, pathlib
from playwright.sync_api import sync_playwright
from PIL import Image

out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
man_path = out / "manifest.json"
manifest = json.loads(man_path.read_text()) if man_path.exists() else {}
with sync_playwright() as p:
    b = p.chromium.launch(args=["--mute-audio"])
    for repo in sys.argv[2:]:
        try:
            ctx = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=3840 / 1440, locale="he-IL",
                                reduced_motion="no-preference")
            pg = ctx.new_page()
            pg.goto(f"https://lumoriuriya.github.io/{repo}/", wait_until="networkidle", timeout=60000)
            pg.wait_for_timeout(4000)          # let hero videos and intro animations settle
            raw = out / f"{repo}.png"
            pg.screenshot(path=str(raw))
            ctx.close()
            im = Image.open(raw).convert("RGB"); raw.unlink()
            w, h = im.size
            im = im.crop((0, 0, w, min(h, w * 10 // 16))).resize((3840, 2400), Image.LANCZOS)
            dest = out / f"{repo}.webp"
            im.save(dest, "WEBP", quality=82, method=6)
            manifest[repo] = hashlib.md5(dest.read_bytes()).hexdigest()[:10]
            print("ok", repo)
        except Exception as e:  # one broken site must not stop the others
            print("skip", repo, e)
    b.close()
man_path.write_text(json.dumps(manifest, indent=1, sort_keys=True))
