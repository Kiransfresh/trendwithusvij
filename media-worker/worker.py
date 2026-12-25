"""Finds the downloadable file behind a public page, with yt-dlp, on services that permit downloads.

The Node queue worker asks over a signed HTTP call and then fetches the file itself, so size limits, progress,
cancelling, retries, storage and the check of the finished file stay in one place. No media passes through here and
nothing is written to disk. Each question runs in its own short process without any of the server's secrets.
"""
import hashlib
import hmac
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

# Only services that offer their files for download. Others are refused here even if the caller asks for them.
SITES = {
    "INTERNET_ARCHIVE": {"extractor": "ArchiveOrg", "hosts": ("archive.org",)},
    "MEDIA_CCC": {"extractor": "CCC", "hosts": ("media.ccc.de",)},
    # Anyone can run a PeerTube server, so the administration decides which hosts are trusted.
    "PEERTUBE": {"extractor": "PeerTube", "hosts": None},
}
TIMEOUT = int(os.environ.get("MEDIA_JOB_TIMEOUT", "40"))
SLOTS = threading.BoundedSemaphore(int(os.environ.get("MEDIA_WORKER_CONCURRENCY", "2")))
VIDEO, AUDIO = {"mp4", "webm", "mov", "m4v", "mkv"}, {"mp3", "m4a", "ogg", "opus", "wav", "flac", "aac"}


class Refused(Exception):
    def __init__(self, code, message, transient=False):
        super().__init__(message)
        self.answer = {"error": {"code": code, "message": message, "transient": transient}}


def log(level, msg, **more):
    print(json.dumps({"level": level, "time": int(time.time() * 1000), "service": "media-worker", "msg": msg, **more}), flush=True)


def check_url(site, url):
    try:
        u = urlsplit(url)
        host, port = (u.hostname or "").rstrip("."), u.port
    except ValueError:
        raise Refused("INVALID_URL", "This is not a valid link.") from None
    if u.scheme != "https" or port or u.username or u.password or "." not in host or len(url) > 4000 or re.search(r"[\s\x00-\x1f]", url):
        raise Refused("INVALID_URL", "This is not a valid link.")
    allowed = SITES[site]["hosts"]
    if allowed and not any(host == h or host == "www." + h for h in allowed):
        raise Refused("PLATFORM_NOT_PERMITTED", "This service is not on the list of services that permit downloads.")
    return u


def only_public_addresses():
    """Every connection of this process resolves its name here, so private addresses are never reached."""
    real = socket.getaddrinfo

    def guarded(host, *a, **k):
        found = real(host, *a, **k)
        for f in found:
            ip = ipaddress.ip_address(f[4][0].split("%")[0])
            ip = getattr(ip, "ipv4_mapped", None) or ip
            if not ip.is_global or ip.is_multicast:
                raise OSError("BLOCKED_ADDRESS")
        return found

    socket.getaddrinfo = guarded


def pick(formats, best_height=1440):
    """The best single file that needs no joining and no player: plain https, not protected."""
    good = []
    for f in formats:
        url = f.get("url") or ""
        ext = (f.get("ext") or urlsplit(url).path.rpartition(".")[2]).lower()
        if url.startswith("http://"):
            url = "https://" + url[7:]
        if not url.startswith("https://") or f.get("has_drm") or f.get("protocol") not in (None, "http", "https"):
            continue
        if ext not in VIDEO | AUDIO or f.get("acodec") == "none" and ext in VIDEO:
            continue
        sound_only = ext in AUDIO or f.get("vcodec") == "none"
        h = f.get("height") or 0
        rank = (not sound_only, h <= best_height, h if h <= best_height else -h, ext == "mp4", f.get("preference") or 0, f.get("tbr") or f.get("abr") or 0)
        good.append((rank, {"url": url, "ext": ext, "kind": "AUDIO" if sound_only else "VIDEO", "height": h or None, "sizeBytes": f.get("filesize")}))
    return max(good, key=lambda g: g[0])[1] if good else None


def find(site, url):
    """Runs in the child process."""
    only_public_addresses()
    import yt_dlp
    from yt_dlp.utils import DownloadError, ExtractorError, GeoRestrictedError, UnsupportedError

    key = SITES[site]["extractor"]
    ie = yt_dlp.extractor.get_info_extractor(key)
    if not ie.working():
        raise Refused("EXTRACTOR_BROKEN", "This service cannot be read at the moment. Please try again later.", True)
    if site == "PEERTUBE":
        host, video = urlsplit(url).hostname, re.search(r"/(?:w|videos/(?:watch|embed))/([\w-]{8,64})", urlsplit(url).path)
        if not video:
            raise Refused("UNSUPPORTED_LINK", "Paste the link of one video.")
        url = f"peertube:{host}:{video[1]}"
    if not (ie.suitable(url) or site == "PEERTUBE"):
        raise Refused("UNSUPPORTED_LINK", "Paste the link of one video or recording.")

    quiet = type("Quiet", (), {m: staticmethod(lambda *_: None) for m in ("debug", "info", "warning", "error")})()
    options = {"quiet": True, "logger": quiet, "noplaylist": True, "socket_timeout": 12, "retries": 1, "extractor_retries": 1, "cachedir": False, "proxy": "", "allowed_extractors": [re.escape(ie.IE_NAME)], "skip_download": True, "usenetrc": False}
    with yt_dlp.YoutubeDL(options) as y:
        try:
            if site == "PEERTUBE":
                meta = json.load(y.urlopen(f"https://{host}/api/v1/videos/{video[1]}"))
                if meta.get("downloadEnabled") is False:
                    raise Refused("DOWNLOADS_OFF", "The creator has not allowed downloads of this video.")
            info = y.extract_info(url, download=False, process=False, ie_key=key)
        except Refused:
            raise
        except Exception as e:  # noqa: BLE001 - every failure must become one clear answer
            raise explain(e, (DownloadError, ExtractorError, GeoRestrictedError, UnsupportedError)) from None
    entries = list(info["entries"])[:3] if info.get("entries") else []
    formats = info.get("formats") or ([info] if info.get("url") else [])
    if not formats and len(entries) == 1:
        info = {**info, **{k: v for k, v in entries[0].items() if v}}
        formats = info.get("formats") or [info]
    if not formats and entries:
        raise Refused("SEVERAL_FILES", "This page holds several files. Paste the direct link of the one you need.")
    if site == "PEERTUBE":
        # The addresses behind the "Download" button of the page. Newer servers also list files without sound.
        files = (meta.get("files") or []) + [x for p in meta.get("streamingPlaylists") or [] for x in p.get("files") or []]
        formats = [{"url": x["fileDownloadUrl"], "height": (x.get("resolution") or {}).get("id"), "filesize": x.get("size")} for x in files if x.get("fileDownloadUrl") and x.get("hasAudio") is not False and x.get("hasVideo") is not False] or formats
    if info.get("is_live"):
        raise Refused("LIVE", "A live stream cannot be saved.")
    best = pick(formats)
    if not best:
        raise Refused("NO_PLAIN_FILE", "This page offers no single file that can be downloaded.")
    creator = next((c for c in (info.get("creator"), info.get("uploader"), info.get("channel")) if c and "@" not in str(c)), None)
    thumb = info.get("thumbnail") or next((t.get("url") for t in reversed(info.get("thumbnails") or [])), None)
    return {**best, "title": str(info.get("title") or "")[:200] or None, "author": str(creator)[:191] if creator else None, "thumbnailUrl": thumb if str(thumb).startswith("https://") else None, "license": info.get("license")}


def explain(e, _known):
    text = str(e)
    cause = getattr(e, "cause", None) or (e.exc_info[1] if getattr(e, "exc_info", None) else None)
    status = getattr(e, "status", None) or getattr(cause, "status", None)
    if "BLOCKED_ADDRESS" in text or "BLOCKED_ADDRESS" in str(cause):
        return Refused("BLOCKED_ADDRESS", "This address cannot be reached from our service.")
    if status in (404, 410) or re.search(r"not found|does not exist|no longer available", text, re.I):
        return Refused("SOURCE_NOT_FOUND", "There is no public media at this link.")
    if status in (401, 403) or re.search(r"private|log ?in|sign in|password|not available (?:in|from) your", text, re.I):
        return Refused("SOURCE_DENIED", "The source does not allow access to this media.")
    if status and 400 <= status < 500 and status != 429:
        return Refused("SOURCE_NOT_FOUND", "There is no public media at this link.")
    return Refused("SOURCE_UNREACHABLE", "The source did not give a usable answer.", True)


def run(site, url):
    """Asks in a separate process that can be stopped and that knows none of our keys."""
    env = {k: os.environ[k] for k in ("PATH", "SYSTEMROOT", "LANG", "PYTHONPATH", "SSL_CERT_FILE") if k in os.environ}
    try:
        p = subprocess.run([sys.executable, os.path.abspath(__file__), "--find"], input=json.dumps({"site": site, "url": url}), capture_output=True, text=True, timeout=TIMEOUT, env=env, encoding="utf-8")
        return json.loads(p.stdout)
    except subprocess.TimeoutExpired:
        return Refused("SOURCE_UNREACHABLE", "The source took too long to answer.", True).answer
    except ValueError:
        log("error", "finder failed", code=p.returncode, detail=p.stderr[-300:])
        return Refused("SOURCE_UNREACHABLE", "The source did not give a usable answer.", True).answer


def support():
    import yt_dlp

    out = {}
    for code, s in SITES.items():
        try:
            out[code] = yt_dlp.extractor.get_info_extractor(s["extractor"]).working()
        except KeyError:
            out[code] = False
    return {"version": yt_dlp.version.__version__, "sites": out}


def signature(secret, stamp, body):
    return hmac.new(secret.encode(), stamp.encode() + b"." + body, hashlib.sha256).hexdigest()


def serve():
    secret = os.environ.pop("MEDIA_WORKER_SECRET", "")
    if len(secret) < 32:
        sys.exit("MEDIA_WORKER_SECRET must have at least 32 characters.")
    status, started = support(), time.time()
    counts = {"done": 0, "refused": 0}

    class Handler(BaseHTTPRequestHandler):
        timeout = 15
        server_version, sys_version = "media-worker", ""

        def answer(self, code, value):
            raw = json.dumps(value).encode()
            self.send_response(code)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, *_):
            pass

        def do_GET(self):
            if self.path != "/health":
                return self.answer(404, {})
            self.answer(200, {"status": "ok", "uptimeSeconds": int(time.time() - started), **status, **counts})

        def do_POST(self):
            size = int(self.headers.get("content-length") or 0) if (self.headers.get("content-length") or "").isdigit() else 0
            if self.path != "/find" or not 0 < size <= 10_000:
                return self.answer(404, {})
            body, stamp = self.rfile.read(size), self.headers.get("x-time") or ""
            fresh = stamp.isdigit() and abs(time.time() - int(stamp)) < 60
            if not fresh or not hmac.compare_digest(signature(secret, stamp, body), self.headers.get("x-signature") or ""):
                return self.answer(401, {})
            begun, site, host = time.time(), None, None
            try:
                q = json.loads(body)
                site, url = q["site"], q["url"]
                if site not in SITES:
                    raise Refused("PLATFORM_NOT_PERMITTED", "This service is not on the list of services that permit downloads.")
                host = check_url(site, url).hostname
                if not SLOTS.acquire(timeout=20):
                    raise Refused("SOURCE_UNREACHABLE", "The service is busy. Please try again.", True)
                try:
                    r = run(site, url)
                finally:
                    SLOTS.release()
            except Refused as e:
                r = e.answer
            except (ValueError, KeyError, TypeError, AttributeError):
                return self.answer(400, {})
            bad = r.get("error")
            counts["refused" if bad else "done"] += 1
            log("warn" if bad else "info", "find", site=site, host=host, ms=int((time.time() - begun) * 1000), result=bad["code"] if bad else r["kind"])
            self.answer(200, r)

    address = (os.environ.get("MEDIA_WORKER_HOST", "127.0.0.1"), int(os.environ.get("MEDIA_WORKER_PORT", "4320")))
    log("info", "media worker started", version=status["version"], sites=status["sites"])
    ThreadingHTTPServer(address, Handler).serve_forever()


if __name__ == "__main__":
    if sys.argv[1:] == ["--find"]:
        sys.stdout.reconfigure(encoding="utf-8")
        job = json.loads(sys.stdin.read())
        try:
            result = find(job["site"], job["url"])
        except Refused as refused:
            result = refused.answer
        print(json.dumps(result))
    else:
        serve()
