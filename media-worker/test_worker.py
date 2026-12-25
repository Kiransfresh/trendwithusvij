"""python -m unittest discover media-worker   (needs the packages in requirements.txt; does not use the network)"""
import http.client
import json
import os
import socket
import subprocess
import sys
import time
import unittest
from unittest import mock

import worker

SECRET = "s" * 32


class Rules(unittest.TestCase):
    def refused(self, site, url):
        with self.assertRaises(worker.Refused) as e:
            worker.check_url(site, url)
        return e.exception.answer["error"]["code"]

    def test_addresses(self):
        worker.check_url("INTERNET_ARCHIVE", "https://archive.org/details/x")
        for bad in ("http://archive.org/x", "https://a:b@archive.org/x", "https://archive.org:8443/x", "https://archive.org/a b", "file:///etc/passwd", "https://localhost/w/12345678"):
            self.assertEqual(self.refused("INTERNET_ARCHIVE", bad), "INVALID_URL")
        for other in ("https://www.youtube.com/watch?v=x", "https://archive.org.evil.com/details/x", "https://www.instagram.com/reel/x/"):
            self.assertEqual(self.refused("INTERNET_ARCHIVE", other), "PLATFORM_NOT_PERMITTED")

    def test_only_permitted_services(self):
        self.assertEqual(set(worker.SITES), {"INTERNET_ARCHIVE", "MEDIA_CCC", "PEERTUBE"})
        self.assertTrue(all(worker.support()["sites"].values()), "yt-dlp no longer reads one of the services")

    def test_private_addresses(self):
        real = socket.getaddrinfo
        try:
            for ip in ("127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.1", "::1", "::ffff:10.0.0.1", "fd00::1"):
                socket.getaddrinfo = lambda *_a, _ip=ip, **_k: [(0, 0, 0, "", (_ip, 443))]
                worker.only_public_addresses()
                with self.assertRaises(OSError):
                    socket.getaddrinfo("example.com", 443)
            socket.getaddrinfo = lambda *_a, **_k: [(0, 0, 0, "", ("93.184.215.14", 443))]
            worker.only_public_addresses()
            self.assertTrue(socket.getaddrinfo("example.com", 443))
        finally:
            socket.getaddrinfo = real

    def test_choice_of_file(self):
        f = lambda **k: {"url": "https://a.org/f." + k.get("ext", "mp4"), **k}  # noqa: E731
        self.assertEqual(worker.pick([f(height=360), f(height=1080), f(height=2160), f(ext="mp3")])["height"], 1080)
        self.assertEqual(worker.pick([f(ext="mp3")])["kind"], "AUDIO")
        self.assertIsNone(worker.pick([f(has_drm=True), f(protocol="m3u8_native"), f(acodec="none"), f(ext="exe"), {"url": "rtmp://a/b.mp4"}]))
        self.assertTrue(worker.pick([{"url": "http://a.org/f.mp4"}])["url"].startswith("https://"))


class Server(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        env = {**os.environ, "MEDIA_WORKER_SECRET": SECRET, "MEDIA_WORKER_PORT": "45874"}
        cls.p = subprocess.Popen([sys.executable, worker.__file__], env=env, stdout=subprocess.DEVNULL)
        for _ in range(100):
            try:
                if cls.ask("GET", "/health")[0] == 200:
                    return
            except OSError:
                time.sleep(0.2)
        raise RuntimeError("did not start")

    @classmethod
    def tearDownClass(cls):
        cls.p.kill()
        cls.p.wait()

    @staticmethod
    def ask(method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", 45874, timeout=20)
        c.request(method, path, body, headers or {})
        r = c.getresponse()
        return r.status, json.loads(r.read() or b"{}")

    def signed(self, value, shift=0, secret=SECRET):
        body, stamp = json.dumps(value).encode(), str(int(time.time()) + shift)
        return self.ask("POST", "/find", body, {"x-time": stamp, "x-signature": worker.signature(secret, stamp, body)})

    def test_requests_must_be_signed_and_fresh(self):
        job = {"site": "YOUTUBE", "url": "https://www.youtube.com/watch?v=aaaaaaaaaaa"}
        self.assertEqual(self.ask("POST", "/find", json.dumps(job))[0], 401)
        self.assertEqual(self.signed(job, secret="t" * 32)[0], 401)
        self.assertEqual(self.signed(job, shift=-300)[0], 401)
        self.assertEqual(self.signed(job)[1]["error"]["code"], "PLATFORM_NOT_PERMITTED")
        self.assertEqual(self.signed({"site": "MEDIA_CCC", "url": job["url"]})[1]["error"]["code"], "PLATFORM_NOT_PERMITTED")
        self.assertEqual(self.signed([1])[0], 400)

    def test_the_finder_does_not_see_secrets(self):
        with mock.patch.dict(os.environ, {"DATABASE_URL": "x", "MEDIA_WORKER_SECRET": SECRET}), mock.patch("subprocess.run") as run:
            run.return_value = mock.Mock(stdout="{}")
            worker.run("MEDIA_CCC", "https://media.ccc.de/v/x")
            self.assertFalse({"DATABASE_URL", "MEDIA_WORKER_SECRET"} & set(run.call_args.kwargs["env"]))


if __name__ == "__main__":
    unittest.main()
