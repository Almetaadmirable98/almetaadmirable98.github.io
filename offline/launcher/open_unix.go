//go:build unix

package main

import (
	"os"
	"syscall"
)

// Nonblocking open lets the subsequent regular-file check reject a FIFO
// immediately, even if a directory entry was replaced during the request.
func openStatic(root *os.Root, name string) (*os.File, error) {
	return root.OpenFile(name, os.O_RDONLY|syscall.O_NONBLOCK, 0)
}
