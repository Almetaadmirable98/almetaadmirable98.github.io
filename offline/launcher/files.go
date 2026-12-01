package main

import (
	"errors"
	"fmt"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Explicit media types keep module scripts and Wasm streams usable even when a
// Windows machine has no registry entry (or a different registry association).
var mediaTypes = map[string]string{
	".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
	".json": "application/json", ".wasm": "application/wasm", ".pyz": "application/zip",
	".wav": "audio/wav", ".webm": "video/webm", ".mp4": "video/mp4", ".svg": "image/svg+xml",
	".gz": "application/gzip", ".cpuprofile": "application/json", ".asc": "text/plain; charset=utf-8",
	".tif": "image/tiff", ".tiff": "image/tiff", ".fqs": "application/octet-stream", ".ics": "text/calendar; charset=utf-8",
}

func mediaType(name string) string {
	ext := strings.ToLower(path.Ext(name))
	if t := mediaTypes[ext]; t != "" {
		return t
	}
	if t := mime.TypeByExtension(ext); t != "" {
		return t
	}
	return "application/octet-stream"
}

// URL.Path has already had percent escapes decoded exactly once by net/http.
func relativePath(p string) (string, bool) {
	if !strings.HasPrefix(p, "/") || len(p) > 4096 || !utf8.ValidString(p) ||
		strings.ContainsAny(p, "\\:") || strings.IndexFunc(p, unicode.IsControl) != -1 ||
		strings.Contains(p, "//") || strings.Count(p, "/") > 65 {
		return "", false
	}
	n := strings.TrimSuffix(strings.TrimPrefix(p, "/"), "/")
	if n == "" {
		return ".", true
	}
	if n == "." || !fs.ValidPath(n) {
		return "", false
	}
	local, err := filepath.Localize(n)
	return local, err == nil && filepath.IsLocal(local)
}

type staticSite struct {
	root   *os.Root
	host   string
	active chan struct{}
}

func newSite(directory, host string) (*staticSite, error) {
	// The containing directory is selected by the operator. The site entry in
	// it must itself be a directory, so a link replacing the whole site fails.
	parent, err := os.OpenRoot(filepath.Dir(directory))
	if err != nil {
		return nil, fmt.Errorf("open site parent: %w", err)
	}
	defer parent.Close()
	base := filepath.Base(directory)
	info, err := parent.Lstat(base)
	if err != nil {
		return nil, fmt.Errorf("open site: %w", err)
	}
	if !info.IsDir() || info.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 {
		return nil, errors.New("site must be a directory")
	}
	root, err := parent.OpenRoot(base)
	if err != nil {
		return nil, err
	}
	opened, err := root.Stat(".")
	if err != nil || !os.SameFile(info, opened) {
		root.Close()
		return nil, errors.New("site directory changed while opening")
	}
	site := &staticSite{root: root, host: host, active: make(chan struct{}, 32)}
	f, err := openStatic(root, "index.html")
	if err == nil {
		info, err = f.Stat()
		_ = f.Close()
		if err == nil && !info.Mode().IsRegular() {
			err = errors.New("not a regular file")
		}
	}
	if err != nil {
		root.Close()
		return nil, fmt.Errorf("site requires a readable index.html: %w", err)
	}
	return site, nil
}

func (s *staticSite) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	if r.Host != s.host {
		http.Error(w, "This server accepts its loopback address only.", http.StatusForbidden)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "Use GET or HEAD.", http.StatusMethodNotAllowed)
		return
	}
	name, ok := relativePath(r.URL.Path)
	if !ok {
		http.NotFound(w, r)
		return
	}
	select {
	case s.active <- struct{}{}:
		defer func() { <-s.active }()
	default:
		http.Error(w, "Too many open requests.", http.StatusServiceUnavailable)
		return
	}
	trailingSlash := strings.HasSuffix(r.URL.Path, "/")
	if trailingSlash {
		name = filepath.Join(name, "index.html")
	}
	file, err := openStatic(s.root, name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if info.IsDir() && !trailingSlash {
		index, err := s.root.Stat(filepath.Join(name, "index.html"))
		if err != nil || !index.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		target := (&url.URL{Path: r.URL.Path + "/", RawQuery: r.URL.RawQuery}).RequestURI()
		http.Redirect(w, r, target, http.StatusPermanentRedirect)
		return
	}
	if !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	ranges := r.Header.Values("Range")
	if len(ranges) > 1 || len(ranges) == 1 && (len(ranges[0]) > 1024 || strings.Count(ranges[0], ",") >= 8) {
		w.Header().Set("Content-Range", "bytes */"+strconv.FormatInt(info.Size(), 10))
		http.Error(w, "Too many or oversized byte ranges.", http.StatusRequestedRangeNotSatisfiable)
		return
	}
	w.Header().Set("Content-Type", mediaType(name))
	if strings.EqualFold(filepath.Ext(name), ".pyz") {
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": filepath.Base(name)}))
	}
	http.ServeContent(w, r, filepath.Base(name), info.ModTime(), file)
}
