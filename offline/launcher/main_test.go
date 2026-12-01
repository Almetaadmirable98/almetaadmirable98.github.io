package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func fixture(t *testing.T) (string, string) {
	t.Helper()
	root := t.TempDir()
	site := filepath.Join(root, "site")
	files := map[string]string{"site/index.html": "<h1>offline</h1>", "site/项目/index.html": "project",
		"site/media.wav": "0123456789abcdef", "site/film.webm": "abcdefghijklmnop", "site/app.mjs": "export {}",
		"site/model.wasm": "wasm", "site/data.json": "{}", "site/tool.pyz": "pyz", "outside/secret.txt": "outside-content"}
	for name, data := range files {
		p := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(data), 0644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Mkdir(filepath.Join(site, "no-index"), 0755); err != nil {
		t.Fatal(err)
	}
	return site, root
}

func running(t *testing.T, site string) (string, context.CancelFunc, <-chan error) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	ready, done := make(chan string, 1), make(chan error, 1)
	go func() { done <- serve(ctx, site, 0, func(url string) { ready <- url }, io.Discard) }()
	t.Cleanup(cancel)
	select {
	case url := <-ready:
		return url, cancel, done
	case err := <-done:
		t.Fatal(err)
	case <-time.After(10 * time.Second):
		t.Fatal("server failed to announce URL")
	}
	return "", nil, nil
}

func get(t *testing.T, method, url string, headers map[string]string) (int, http.Header, string) {
	t.Helper()
	r, err := http.NewRequest(method, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	for k, v := range headers {
		if k == "Host" {
			r.Host = v
		} else {
			r.Header.Set(k, v)
		}
	}
	client := &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return res.StatusCode, res.Header, string(b)
}

func TestLoopbackRangesMimeIndexesAndShutdown(t *testing.T) {
	site, _ := fixture(t)
	url, stop, done := running(t, site)
	if !strings.HasPrefix(url, "http://127.0.0.1:") {
		t.Fatal(url)
	}
	for _, tc := range []struct {
		path, rangeHeader, body, typ, contentRange string
		code                                       int
	}{
		{"", "", "<h1>offline</h1>", "text/html; charset=utf-8", "", 200},
		{"项目/", "", "project", "text/html; charset=utf-8", "", 200},
		{"media.wav", "bytes=3-7", "34567", "audio/wav", "bytes 3-7/16", 206},
		{"film.webm", "bytes=-4", "mnop", "video/webm", "bytes 12-15/16", 206},
		{"app.mjs", "", "export {}", "text/javascript; charset=utf-8", "", 200},
		{"model.wasm", "", "wasm", "application/wasm", "", 200},
		{"tool.pyz", "", "pyz", "application/zip", "", 200},
		{"data.json", "", "{}", "application/json", "", 200},
	} {
		headers := map[string]string{}
		if tc.rangeHeader != "" {
			headers["Range"] = tc.rangeHeader
		}
		code, h, b := get(t, "GET", url+tc.path, headers)
		if code != tc.code || b != tc.body || h.Get("Content-Type") != tc.typ || h.Get("Content-Range") != tc.contentRange ||
			h.Get("Content-Length") != fmt.Sprint(len(tc.body)) || h.Get("Accept-Ranges") != "bytes" {
			t.Fatal(tc, code, h, b)
		}
		if tc.path == "tool.pyz" && !strings.HasPrefix(h.Get("Content-Disposition"), "attachment;") {
			t.Fatal(h)
		}
	}
	code, h, b := get(t, "HEAD", url+"media.wav", map[string]string{"Range": "bytes=4-6"})
	if code != 206 || b != "" || h.Get("Content-Length") != "3" {
		t.Fatal(code, h, b)
	}
	code, h, _ = get(t, "GET", url+"项目?q=1", nil)
	if code != 308 || h.Get("Location") != "/%E9%A1%B9%E7%9B%AE/?q=1" {
		t.Fatal(code, h)
	}
	for _, p := range []string{"no-index", "no-index/", "missing", "media.wav/"} {
		if code, _, _ := get(t, "GET", url+p, nil); code != 404 {
			t.Fatal(p, code)
		}
	}
	stop()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("shutdown timed out")
	}
	if conn, err := net.DialTimeout("tcp", strings.TrimSuffix(strings.TrimPrefix(url, "http://"), "/"), time.Second); err == nil {
		conn.Close()
		t.Fatal("listener remained open")
	}
}

func TestRejectsOutsidePathsMethodsHostsAndExcessiveRanges(t *testing.T) {
	site, _ := fixture(t)
	url, _, _ := running(t, site)
	for _, p := range []string{"../outside/secret.txt", "%2e%2e/outside/secret.txt", "%2e%2e%5coutside%5csecret.txt",
		"//outside/secret.txt", "a/./index.html", "C:%5cWindows", "data.json:stream", "a%00b", strings.Repeat("x/", 66) + "f"} {
		code, _, body := get(t, "GET", url+p, nil)
		if code != 404 || strings.Contains(body, "outside-content") {
			t.Fatal(p, code, body)
		}
	}
	for _, method := range []string{"POST", "PUT", "DELETE", "OPTIONS"} {
		code, h, _ := get(t, method, url+"index.html", nil)
		if code != 405 || h.Get("Allow") != "GET, HEAD" {
			t.Fatal(method, code, h)
		}
	}
	if code, _, _ := get(t, "GET", url, map[string]string{"Host": "example.invalid"}); code != 403 {
		t.Fatal(code)
	}
	for _, r := range []string{"bytes=50-51", "bytes=" + strings.Repeat("0-0,", 8) + "0-0", "bytes=" + strings.Repeat("1", 1025)} {
		code, h, _ := get(t, "GET", url+"media.wav", map[string]string{"Range": r})
		if code != 416 || h.Get("Content-Range") != "bytes */16" {
			t.Fatal(r, code, h)
		}
	}
	code, h, body := get(t, "GET", url+"media.wav", map[string]string{"Range": "bytes=0-1,4-5"})
	if code != 206 || !strings.HasPrefix(h.Get("Content-Type"), "multipart/byteranges;") || !strings.Contains(body, "01") || !strings.Contains(body, "45") {
		t.Fatal(code, h, body)
	}
}

func TestDirectoryLinksCannotExposeSiblingsOrReplaceTheSite(t *testing.T) {
	site, base := fixture(t)
	makeDirectoryLink(t, filepath.Join(base, "outside"), filepath.Join(site, "escape"))
	url, _, _ := running(t, site)
	if code, _, body := get(t, "GET", url+"escape/secret.txt", nil); code != 404 || strings.Contains(body, "outside-content") {
		t.Fatal(code, body)
	}
	alias := filepath.Join(base, "alias")
	makeDirectoryLink(t, site, alias)
	if handler, err := newSite(alias, "127.0.0.1:0"); err == nil {
		handler.root.Close()
		t.Fatal("accepted linked site root")
	}
}

func TestFailedStartupAndRequestLimits(t *testing.T) {
	site, base := fixture(t)
	for _, p := range []string{filepath.Join(base, "absent"), filepath.Join(site, "no-index"), filepath.Join(site, "data.json")} {
		if s, err := newSite(p, "127.0.0.1:1"); err == nil {
			s.root.Close()
			t.Fatal("accepted", p)
		}
	}
	for _, argv := range [][]string{{"--port=-1", "--site", site}, {"--port=65536", "--site", site}, {"unknown"}, {"--not-a-flag"}} {
		var out, errOut bytes.Buffer
		if code := run(context.Background(), argv, &out, &errOut); code == 0 || out.Len() != 0 || errOut.Len() == 0 {
			t.Fatal(argv, code)
		}
	}
	s, err := newSite(site, "127.0.0.1:1")
	if err != nil {
		t.Fatal(err)
	}
	defer s.root.Close()
	for i := 0; i < cap(s.active); i++ {
		s.active <- struct{}{}
	}
	r := httptest.NewRequest("GET", "http://127.0.0.1:1/index.html", nil)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 503 {
		t.Fatal(w.Code)
	}
}
