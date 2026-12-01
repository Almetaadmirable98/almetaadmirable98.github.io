# Build the offline portfolio

One archive contains one platform launcher and the complete static site. Each release locks the public Git commits for the gallery and eight applications in [catalog.json](catalog.json). The builder reads the listed paths directly from those commits. Modified files, local settings, credentials, caches and untracked work are outside the package inputs.

The gallery's demo links and included verification documents point to the local copies. The browser Word workbench loads its unchanged, SHA-512-verified Pyodide tarball over loopback. `SOURCES.json` records source and resulting file hashes for every adapted HTML page or worker. The other application files are exact Git-archive contents.

## Rebuild a release

Use Python 3.11+, Node.js 20+, Git and Go. Hosted release builds use Python 3.12 and Go 1.27.4. Choose fresh cache and output locations.

```sh
node offline/fetch.mjs ./cache
python offline/distribute.py --sources ./cache --runtime ./cache/pyodide-0.29.5.tgz --out ./release
python offline/verify_zip.py release/TTKK-Portfolio-linux-x64.zip --extract ./unpacked
./unpacked/Portfolio --no-browser
```

The fetch helper creates bare repositories and downloads exactly the recorded commit objects. To build from existing checkouts, give `--sources` the directory containing those nine named repositories and pass the verified Pyodide tarball separately. Building itself then does not require network access. The ZIP headers have fixed timestamps, UNIX permissions and sorted entries. The release workflow builds every target twice and compares the complete archive digests.

## What the native check runs

On Windows x64 and Linux x64 the workflow unpacks each finished ZIP and launches its native executable. Fresh Chromium checks both operating systems. A second pass uses Firefox on Linux and WebKit on Windows. A loopback-only test proxy rejects external connections; the page guard separately checks the requested origin and method. Chromium also disables external DNS. These are automated browser-engine checks, without claims about a physical phone.

Version 1.1 exercises the eight-project gallery, both languages, three certified course-repair alternatives and 59 room closures, a GeoTIFF import, a basin storage inventory, filtered audio, hard cuts and gradual transitions, cue alignment, Git recovery, counter shifts, performance traces and real DOCX comparisons. Generated Word review bytes must match the desktop fixture. The public Mac ARM64 ZIP has an independent post-release native check. Its outcome is recorded in the release notes when completed.

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
node offline/smoke.mjs ./unpacked/Portfolio ./unpacked/site
python -m unittest discover -s offline -p 'test_*.py'
go -C offline/launcher test ./...
```

See [the launcher's implementation and flags](launcher/README.md), [runtime source notices](THIRD-PARTY.md), and [the release workflow](../.github/workflows/offline.yml).
