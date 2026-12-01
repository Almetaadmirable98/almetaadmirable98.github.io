//go:build unix

package main

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func makeDirectoryLink(t *testing.T, target, link string) {
	t.Helper()
	relative, err := filepath.Rel(filepath.Dir(link), target)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(relative, link); err != nil {
		t.Fatal(err)
	}
}

func TestFIFOIsNotOpenedForBlockingRead(t *testing.T) {
	site, _ := fixture(t)
	if err := syscall.Mkfifo(filepath.Join(site, "pipe"), 0600); err != nil {
		t.Fatal(err)
	}
	url, _, _ := running(t, site)
	if code, _, _ := get(t, "GET", url+"pipe", nil); code != 404 {
		t.Fatal(code)
	}
}
