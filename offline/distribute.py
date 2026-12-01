"""Compile three launchers and pair each with the exact same static site."""

import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import json

import build

TARGETS = {
    "windows-x64": ("windows", "amd64"),
    "linux-x64": ("linux", "amd64"),
    "macos-arm64": ("darwin", "arm64"),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--runtime", type=Path, required=True)
    parser.add_argument(
        "--out",
        type=Path,
        required=True,
        help="New directory for verified release archives.",
    )
    parser.add_argument("--go", default="go", help="Go toolchain executable.")
    args = parser.parse_args()
    root = Path(subprocess.check_output([args.go, "env", "GOROOT"], text=True).strip())
    catalog = json.loads((build.HERE / "catalog.json").read_text(encoding="utf-8"))
    files = build.assemble(args.sources, args.runtime, catalog)
    if args.out.exists():
        raise FileExistsError("Choose a fresh release output directory.")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as temporary:
        work = Path(temporary)
        ready = work / "release"
        ready.mkdir()
        digests = []
        for label, (system, arch) in TARGETS.items():
            program_name = "Portfolio.exe" if system == "windows" else "Portfolio"
            executable = work / (label + "-" + program_name)
            env = {
                **os.environ,
                "GOOS": system,
                "GOARCH": arch,
                "CGO_ENABLED": "0",
                "GOWORK": "off",
            }
            subprocess.run(
                [
                    args.go,
                    "build",
                    "-trimpath",
                    "-buildvcs=false",
                    "-ldflags",
                    "-s -w -buildid=",
                    "-o",
                    str(executable.resolve()),
                    ".",
                ],
                cwd=build.HERE / "launcher",
                env=env,
                check=True,
            )
            filename = "TTKK-Portfolio-" + label + ".zip"
            digest = build.archive(
                files, ready / filename, executable, program_name, root / "LICENSE"
            )
            digests.append(f"{digest}  {filename}\n")
            print(label, digest, (ready / filename).stat().st_size)
        (ready / "SHA256SUMS").write_bytes(
            "".join(sorted(digests, key=lambda s: s.split("  ")[1])).encode("ascii")
        )
        ready.rename(args.out)


if __name__ == "__main__":
    main()
