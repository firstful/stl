#!/usr/bin/env python3
"""STL viewer — stl.ffilt.us.

URL-based: /viewer?v=<base64url(url_to_stl)> fetches the STL (via /proxy)
and renders it in-browser with Three.js. Viewer modes: shaded, wireframe,
flat, shaded+edges, points, x-ray.

Stdlib only. Env: HTTP_PORT (8080).
"""
import base64
import json
import mimetypes
import os
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HTTP_PORT = int(os.environ.get("HTTP_PORT", "8080"))
ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"


def b64url_decode(s):
    s = s.strip()
    pad = "=" * (-len(s) % 4)
    raw = base64.urlsafe_b64decode(s + pad)
    return raw.decode("utf-8", "replace")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "stl-viewer"

    def _send(self, code, ctype, body, extra=()):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _serve_static(self, rel):
        if rel in ("", "/"):
            rel = "index.html"
        rel = rel.lstrip("/")
        if ".." in rel.split("/"):
            self._send(400, "text/plain", b"bad path\n")
            return
        fpath = STATIC / rel
        if not fpath.is_file():
            self._send(404, "text/plain", b"not found\n")
            return
        ctype = mimetypes.guess_type(str(fpath))[0] or "application/octet-stream"
        data = fpath.read_bytes()
        self._send(200, ctype, data, extra=(
            ("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0"),
            ("Pragma", "no-cache"),
            ("Expires", "0"),
        ))

    def do_GET(self):
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/healthz":
            self._send(200, "text/plain", b"ok\n")
            return

        if path == "/proxy":
            v = (qs.get("v") or [""])[0]
            if not v:
                self._send(400, "text/plain", b"missing v\n")
                return
            try:
                url = b64url_decode(v)
            except Exception as e:
                self._send(400, "text/plain", f"bad v: {e}\n".encode())
                return
            if not url.startswith(("http://", "https://")):
                self._send(400, "text/plain", b"only http(s) urls\n")
                return
            try:
                req = urllib.request.Request(url, headers={
                    "User-Agent": "stl-viewer/1.0",
                    "Cache-Control": "no-cache, no-store, must-revalidate",
                    "Pragma": "no-cache",
                })
                with urllib.request.urlopen(req, timeout=30) as r:
                    data = r.read()
                    ctype = r.headers.get("Content-Type", "application/octet-stream")
            except Exception as e:
                self._send(502, "text/plain", f"fetch failed: {e}\n".encode())
                return
            if "octet" not in ctype.lower() and "stl" not in ctype.lower() and "model" not in ctype.lower():
                ctype = "application/octet-stream"
            self._send(200, ctype, data, extra=(
                ("Access-Control-Allow-Origin", "*"),
                ("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0"),
                ("Pragma", "no-cache"),
                ("Expires", "0"),
            ))
            return

        if path in ("/", "/viewer", "/viewer/"):
            self._serve_static("index.html")
            return

        self._serve_static(path)

    def log_message(self, format, *args):
        pass


def main():
    httpd = ThreadingHTTPServer(("0.0.0.0", HTTP_PORT), Handler)
    httpd.daemon_threads = True
    print(f"stl-viewer listening on :{HTTP_PORT}", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
