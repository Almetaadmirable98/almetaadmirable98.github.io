import hashlib
import io
import json
from contextlib import redirect_stdout
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import mac_verify as mac


class MacReleaseTest(unittest.TestCase):
    def test_one_line_only_and_repeat_is_safe(self):
        link = "https://github.com/TTKK-TK/TTKK-TK.github.io/actions/runs/1/attempts/1"
        line = "| Apple 芯片 Mac | " + mac.ARCHIVE + " | 原生检查等待中。" + mac.MARKER + " |"
        body = "说明\r\n" + line + "\r\n独立附注。\r\n"
        changed = mac.updated_notes(body, link)
        self.assertTrue(changed.startswith("说明\r\n| Apple 芯片 Mac | " + mac.ARCHIVE + " | "))
        self.assertTrue(changed.endswith(" |\r\n独立附注。\r\n"))
        self.assertIn(link, changed)
        self.assertIsNone(mac.updated_notes(changed, link))
        with self.assertRaises(ValueError):
            mac.updated_notes(body + line, link)
        with self.assertRaises(ValueError):
            mac.updated_notes("| Windows | windows.zip | " + mac.MARKER + " |", link)

    def test_wrong_tag_or_host_cannot_touch_release(self):
        with patch.dict(mac.os.environ, {"GITHUB_REPOSITORY": mac.REPO, "GITHUB_REF": "refs/tags/offline-v1.0.0"}), patch.object(mac, "gh") as gh:
            with self.assertRaises(ValueError):
                mac.main()
            gh.assert_not_called()
        with patch.dict(mac.os.environ, {"GITHUB_REPOSITORY": mac.REPO, "GITHUB_REF": "refs/tags/" + mac.TAG}), patch.object(mac.platform, "system", return_value="Linux"), patch.object(mac, "gh") as gh:
            with self.assertRaises(RuntimeError):
                mac.main()
            gh.assert_not_called()

    def test_outer_checksum_rejects_incomplete_or_ambiguous_asset_lists(self):
        lines = ["a" * 64 + "  " + name for name in mac.PLATFORMS]
        self.assertEqual(mac.outer_checksum("\n".join(lines)), "a" * 64)
        for invalid in [lines[1:], lines + lines[:1], lines + ["b" * 64 + "  other.zip"]]:
            with self.assertRaises(ValueError):
                mac.outer_checksum("\n".join(invalid))

    def test_orchestration_verifies_archive_then_requires_successful_smoke(self):
        # This is a local orchestration fixture. The executable invocation is
        # mocked here; only the published release job can attest native execution.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            catalog = {"home": {"repo": "home", "commit": "0" * 40},
                       "projects": [{"repo": app, "commit": "1" * 40} for app in sorted(mac.APPS)]}
            (root / "catalog.json").write_text(json.dumps(catalog), encoding="utf-8")
            items = {f"site/{app}/index.html": b"test" for app in mac.APPS}
            items["SOURCES.json"] = json.dumps({"repositories": [
                {"repository": r["repo"], "commit": r["commit"]} for r in [catalog["home"], *catalog["projects"]]
            ]}).encode()
            items["Portfolio"] = struct.pack("<4I", 0xFEEDFACF, 0x0100000C, 0, 2)
            items.update({f"site/fixture/{i}.txt": b"x" for i in range(200)})
            items["SHA256SUMS"] = "".join(hashlib.sha256(v).hexdigest() + "  " + k + "\n"
                                            for k, v in items.items()).encode("ascii")
            archive = root / mac.ARCHIVE
            with zipfile.ZipFile(archive, "w") as zipped:
                for name, value in items.items():
                    info = zipfile.ZipInfo(name)
                    info.external_attr = 0o100644 << 16
                    zipped.writestr(info, value)
            digest = hashlib.sha256(archive.read_bytes()).hexdigest()
            sums = "\n".join(digest + "  " + name for name in mac.PLATFORMS)
            body = f"| Apple | {mac.ARCHIVE} | 待检查 {mac.MARKER} |\n其他说明。\n"
            release = {"id": 523, "tag_name": mac.TAG, "published_at": "2026-01-01T00:00:00Z",
                       "draft": False, "body": body, "assets": [
                           {"name": n, "size": 123, "id": i, "state": "uploaded"}
                           for i, n in enumerate([mac.ARCHIVE, "SHA256SUMS"])]}
            writes = []
            def fake_gh(*args, payload=None):
                if args[:2] == ("release", "download"):
                    dest = Path(args[args.index("--dir") + 1])
                    shutil.copyfile(archive, dest / mac.ARCHIVE)
                    (dest / "SHA256SUMS").write_text(sums, encoding="ascii")
                    return b""
                if "PATCH" in args:
                    value = json.loads(payload)
                    self.assertEqual(set(value), {"body"})
                    writes.append(value)
                    return json.dumps(dict(release, **value)).encode()
                data = json.dumps(release).encode()
                return b'HTTP/2.0 200 OK\r\nETag: W/"fixture"\r\n\r\n' + data if "--include" in args else data

            env = {"GITHUB_REF": "refs/tags/" + mac.TAG, "GITHUB_REPOSITORY": mac.REPO,
                   "GITHUB_RUN_ID": "38", "GITHUB_RUN_ATTEMPT": "2", "GH_TOKEN": "fixture-only"}
            with patch.dict(mac.os.environ, env), patch.object(mac, "ROOT", root), patch.object(mac, "gh", fake_gh), patch.object(mac.platform, "system", return_value="Darwin"), patch.object(mac.platform, "machine", return_value="arm64"), patch.object(mac.subprocess, "run") as smoke:
                smoke.side_effect = subprocess.CalledProcessError(1, "simulated failed test")
                with redirect_stdout(io.StringIO()):
                    with self.assertRaises(subprocess.CalledProcessError):
                        mac.main()
                    self.assertEqual(writes, [])
                    smoke.side_effect = None
                    mac.main()
                self.assertEqual(len(writes), 1)
                self.assertIn("actions/runs/38/attempts/2", writes[0]["body"])
                self.assertNotIn("GH_TOKEN", smoke.call_args.kwargs["env"])
                self.assertTrue(smoke.call_args.kwargs["check"])
                self.assertEqual(Path(smoke.call_args.args[0][2]).name, "Portfolio")


if __name__ == "__main__":
    unittest.main()
