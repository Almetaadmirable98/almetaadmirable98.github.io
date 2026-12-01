"""Verify the published 1.1.0 Apple ARM64 download before annotating its release."""

import hashlib
import json
import os
from pathlib import Path
import platform
import re
import struct
import subprocess
import tempfile

from verify_zip import verify


ROOT = Path(__file__).resolve().parent
REPO = "TTKK-TK/TTKK-TK.github.io"
TAG = "offline-v1.1.0"
ARCHIVE = "TTKK-Portfolio-macos-arm64.zip"
PLATFORMS = {ARCHIVE, "TTKK-Portfolio-windows-x64.zip", "TTKK-Portfolio-linux-x64.zip"}
APPS = {"BasinSketch", "BranchGlass", "FolioDelta", "FrameQuarry", "QueueWeave", "SlotMosaic",
        "ToneWeft", "TraceTrellis"}
MARKER = "<!-- apple-native-pending -->"


def gh(*args, payload=None):
    return subprocess.run(
        ["gh", *args], input=payload, stdout=subprocess.PIPE, check=True, timeout=180
    ).stdout


def outer_checksum(text):
    checksums = {}
    for line in text.splitlines():
        match = re.fullmatch(r"([0-9a-f]{64})  (.+)", line)
        if not match or match[2] not in PLATFORMS or match[2] in checksums:
            raise ValueError("Invalid or duplicate release checksum entry.")
        checksums[match[2]] = match[1]
    if set(checksums) != PLATFORMS:
        raise ValueError("Missing platform checksum.")
    return checksums[ARCHIVE]


def assert_release(data):
    if data.get("tag_name") != TAG or data.get("draft") is not False or not data.get("published_at"):
        raise ValueError("Expected the published offline-v1.1.0 release.")
    ids = {}
    for asset in data["assets"]:
        name = asset["name"]
        if name in (ARCHIVE, "SHA256SUMS"):
            if name in ids or not 0 < asset["size"] <= (160 << 20) or asset.get("state") != "uploaded":
                raise ValueError("Unexpected published asset metadata.")
            ids[name] = asset["id"]
    if set(ids) != {ARCHIVE, "SHA256SUMS"}:
        raise ValueError("The published release lacks its Mac ZIP or checksums.")
    return ids


def bundle_contents(bundle):
    catalog = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
    projects = catalog["projects"]
    if {item["repo"] for item in projects} != APPS or len(projects) != 8:
        raise ValueError("The tag's offline catalog must contain the eight expected apps.")
    expected = {item["repo"]: item["commit"] for item in [catalog["home"], *projects]}
    sources = json.loads((bundle / "SOURCES.json").read_text(encoding="utf-8"))["repositories"]
    if len(sources) != len(expected) or {s["repository"]: s["commit"] for s in sources} != expected:
        raise ValueError("Downloaded source revisions do not agree with this tag's catalog.")
    for name in APPS:
        if not (bundle / "site" / name / "index.html").is_file():
            raise ValueError("Missing offline application entry point: " + name)
    binary = bundle / "Portfolio"
    with binary.open("rb") as stream:
        header = stream.read(16)
    if len(header) != 16:
        raise ValueError("Missing Mach-O executable header.")
    magic, cpu, _, filetype = struct.unpack("<4I", header)
    if (magic, cpu, filetype) != (0xFEEDFACF, 0x0100000C, 2) or not os.access(binary, os.X_OK):
        raise ValueError("The downloaded launcher is not an executable arm64 Mach-O.")


def updated_notes(body, url):
    """Replace one pending line, preserving every other character of release prose."""
    if MARKER not in body:
        return None
    if body.count(MARKER) != 1:
        raise ValueError("Ambiguous Apple native verification marker.")
    lines = body.splitlines(keepends=True)
    for i, original in enumerate(lines):
        if MARKER not in original:
            continue
        line = original.rstrip("\r\n")
        ending = original[len(line):]
        plain = line.replace(MARKER, "")
        note = f"Apple 芯片 Mac 已从发布页下载、校验并启动原生程序，Chromium 离线运行 8 个工具。[运行记录]({url})"
        if plain.lstrip().startswith("|"):
            cells = re.fullmatch(r"(\s*\|[^|]*\|[^|]*\|)[^|]*(\|[ \t]*)", plain)
            if not cells or ARCHIVE not in cells[1]:
                raise ValueError("The marker is outside the expected Mac download row.")
            line = cells[1] + " " + note + " " + cells[2]
        elif not re.search(r"Apple|macOS|Mac", plain, re.IGNORECASE):
            raise ValueError("Place the marker on the pending Mac status line.")
        else:
            line = note
        lines[i] = line + ending
    return "".join(lines)


def main():
    if os.environ.get("GITHUB_REPOSITORY") != REPO or os.environ.get("GITHUB_REF") != "refs/tags/" + TAG:
        raise ValueError("This job is scoped to the portfolio repository's offline-v1.1.0 tag.")
    if platform.system() != "Darwin" or platform.machine().lower() != "arm64":
        raise RuntimeError("Native Apple validation requires an arm64 Darwin host.")
    run_id = os.environ["GITHUB_RUN_ID"]
    attempt = os.environ["GITHUB_RUN_ATTEMPT"]
    if not all(re.fullmatch(r"[1-9][0-9]*", n) for n in (run_id, attempt)):
        raise ValueError("Unexpected Actions run identifier.")
    run_url = f"https://github.com/{REPO}/actions/runs/{run_id}/attempts/{attempt}"
    release = json.loads(gh("api", f"repos/{REPO}/releases/tags/{TAG}"))
    ids = assert_release(release)
    with tempfile.TemporaryDirectory(prefix="portfolio-native-mac-") as work:
        directory = Path(work)
        gh("release", "download", TAG, "--repo", REPO, "--dir", str(directory),
           "--pattern", ARCHIVE, "--pattern", "SHA256SUMS")
        expected = outer_checksum((directory / "SHA256SUMS").read_text(encoding="ascii"))
        downloaded = directory / ARCHIVE
        with downloaded.open("rb") as stream:
            actual = hashlib.file_digest(stream, "sha256").hexdigest()
        if actual != expected:
            raise ValueError("Published Mac ZIP SHA-256 differs from the external checksum list.")
        bundle = directory / "bundle"
        count = verify(downloaded, bundle)
        if count < 207:
            raise ValueError(f"Only {count} members in the native bundle; expected at least 207.")
        bundle_contents(bundle)
        print(f"Published Mac ZIP {actual}; verified {count} members. Starting its arm64 launcher.", flush=True)
        env = {k: v for k, v in os.environ.items() if k not in {"GH_TOKEN", "GITHUB_TOKEN"}}
        env["BROWSER_ENGINE"] = "chromium"
        subprocess.run(["node", str(ROOT / "smoke.mjs"), str(bundle / "Portfolio"), str(bundle / "site")],
                       check=True, cwd=ROOT.parent, env=env, timeout=540)

    # Read the current body after the smoke test and only PATCH body. When the
    # server supplies a strong ETag, pin the write to that representation.
    endpoint = f"repos/{REPO}/releases/{release['id']}"
    response = gh("api", "--include", endpoint)
    header, raw = re.split(br"\r?\n\r?\n", response, maxsplit=1)
    latest = json.loads(raw)
    if latest["id"] != release["id"] or assert_release(latest) != ids:
        raise ValueError("Release identity or downloaded assets changed during verification.")
    revised = updated_notes(latest.get("body") or "", run_url)
    if revised is None:
        print("Native checks passed; there is no pending marker to replace.")
        return
    etag = re.search(rb"(?im)^etag:[ \t]*([^\r\n]+)", header)
    headers = []
    if etag and not etag[1].strip().startswith(b"W/"):
        headers = ["--header", "If-Match: " + etag[1].decode("ascii").strip()]
    else:
        confirm = json.loads(gh("api", endpoint))
        if confirm.get("body") != latest.get("body") or assert_release(confirm) != ids:
            raise ValueError("The release changed while preparing its validation note.")
    patched = json.loads(gh("api", "--method", "PATCH", endpoint, *headers, "--input", "-",
                            payload=json.dumps({"body": revised}, ensure_ascii=False).encode("utf-8")))
    if patched.get("body") != revised or assert_release(patched) != ids:
        raise ValueError("Release note update was not confirmed by GitHub.")
    print("Native Mac validation recorded at " + run_url)


if __name__ == "__main__":
    main()
