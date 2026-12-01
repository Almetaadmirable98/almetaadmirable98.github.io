import hashlib
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

import build
from verify_zip import verify


class BundleTests(unittest.TestCase):
    def test_portable_paths_avoid_traversal_hidden_components_and_windows_aliases(self):
        for name in (
            "../draft",
            ".git/config",
            "/absolute",
            "x\\y",
            "C:/temp",
            "p//q",
            "./a",
            "doc/CON.txt",
            "doc/x.",
        ):
            with self.subTest(name=name), self.assertRaises(ValueError):
                build.checked_relative(name)

    def test_home_links_only_rewrite_the_selected_project_and_included_evidence(self):
        p = [{"repo": "Example", "include": ["web", "docs"]}]
        html = '<a href="https://ttkk-tk.github.io/Example/app/">A</a> <a href="https://github.com/TTKK-TK/Example/blob/main/docs/TEST.md">B</a> <a href="https://github.com/TTKK-TK/Example/blob/main/private.txt">C</a>'
        out = build.normalize_links(html, p)
        self.assertIn('href="/Example/app/"', out)
        self.assertIn('href="/Example/docs/TEST.md"', out)
        self.assertIn("https://github.com/TTKK-TK/Example/blob/main/private.txt", out)

    def test_bundle_is_reproducible_with_integrity_manifest_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            images = {"site/index.html": b"home", "site/demo.wav": bytes(range(128))}
            a, b = root / "a.zip", root / "b.zip"
            self.assertEqual(
                build.archive(images, a),
                build.archive(dict(reversed(list(images.items()))), b),
            )
            self.assertEqual(a.read_bytes(), b.read_bytes())
            with self.assertRaises(FileExistsError):
                build.archive({}, a)
            with zipfile.ZipFile(a) as z:
                for line in z.read("SHA256SUMS").decode().splitlines():
                    digest, path = line.split("  ", 1)
                    self.assertEqual(hashlib.sha256(z.read(path)).hexdigest(), digest)

    def test_runtime_override_preserves_sri_and_rejects_upstream_drift(self):
        r = {
            "name": "runtime.tgz",
            "url": "https://example.invalid/runtime",
            "integrity": "sha512-test",
        }
        src = b"let url='https://example.invalid/runtime';let sri='sha512-test';"
        out = build.local_runtime("workbench/worker.js", src, r)
        self.assertIn(b"../vendor/runtime.tgz", out)
        self.assertIn(b"sha512-test", out)
        with self.assertRaises(ValueError):
            build.local_runtime("workbench/worker.js", b"other", r)

    def test_checked_extraction_keeps_files_and_rejects_a_repacked_modified_entry(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            zip_path = root / "ok.zip"
            build.archive({"site/index.html": b"offline"}, zip_path)
            self.assertEqual(verify(zip_path, root / "out"), 2)
            self.assertEqual((root / "out/site/index.html").read_bytes(), b"offline")
            with self.assertRaises(FileExistsError):
                verify(zip_path, root / "out")
            corrupt = root / "edited.zip"
            with zipfile.ZipFile(zip_path) as z, zipfile.ZipFile(corrupt, "w") as bad:
                for item in z.infolist():
                    bad.writestr(
                        item,
                        b"changed" if item.filename.endswith(".html") else z.read(item),
                    )
            with self.assertRaisesRegex(ValueError, "Checksum mismatch"):
                verify(corrupt, root / "bad")
            self.assertFalse((root / "bad").exists())


if __name__ == "__main__":
    unittest.main()
