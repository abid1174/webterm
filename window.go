package main

import (
	"os/exec"
	"runtime"
	"strings"

	webview "github.com/webview/webview_go"
)

// The native window must run on the main OS thread on macOS.
func init() { runtime.LockOSThread() }

// runWindow shows url in a native window (WebKit, the engine Safari uses) and
// blocks until the window is closed.
//
// The page detects these bindings and switches to Mac shortcuts (Cmd+T,
// Cmd+W, Cmd+C/V, Cmd+Q, ...). The window has no browser menu, so copy,
// paste and quit go through these functions instead.
func runWindow(url string) {
	w := webview.New(false)
	defer w.Destroy()
	w.SetTitle("Bangla Terminal")
	w.SetSize(1100, 720, webview.HintNone)

	must(w.Bind("nativeSetTitle", func(title string) {
		w.Dispatch(func() { w.SetTitle(title) })
	}))
	must(w.Bind("nativeQuit", func() {
		w.Dispatch(w.Terminate)
	}))
	must(w.Bind("nativeClipboardRead", func() (string, error) {
		out, err := utf8Cmd("pbpaste").Output()
		return string(out), err
	}))
	must(w.Bind("nativeClipboardWrite", func(text string) error {
		cmd := utf8Cmd("pbcopy")
		cmd.Stdin = strings.NewReader(text)
		return cmd.Run()
	}))

	w.Navigate(url)
	w.Run()
}

// utf8Cmd runs a command with a UTF-8 locale. Apps opened from Finder have no
// LANG set, and pbcopy/pbpaste would then garble Bangla.
func utf8Cmd(name string) *exec.Cmd {
	cmd := exec.Command(name)
	cmd.Env = withEnv(cmd.Environ(), map[string]string{"LANG": "en_US.UTF-8", "LC_CTYPE": "UTF-8"})
	return cmd
}

func must(err error) {
	if err != nil {
		panic(err)
	}
}
