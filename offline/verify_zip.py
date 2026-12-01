"""Validate the complete inner file list and optionally extract into a fresh directory."""

import argparse
import hashlib
from pathlib import Path
import re
import shutil
import tempfile
import zipfile

import build


def verify(path, destination=None):
    with zipfile.ZipFile(path) as archive:
        info = archive.infolist()
        if len(info) > 2500 or sum(f.file_size for f in info) > 128 * 1024**2:
            raise ValueError("Unexpected bundle size.")
        seen = set()
        for member in info:
            build.checked_relative(member.filename)
            key = member.filename.casefold()
            if (
                key in seen
                or member.is_dir()
                or (member.external_attr >> 16) & 0o170000 != 0o100000
            ):
                raise ValueError("Duplicate/non-file member: " + member.filename)
            seen.add(key)
        manifest = {}
        for raw in archive.read("SHA256SUMS").decode("utf-8").splitlines():
            match = re.fullmatch(r"([0-9a-f]{64})  (.+)", raw)
            if not match or match[2] in manifest:
                raise ValueError("Invalid checksum list.")
            manifest[match[2]] = match[1]
        if set(manifest) != {f.filename for f in info} - {"SHA256SUMS"}:
            raise ValueError("Archive differs from the checksum list.")
        for name, digest in manifest.items():
            with archive.open(name) as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                    raise ValueError("Checksum mismatch: " + name)
        if destination is None:
            return len(info)
        destination = destination.resolve()
        if destination.exists():
            raise FileExistsError(destination)
        destination.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
            fresh = Path(tmp) / "bundle"
            fresh.mkdir()
            for member in info:
                target = fresh / member.filename
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(member) as src, target.open("xb") as dst:
                    shutil.copyfileobj(src, dst)
                if member.filename == "Portfolio":
                    target.chmod(0o755)
            fresh.rename(destination)
        return len(info)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--extract", type=Path)
    args = parser.parse_args()
    print(f"Verified {verify(args.archive, args.extract)} files.")
