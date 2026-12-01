# Included runtimes and sources

The archive includes the original, unmodified npm package `pyodide@0.29.5` under `site/FolioDelta/vendor/`. Its package metadata identifies MPL-2.0. `SOURCES.json` contains the original npm URL, file size, SHA-256 and SHA-512 Subresource Integrity value. FolioDelta verifies the package again before opening documents. The unpacked Python core identifies CPython 3.13.2 and Emscripten 4.0.9.

- [Corresponding Pyodide source at 0.29.5](https://github.com/pyodide/pyodide/tree/05804b32e55628ad2269655f3c5a097fb4a966ee) · [MPL-2.0 text](notices/Pyodide-LICENSE.txt)
- [CPython 3.13.2 sources](https://github.com/python/cpython/tree/v3.13.2) · [Python license and historical notices](notices/CPython-LICENSE.txt)
- [Emscripten 4.0.9 sources](https://github.com/emscripten-core/emscripten/tree/4.0.9) · [Emscripten notices](notices/Emscripten-LICENSE.txt)
- [StackFrame source vendored by Pyodide](https://github.com/pyodide/pyodide/tree/05804b32e55628ad2269655f3c5a097fb4a966ee/src/js/vendor/stackframe) · [StackFrame notice](notices/StackFrame-LICENSE.txt)

QueueWeave includes Go's browser support library and the accompanying notice at `site/QueueWeave/web/go/LICENSE`. Editions containing a compiled Go launcher include the toolchain's license at `notices/Go-LICENSE.txt`. The seven applications, fixtures and portfolio gallery come from the named public commits in `SOURCES.json`.
