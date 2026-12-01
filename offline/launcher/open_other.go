//go:build !unix

package main

import "os"

func openStatic(root *os.Root, name string) (*os.File, error) {
	return root.Open(name)
}
