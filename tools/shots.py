"""Screenshots and short silent clips of every public site in the org, for the hub's portfolio.
Usage: python tools/shots.py <out_dir> <RepoName> [<RepoName> ...]

Per repo it writes into <out_dir>:
  <Repo>.webp        3840x2400 desktop shot (1440x900 viewport at 8/3x)        - the nightly shot, as before
  <Repo>-s.webp      1600x1000 copy of it for cards on small screens (downscaled, never upscaled)
  <Repo>-m.webp      3840 wide 9:16 mobile shot (390x844 viewport at 3840/390x, touch, cropped 9:16)
  <Repo>-m-s.webp    1080 wide copy of the mobile shot for phones
  clips/<Repo>.webm|mp4      silent 7 s desktop clip (page opens, then a slow scroll)
  clips/<Repo>-m.webm|mp4    silent 7 s mobile clip
and manifest.json: {repo: {"v": hash, "m": hash, "clip": hash, "clipM": hash}}.
The hub still reads the old format {repo: "hash"}.

Clips are only made when a repo has none yet, or when CLIPS=all is set (the manual workflow run), so the
nightly job does not add ~4 MB of new video per site to the repo every night.
ffmpeg (on PATH, or FFMPEG=<path>) trims the loading second and encodes H.264 mp4 + VP9 webm without audio.
Without ffmpeg the raw Playwright webm is kept as is."""
import sys, os, json, hashlib, pathlib, shutil, subprocess, tempfile
from playwright.sync_api import sync_playwright
from PIL import Image

out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
clips_dir = out / "clips"; clips_dir.mkdir(exist_ok=True)
man_path = out / "manifest.json"
manifest = json.loads(man_path.read_text()) if man_path.exists() else {}
ALL_CLIPS = os.environ.get("CLIPS") == "all"
FFMPEG = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
SKIP_CLIPS = os.environ.get("CLIPS") == "none"


def open_site(pg, repo):
    """Load the live site. Sites that stream scroll-film frames never go network-idle: wait for "load",
    then up to 15 s for quiet, and go on either way."""
    key = os.environ.get("SHOTS_KEY", "")   # the demos are behind a login; the key goes to lumgate.com only
    pg.route("https://lumgate.com/**", lambda r: r.continue_(headers={**r.request.headers, "x-lumgate-shots": key}))
    pg.goto(f"https://lumgate.com/{repo}/", wait_until="load", timeout=60000)
    try:
        pg.wait_for_load_state("networkidle", timeout=15000)
    except Exception:
        pass


def h(p):
    return hashlib.md5(pathlib.Path(p).read_bytes()).hexdigest()[:10]


def entry(repo):
    e = manifest.get(repo)
    return e if isinstance(e, dict) else ({"v": e} if e else {})


def save_webp(im, dest, w, q):
    if im.width > w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    im.save(dest, "WEBP", quality=q, method=6)


def shoot_desktop(b, repo):
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=3840 / 1440, locale="he-IL",
                        reduced_motion="no-preference")
    pg = ctx.new_page()
    open_site(pg, repo)
    pg.wait_for_timeout(4000)          # let hero videos and intro animations settle
    raw = out / f"{repo}.png"
    pg.screenshot(path=str(raw))
    ctx.close()
    im = Image.open(raw).convert("RGB"); raw.unlink()
    w, hh = im.size
    im = im.crop((0, 0, w, min(hh, w * 10 // 16))).resize((3840, 2400), Image.LANCZOS)
    im.save(out / f"{repo}.webp", "WEBP", quality=82, method=6)
    save_webp(im, out / f"{repo}-s.webp", 1600, 84)


def shoot_mobile(b, repo):
    ctx = b.new_context(viewport={"width": 390, "height": 693}, device_scale_factor=3840 / 390, locale="he-IL",
                        is_mobile=True, has_touch=True, reduced_motion="no-preference")
    pg = ctx.new_page()
    open_site(pg, repo)
    pg.wait_for_timeout(4000)
    raw = out / f"{repo}-m.png"
    pg.screenshot(path=str(raw))
    ctx.close()
    im = Image.open(raw).convert("RGB"); raw.unlink()
    w, hh = im.size
    im = im.crop((0, 0, w, min(hh, w * 16 // 9)))
    if im.width != 3840:
        im = im.resize((3840, round(im.height * 3840 / im.width)), Image.LANCZOS)
    im.save(out / f"{repo}-m.webp", "WEBP", quality=80, method=6)
    save_webp(im, out / f"{repo}-m-s.webp", 1080, 84)


def cv2_pipe(src, webm):
    """An ffmpeg without a VP8 decoder (Playwright's own build, on a local Windows run): OpenCV decodes the
    recording and pipes raw frames into ffmpeg, which encodes the same 7 s as VP9."""
    import cv2
    cap = cv2.VideoCapture(str(src))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    fps = 25 if fps > 60 else fps
    # Playwright's ffmpeg reads only an image2pipe of JPEG frames (that is how Playwright itself feeds it)
    enc = subprocess.Popen([FFMPEG, "-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", str(fps),
                            "-i", "pipe:0", "-an", "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "36",
                            "-row-mt", "1", "-pix_fmt", "yuv420p", str(webm)], stdin=subprocess.PIPE)
    i = n = 0
    while n < int(7 * fps):
        ok, fr = cap.read()
        if not ok:
            break
        i += 1
        if i <= int(1.2 * fps) or (n == 0 and float(fr.std()) < 4):   # loading second / white loader frames
            continue
        enc.stdin.write(cv2.imencode('.jpg', fr, [cv2.IMWRITE_JPEG_QUALITY, 95])[1].tobytes()); n += 1
    enc.stdin.close(); enc.wait(); cap.release()
    return enc.returncode == 0 and n > 0


def record(b, repo, mobile):
    """7 s of the live site: 1 s still, then a slow scroll down. Silent (the browser is muted, no audio track)."""
    vw, vh = (390, 693) if mobile else (1440, 900)
    tmp = pathlib.Path(tempfile.mkdtemp())
    ctx = b.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=2 if mobile else 1,
                        is_mobile=mobile, has_touch=mobile, locale="he-IL", reduced_motion="no-preference",
                        record_video_dir=str(tmp), record_video_size={"width": vw, "height": vh})
    pg = ctx.new_page()
    open_site(pg, repo)
    pg.wait_for_timeout(int(os.environ.get("CLIP_WAIT", "3500")))   # past the site's loader
    for _ in range(50):                 # ~5 s of smooth scrolling through the opening chapters
        if mobile:
            pg.evaluate(f"window.scrollBy(0,{vh * 0.045})")
        else:
            pg.mouse.wheel(0, vh * 0.045)
        pg.wait_for_timeout(100)
    pg.wait_for_timeout(600)
    video = pg.video
    ctx.close()
    src = pathlib.Path(video.path())
    name = f"{repo}-m" if mobile else repo
    webm, mp4 = clips_dir / f"{name}.webm", clips_dir / f"{name}.mp4"
    for f in (webm, mp4):
        if f.exists():
            f.unlink()
    done = False
    if FFMPEG:
        # drop the loading second, keep 7 s, no audio
        common = [FFMPEG, "-y", "-loglevel", "error", "-ss", "1.2", "-i", str(src), "-t", "7", "-an"]
        done = subprocess.run(common + ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "36", "-row-mt", "1",
                                        "-pix_fmt", "yuv420p", str(webm)]).returncode == 0
        if done:
            r = subprocess.run(common + ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26", "-preset", "slow",
                                         "-movflags", "+faststart", str(mp4)])
            if r.returncode != 0 and mp4.exists():
                mp4.unlink()
        else:
            try:
                done = cv2_pipe(src, webm)
            except Exception as ex:
                print("cv2 pipe failed", ex)
    if not done:
        shutil.copyfile(src, webm)
    shutil.rmtree(tmp, ignore_errors=True)
    if blank(webm):
        webm.unlink(); mp4.unlink() if mp4.exists() else None
        raise RuntimeError("blank clip (the site was still loading)")
    return webm


def poster(webm, dest):
    """The card's poster: the fullest frame 1.5-3.5 s into the clip (past any loader), never a flat loading screen."""
    import cv2
    c = cv2.VideoCapture(str(webm)); fps = c.get(cv2.CAP_PROP_FPS) or 25; fps = 25 if fps > 60 else fps
    frames = []
    while True:
        ok, fr = c.read()
        if not ok:
            break
        frames.append(fr)
    c.release()
    if not frames:
        return False
    sd = [float(x.std()) for x in frames]; ref = sorted(sd)[len(sd) // 2]
    lo, hi = min(int(1.5 * fps), len(frames) - 1), min(int(3.5 * fps), len(frames))
    i = max(range(lo, max(hi, lo + 1)), key=lambda j: sd[j])   # the fullest frame between 1.5 and 3.5 s
    while i < len(frames) - 1 and sd[i] < 0.7 * ref:
        i += 1
    Image.fromarray(cv2.cvtColor(frames[i], cv2.COLOR_BGR2RGB)).save(dest, "WEBP", quality=84, method=6)
    return True


def blank(f):
    """A clip whose middle frame is one flat colour is a loading screen, not the site."""
    try:
        import cv2
    except ImportError:
        return False
    c = cv2.VideoCapture(str(f)); n = int(c.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    c.set(cv2.CAP_PROP_POS_FRAMES, max(0, n // 2)); ok, fr = c.read(); c.release()
    return bool(ok) and float(fr.std()) < 4


with sync_playwright() as p:
    b = p.chromium.launch(args=["--mute-audio", "--autoplay-policy=no-user-gesture-required"])
    for repo in sys.argv[2:]:
        e = entry(repo)
        try:
            shoot_desktop(b, repo)
            e["v"] = h(out / f"{repo}.webp")
            e["s"] = 1                          # the 1600 wide copy exists
            print("ok", repo)
        except Exception as ex:  # one broken site must not stop the others
            print("skip", repo, ex)
            continue
        try:
            shoot_mobile(b, repo)
            e["m"] = h(out / f"{repo}-m.webp")
        except Exception as ex:
            print("skip mobile", repo, ex)
        if not SKIP_CLIPS:
            for mobile, key in ((False, "clip"), (True, "clipM")):
                name = f"{repo}-m" if mobile else repo
                have = (clips_dir / f"{name}.webm").exists()
                if have and not ALL_CLIPS and e.get(key):
                    continue
                try:
                    e[key] = h(record(b, repo, mobile))
                    if not mobile and poster(clips_dir / f"{name}.webm", clips_dir / f"{name}-p.webp"):
                        e["clipP"] = h(clips_dir / f"{name}-p.webp")
                    if (clips_dir / f"{name}.mp4").exists():
                        e[key + "Mp4"] = 1
                except Exception as ex:
                    print("skip clip", name, ex)
        manifest[repo] = e
    b.close()
man_path.write_text(json.dumps(manifest, indent=1, sort_keys=True))
