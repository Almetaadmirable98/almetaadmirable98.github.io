# Build the offline portfolio

One archive contains one platform launcher and the complete static site. Each release locks the public Git commits for the gallery and seven applications in [catalog.json](catalog.json). The builder reads the listed paths directly from those commits. Modified files, local settings, credentials, caches and untracked work are outside the package inputs.

The gallery's demo links and included verification documents point to the local copies. The browser Word workbench loads its unchanged, SHA-512-verified Pyodide tarball over loopback. `SOURCES.json` records source and resulting file hashes for every adapted HTML page or worker. The other application files are exact Git-archive contents.

## Rebuild a release

Use Python 3.11+, Node.js 20+, Git and Go. Hosted release builds use Python 3.12 and Go 1.27.4. Choose fresh cache and output locations.

```sh
node offline/fetch.mjs ./cache
python offline/distribute.py --sources ./cache --runtime ./cache/pyodide-0.29.5.tgz --out ./release
python offline/verify_zip.py release/TTKK-Portfolio-linux-x64.zip --extract ./unpacked
./unpacked/Portfolio --no-browser
```

The fetch helper creates bare repositories and downloads exactly the recorded commit objects. To build from existing checkouts, give `--sources` the directory containing those eight named repositories and pass the verified Pyodide tarball separately. Building itself then does not require network access. The ZIP headers have fixed timestamps, UNIX permissions and sorted entries. The release workflow builds every target twice and compares the complete archive digests.

## What the native check runs

On Windows x64 and Linux x64 the workflow unpacks the finished ZIP, starts its own executable and opens the local site in fresh Chromium, with non-loopback DNS resolution disabled. A request guard rejects external visits and any method other than GET. The check loads both portfolio languages, a terrain basin switch, audio preview, video cuts and gradual transitions, a Git recovery exercise, a queue simulation, a trace pair and a real Word comparison. It downloads the JSON and checks the two changed figure blocks. A successful Apple ARM64 cross-build is identified separately from a native platform check.

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
node offline/smoke.mjs ./unpacked/Portfolio ./unpacked/site
python -m unittest discover -s offline -p 'test_*.py'
go -C offline/launcher test ./...
```

See [the launcher's implementation and flags](launcher/README.md), [runtime source notices](THIRD-PARTY.md), and [the release workflow](../.github/workflows/offline.yml).
