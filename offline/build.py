"""Assemble a reproducible offline portfolio from an explicit list of public Git objects."""

import argparse
import base64
import hashlib
from html import escape
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
MAX_INPUT = 80 * 1024**2
FIXED_TIME = (2020, 1, 1, 0, 0, 0)
ACCOUNT_ROOT = "https://github.com/TTKK-TK/"
WEB_ROOT = "https://ttkk-tk.github.io/"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def description(data):
    return (
        json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    ).encode()


def checked_relative(text):
    path = PurePosixPath(text)
    if (
        not text
        or path.is_absolute()
        or str(path) != text
        or "\\" in text
        or ":" in text
    ):
        raise ValueError(f"Invalid member path: {text!r}")
    if any(p.startswith(".") or p == ".." for p in path.parts):
        raise ValueError(f"Hidden or relative member: {text!r}")
    for part in path.parts:
        if part.endswith((".", " ")) or re.fullmatch(
            r"(?:con|prn|aux|nul|com[1-9]|lpt[1-9])", part.split(".")[0], re.I
        ):
            raise ValueError(f"Unsafe portable filename: {text!r}")
    return path


def git_files(root, entry):
    name, commit = entry["repo"], entry["commit"]
    if (
        not re.fullmatch(r"[A-Za-z0-9_.-]+", name)
        or name.startswith(".")
        or not re.fullmatch(r"[0-9a-f]{40}", commit)
    ):
        raise ValueError("Invalid repository or unpinned revision.")
    includes = [str(checked_relative(p)) for p in entry["include"]]
    repo = root / name
    resolved = subprocess.check_output(
        ["git", "-C", str(repo), "rev-parse", "--verify", commit + "^{commit}"],
        text=True,
    ).strip()
    if resolved != commit:
        raise ValueError(f"Wrong commit for {name}")
    # The committed tree, not untracked files or work in progress, is the input.
    raw = subprocess.check_output(
        ["git", "-C", str(repo), "archive", "--format=tar", commit, "--", *includes]
    )
    if len(raw) > MAX_INPUT:
        raise ValueError(f"{name} exceeds archive limit")
    found = set()
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as archive:
        for member in archive:
            if member.isdir():
                continue
            path = str(checked_relative(member.name))
            prefix = next(
                (inc for inc in includes if path == inc or path.startswith(inc + "/")),
                None,
            )
            if (
                not prefix
                or not member.isfile()
                or path in found
                or member.size > MAX_INPUT
            ):
                raise ValueError(f"Unexpected Git archive entry: {name}/{path}")
            found.add(path)
            yield path, archive.extractfile(member).read()
    absent = [
        p
        for p in includes
        if p not in found and not any(x.startswith(p + "/") for x in found)
    ]
    if absent:
        raise ValueError(f"Missing allow-listed input in {name}: {absent}")


def normalize_links(html, projects):
    html = re.sub(
        r'(<a class="offline-link" href=")https://github\.com/TTKK-TK/TTKK-TK\.github\.io/releases/tag/offline-v[\d.]+(">)下载离线版 ↗',
        r"\1/about.html\2离线版说明",
        html,
    )
    html = re.sub(
        r'(<a class="offline-link" href=")https://github\.com/TTKK-TK/TTKK-TK\.github\.io/releases/tag/offline-v[\d.]+(">)Download the offline kit ↗',
        r"\1/about.html\2Offline edition details",
        html,
    )
    for rec in projects:
        name = rec["repo"]
        html = html.replace('href="' + WEB_ROOT + name + "/", 'href="/' + name + "/")
        pattern = re.compile(
            re.escape(ACCOUNT_ROOT + name + "/blob/main/") + r'([^"#?]+)'
        )

        def map_document(match):
            path = match.group(1)
            if any(
                path == item or path.startswith(item + "/") for item in rec["include"]
            ):
                return "/" + name + "/" + path
            return match.group()

        html = pattern.sub(map_document, html)
    return html


def local_runtime(path, data, runtime):
    if path == "workbench/worker.js":
        text = data.decode()
        original = "'" + runtime["url"] + "'"
        if text.count(original) != 1 or runtime["integrity"] not in text:
            raise ValueError(
                "Pinned FolioDelta worker no longer matches the release runtime."
            )
        return text.replace(
            original, "new URL('../vendor/" + runtime["name"] + "', location.href).href"
        ).encode()
    if path == "workbench/index.html":
        text, count = re.subn(
            r'<p class="privacy">.*?</p>',
            '<p class="privacy">本离线包自带 Python 运行包和比较工具。首次生成也只从本机读取；文件名、正文和报告留在此页。</p>',
            data.decode(),
            count=1,
            flags=re.S,
        )
        if count != 1:
            raise ValueError("FolioDelta privacy label changed.")
        return text.encode()
    return data


def assemble(source_root, runtime_path, catalog):
    records, files, origins = [], {}, {}

    def add(path, data):
        checked_relative(path)
        if path.casefold() in origins:
            raise ValueError(f"Duplicate portable path {path}")
        origins[path.casefold()] = path
        files[path] = data

    for record in [catalog["home"], *catalog["projects"]]:
        name = record["repo"]
        home = record == catalog["home"]
        changed = []
        for path, data in git_files(source_root, record):
            output = data
            if home and path.endswith(".html"):
                output = normalize_links(data.decode(), catalog["projects"]).encode()
            elif name == "FolioDelta":
                output = local_runtime(path, data, catalog["runtime"])
            if data != output:
                changed.append(
                    {
                        "file": path,
                        "sourceSha256": sha(data),
                        "bundleSha256": sha(output),
                    }
                )
            add("site/" + ("" if home else name + "/") + path, output)
        records.append(
            {
                "repository": name,
                "commit": record["commit"],
                "tree": ACCOUNT_ROOT + name + "/tree/" + record["commit"],
                "adapted": changed,
            }
        )
    r = catalog["runtime"]
    if runtime_path.stat().st_size != r["bytes"]:
        raise ValueError("Pyodide runtime length mismatch.")
    runtime = runtime_path.read_bytes()
    integrity = "sha512-" + base64.b64encode(hashlib.sha512(runtime).digest()).decode()
    if sha(runtime) != r["sha256"] or integrity != r["integrity"]:
        raise ValueError("Pyodide runtime integrity mismatch.")
    add("site/FolioDelta/vendor/" + r["name"], runtime)
    for notice in sorted((HERE / "notices").glob("*.txt")):
        add("notices/" + notice.name, notice.read_bytes())
    links = "".join(
        f'<li><a href="/{escape(rec["repo"])}/">{escape(rec["repo"])}</a> · <code>{escape(rec["commit"][:12])}</code></li>'
        for rec in catalog["projects"]
    )
    about = (
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>本地作品集 · Offline edition</title><link href="/style.css" rel="stylesheet"><main class="inner">'
        "<h1>本地作品集 / Offline edition</h1><p>这些项目均从本机启动。网页里的在线核验刷新和 GitHub 源码链接需要网络。</p>"
        "<p>All project demos run on this computer. Live verification refreshes and GitHub source links require internet access.</p><ul>"
        + links
        + "</ul><p>完整源码提交和改写的资源路径见解压目录里的 SOURCES.json；每个文件的校验值见 SHA256SUMS。</p>"
        '<p><a href="/">回到作品集</a> · <a href="/en/">English portfolio</a></p></main></html>\n'
    )
    add("site/about.html", about.encode())
    add("THIRD-PARTY.md", (HERE / "THIRD-PARTY.md").read_bytes())
    add("START.txt", (HERE / "START.txt").read_bytes())
    add(
        "SOURCES.json",
        description({"format": 1, "repositories": records, "pyodide": r}),
    )
    if sum(map(len, files.values())) > MAX_INPUT:
        raise ValueError("Portfolio exceeds supported size.")
    return files


def archive(files, output, launcher=None, program_name=None, go_license=None):
    files = dict(files)
    if launcher is not None:
        if (
            program_name not in {"Portfolio", "Portfolio.exe"}
            or not go_license
            or not launcher.is_file()
        ):
            raise ValueError("A launcher needs a valid name and Go license.")
        files[program_name] = launcher.read_bytes()
        files["notices/Go-LICENSE.txt"] = go_license.read_bytes()
    hashes = "".join(f"{sha(data)}  {name}\n" for name, data in sorted(files.items()))
    files["SHA256SUMS"] = hashes.encode()
    output = output.resolve()
    if output.exists():
        raise FileExistsError(f"Output already exists: {output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    # Build completely before publishing the path. A concurrent writer cannot replace a completed archive.
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        ready = Path(tmp) / "portfolio.zip"
        with zipfile.ZipFile(
            ready, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9
        ) as z:
            for name, data in sorted(files.items()):
                checked_relative(name)
                info = zipfile.ZipInfo(name, FIXED_TIME)
                info.create_system = 3
                info.external_attr = (
                    0o100755 if name == program_name else 0o100644
                ) << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(
                    info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9
                )
        try:
            os.link(ready, output)
        except FileExistsError:
            raise
        except OSError:
            # Some removable drives do not support hard links. Exclusive creation
            # still protects another writer and we remove a partial copy on failure.
            with output.open("xb") as target:
                try:
                    with ready.open("rb") as source:
                        shutil.copyfileobj(source, target)
                    target.flush()
                except BaseException:
                    target.close()
                    output.unlink()
                    raise
    return sha(output.read_bytes())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--sources",
        type=Path,
        required=True,
        help="Directory containing checkouts named after the locked repos.",
    )
    parser.add_argument(
        "--runtime", type=Path, required=True, help="Unmodified npm pyodide-0.29.5.tgz."
    )
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--launcher", type=Path)
    parser.add_argument("--program-name", choices=["Portfolio", "Portfolio.exe"])
    parser.add_argument("--go-license", type=Path)
    args = parser.parse_args()
    catalog = json.loads((HERE / "catalog.json").read_text(encoding="utf-8"))
    files = assemble(args.sources, args.runtime, catalog)
    digest = archive(
        files, args.output, args.launcher, args.program_name, args.go_license
    )
    print(digest, " ", args.output.name, sep="")


if __name__ == "__main__":
    main()
