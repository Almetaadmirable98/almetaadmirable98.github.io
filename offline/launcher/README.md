# Offline portfolio launcher

Extract the complete bundle, then run the launcher beside the `site` folder. It opens the default browser at a loopback URL such as `http://127.0.0.1:49213/`. Keep the terminal window open while using the exhibits. Press Ctrl+C to stop it.

```text
Portfolio/                 # executable name varies by platform
  portfolio.exe            # Windows; use ./portfolio on macOS and Linux
  site/
    index.html
    ...
```

The default location is relative to the actual executable. Starting it from another working directory still opens the bundled site. The first line on stdout is the actual URL. If no browser is available, open that address manually.

| Option | Effect |
| --- | --- |
| `--no-browser` | Print the URL and continue serving without opening an application. |
| `--port 4177` | Use port 4177. The default `0` chooses a free port. |
| `--site /path/to/site` | Serve the specified directory. It must contain a regular `index.html`. Relative paths resolve from the current working directory. |
| `--help` | Print command-line options. |

## Build and exercise

Use Go 1.26 or newer from this directory. The launcher uses the standard library.

```sh
go test ./...
go vet ./...
go build -trimpath -buildvcs=false -o portfolio .
./portfolio --site ../../path/to/site --no-browser
```

The server binds to `127.0.0.1` and requires its printed host and port in HTTP requests. GET and HEAD serve regular files, including byte ranges for audio and video. Folders use their own `index.html`; a folder without one returns 404. Module scripts, WebAssembly, JSON and WAV have explicit media types. Python zip applications are served as downloadable ZIPs.

All file opens use a directory handle rooted at the selected site. Requests containing parent or current-directory segments, backslashes, colons or control characters are rejected. Windows junctions and symlinks cannot expose a sibling directory. Go's operating-system root does allow Unix mount points placed inside the selected tree. [Go rooted file operations](https://go.dev/blog/osroot)

Limits are 32 concurrent file responses, a 4,096-byte decoded path, 65 slash separators, up to eight byte ranges in a single 1,024-byte Range header, and a five-second header-read timeout. Content streams from the open file without loading the complete movie or WAV into memory. The Windows regression suite creates a real directory junction; the Unix suite also checks a FIFO. HTTP tests open a real loopback socket and verify range bytes, content lengths, directory indexes, rejection of writes and cancellation.
