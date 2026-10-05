#!/usr/bin/env python3
"""Verify the served release and anonymous API guards without using credentials."""
import argparse
import hashlib
import re
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def request(url, expected=200, method=None, data=None):
    try:
        response = urlopen(Request(url, method=method, data=data,
            headers={"User-Agent": "Dorigumi-Deploy/1.0", "Content-Type": "application/json"}), timeout=15)
    except HTTPError as error:
        response = error
    with response:
        if response.status != expected:
            raise RuntimeError(f"{url}: HTTP {response.status}, expected {expected}")
        return response.read(), response.headers.get_content_type()


def check_origin(release, origin):
    index = (release / "dist/index.html").read_text()
    assets = re.findall(r'(?:src|href)="(/assets/[^"?]+\.(?:js|css))"', index)
    if not assets or not any(p.endswith(".js") for p in assets) or not any(p.endswith(".css") for p in assets):
        raise RuntimeError("The release must contain frontend JavaScript and CSS assets.")
    html, content_type = request(origin + "/")
    if content_type != "text/html" or any(path.encode() not in html for path in assets):
        raise RuntimeError("Served HTML does not reference this release's frontend assets.")
    for path in assets:
        relative = path.removeprefix("/")
        local_file = (release / "dist" / relative).resolve()
        if not local_file.is_relative_to((release / "dist").resolve()):
            raise RuntimeError("Unsafe frontend asset path.")
        body, mime = request(origin + path)
        expected_mime = {"text/css"} if path.endswith(".css") else {"text/javascript", "application/javascript"}
        if mime not in expected_mime or hashlib.sha256(body).digest() != hashlib.sha256(local_file.read_bytes()).digest():
            raise RuntimeError("Served frontend asset MIME or checksum does not match this release.")
    _, mime = request(origin + "/api/deployment-health-missing", expected=404)
    if mime != "application/json":
        raise RuntimeError("Unknown API route must return JSON.")
    request(origin + "/api/downloads", expected=401)
    request(origin + "/api/video-sources/native/resolve", expected=401, method="POST", data=b'{}')
    request(origin + "/api/video-sources/native/stream/deployment-health-invalid", expected=410)
    print(f"Verified release assets and anonymous API guards: {origin}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("release", type=Path)
    parser.add_argument("--local-url", default="http://127.0.0.1:3000")
    parser.add_argument("--public-url", default="https://anime.dorigumi.com")
    args = parser.parse_args()
    public = urlsplit(args.public_url)
    local = urlsplit(args.local_url)
    if public.scheme != "https" or not public.hostname or public.username or public.password or public.query or public.fragment or public.path not in ("", "/"):
        parser.error("Public URL must be an HTTPS origin without credentials.")
    if local.scheme != "http" or local.hostname != "127.0.0.1" or local.path not in ("", "/") or local.query or local.fragment or local.username:
        parser.error("Local URL must be a loopback HTTP origin.")
    for origin in (args.local_url.rstrip("/"), args.public_url.rstrip("/")):
        check_origin(args.release.resolve(), origin)


if __name__ == "__main__":
    main()
