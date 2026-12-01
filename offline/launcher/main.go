package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"syscall"
	"time"
)

func openBrowser(url string) error {
	var opener *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		opener = exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe"), "url.dll,FileProtocolHandler", url)
	case "darwin":
		opener = exec.Command("/usr/bin/open", url)
	case "linux":
		opener = exec.Command("xdg-open", url)
	default:
		return errors.New("no system browser opener for this operating system")
	}
	return opener.Run()
}

func serve(ctx context.Context, directory string, port int, ready func(string), stderr io.Writer) error {
	if port < 0 || port > 65535 {
		return errors.New("port must be between 0 and 65535")
	}
	ln, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
	if err != nil {
		return err
	}
	defer ln.Close()
	host := ln.Addr().String()
	site, err := newSite(directory, host)
	if err != nil {
		return err
	}
	defer site.root.Close()
	server := &http.Server{Handler: site, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second,
		WriteTimeout: 2 * time.Minute, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 32 << 10,
		ErrorLog: log.New(stderr, "HTTP: ", 0)}
	done := make(chan error, 1)
	go func() { done <- server.Serve(ln) }()
	ready("http://" + host + "/")
	select {
	case err = <-done:
		return err
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			_ = server.Close()
		}
		if err := <-done; err != nil && !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	}
}

func run(ctx context.Context, argv []string, stdout, stderr io.Writer) int {
	flags := flag.NewFlagSet("portfolio", flag.ContinueOnError)
	flags.SetOutput(stderr)
	site := flags.String("site", "", "site directory (default: site next to the executable)")
	port := flags.Int("port", 0, "loopback port (default: automatically chosen)")
	noBrowser := flags.Bool("no-browser", false, "print the URL without opening a browser")
	if err := flags.Parse(argv); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if flags.NArg() != 0 {
		fmt.Fprintln(stderr, "Unexpected positional argument.")
		return 2
	}
	if *site == "" {
		bin, err := os.Executable()
		if err != nil {
			fmt.Fprintln(stderr, err)
			return 1
		}
		*site = filepath.Join(filepath.Dir(bin), "site")
	}
	directory, err := filepath.Abs(*site)
	if err != nil {
		fmt.Fprintln(stderr, err)
		return 1
	}
	ready := func(url string) {
		fmt.Fprintln(stdout, url)
		fmt.Fprintln(stderr, "Keep this window open. Press Ctrl+C to stop.")
		if !*noBrowser {
			go func() {
				if err := openBrowser(url); err != nil {
					fmt.Fprintln(stderr, "Open the displayed URL in your browser.")
				}
			}()
		}
	}
	if err := serve(ctx, directory, *port, ready, stderr); err != nil {
		fmt.Fprintln(stderr, "Portfolio:", err)
		return 1
	}
	return 0
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	code := run(ctx, os.Args[1:], os.Stdout, os.Stderr)
	stop()
	os.Exit(code)
}
