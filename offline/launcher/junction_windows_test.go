package main

import (
	"os"
	"os/exec"
	"testing"
)

// A directory junction uses a Windows reparse point and usually needs no
// elevation, unlike a file symlink on an installation without Developer Mode.
func makeDirectoryLink(t *testing.T, target, link string) {
	t.Helper()
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
		"$ErrorActionPreference='Stop'; New-Item -ItemType Junction -Path $env:TEST_LINK -Target $env:TEST_TARGET | Out-Null")
	cmd.Env = append(os.Environ(), "TEST_LINK="+link, "TEST_TARGET="+target)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("create junction: %s: %s", err, output)
	}
}
