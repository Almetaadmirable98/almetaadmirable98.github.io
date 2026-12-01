"""Publish an immutable GitHub release after all uploaded bytes match the tested files."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile


def run(*args, **kwargs):
    return subprocess.run(["gh", *map(str, args)], check=True, **kwargs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tag")
    parser.add_argument("assets", type=Path)
    parser.add_argument("notes", type=Path)
    args = parser.parse_args()
    if not re.fullmatch(r"offline-v\d+\.\d+\.\d+", args.tag):
        raise ValueError("Expected an offline-vX.Y.Z tag.")
    names = {
        "SHA256SUMS",
        "TTKK-Portfolio-windows-x64.zip",
        "TTKK-Portfolio-linux-x64.zip",
        "TTKK-Portfolio-macos-arm64.zip",
    }
    if {p.name for p in args.assets.iterdir()} != names:
        raise ValueError("Unexpected release asset set.")

    def current():
        data = run(
            "release",
            "view",
            args.tag,
            "--json",
            "isDraft,assets",
            capture_output=True,
            text=True,
        )
        return json.loads(data.stdout)

    probe = subprocess.run(["gh", "release", "view", args.tag], capture_output=True)
    if probe.returncode:
        run(
            "release",
            "create",
            args.tag,
            "--draft",
            "--verify-tag",
            "--title",
            "TTKK-TK offline portfolio " + args.tag.removeprefix("offline-v"),
            "--notes-file",
            args.notes,
        )
    release = current()
    existing = {a["name"] for a in release["assets"]}
    if existing - names:
        raise ValueError("Remote release already contains unexpected assets.")
    if not release["isDraft"] and existing != names:
        raise ValueError("Published release is missing assets; human review required.")
    for name in sorted(names - existing):
        run("release", "upload", args.tag, args.assets / name)
    with tempfile.TemporaryDirectory() as temp:
        target = Path(temp)
        run("release", "download", args.tag, "--dir", target)
        for name in sorted(names):
            if (
                hashlib.sha256((args.assets / name).read_bytes()).digest()
                != hashlib.sha256((target / name).read_bytes()).digest()
            ):
                raise ValueError(
                    "Remote asset differs; existing downloads are never overwritten: "
                    + name
                )
    if release["isDraft"]:
        run("release", "edit", args.tag, "--draft=false")


if __name__ == "__main__":
    main()
