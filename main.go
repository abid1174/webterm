// Bangla Terminal: a terminal that renders Bangla properly.
//
// The server runs your shell in a pseudo-terminal and streams it to a web UI
// over a WebSocket. The UI (in web/) is embedded in the binary. By default it
// opens in a native macOS window (see window.go); with -browser it runs as a
// server for your web browser instead.
//
// Security: this gives full shell access to whoever can connect, so it only
// listens on 127.0.0.1, only answers requests addressed to 127.0.0.1/localhost
// (blocks DNS rebinding), and the WebSocket needs a random per-launch token
// plus a same-origin request (blocks other websites in your browser).
package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/coder/websocket"
	"github.com/creack/pty"
)

//go:embed all:web
var webFS embed.FS

func main() {
	browser := flag.Bool("browser", false, "run as a server for your web browser instead of opening a window")
	port := flag.Int("port", 4747, "with -browser: port to listen on (127.0.0.1 only)")
	shell := flag.String("shell", defaultShell(), "shell to run")
	noOpen := flag.Bool("no-open", false, "with -browser: don't open the browser automatically")
	dev := flag.Bool("dev", false, "serve web/ from disk instead of the embedded copy (for editing the UI)")
	flag.Parse()

	token := os.Getenv("BANGLA_TERMINAL_TOKEN")
	if token == "" {
		token = randomToken()
	}

	var web fs.FS = os.DirFS("web")
	if !*dev {
		var err error
		if web, err = fs.Sub(webFS, "web"); err != nil {
			log.Fatal(err)
		}
	}

	if !*browser {
		// App mode: a private server on a random free port, shown in a native window.
		url, err := startServer(0, web, token, *shell)
		if err != nil {
			log.Fatal(err)
		}
		runWindow(url) // returns when the window closes
		return
	}

	url, err := startServer(*port, web, token, *shell)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("Bangla Terminal running. Open:\n\n  %s\n\nPress Ctrl+C to stop.\n", url)
	if !*noOpen {
		openBrowser(url)
	}
	select {} // serve until killed
}

// startServer listens on 127.0.0.1:port (0 = any free port), serves the UI and
// the shell connection in the background, and returns the URL to open.
func startServer(port int, web fs.FS, token, shell string) (string, error) {
	ln, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
	if err != nil {
		return "", fmt.Errorf("listen on port %d: %w", port, err)
	}
	addr := ln.Addr().String()
	actualPort := strconv.Itoa(ln.Addr().(*net.TCPAddr).Port)
	allowedHosts := map[string]bool{addr: true, "localhost:" + actualPort: true}

	mux := http.NewServeMux()
	mux.Handle("/", noCache(http.FileServerFS(web)))
	mux.HandleFunc("/pty", func(w http.ResponseWriter, r *http.Request) {
		if !tokenMatches(r.URL.Query().Get("token"), token) {
			http.Error(w, "bad token", http.StatusForbidden)
			return
		}
		servePTY(w, r, shell)
	})

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !allowedHosts[r.Host] {
			http.Error(w, "forbidden host", http.StatusForbidden)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		mux.ServeHTTP(w, r)
	})

	go func() {
		log.Fatal((&http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second}).Serve(ln))
	}()
	return fmt.Sprintf("http://%s/?token=%s", addr, token), nil
}

// clientMsg is what the browser sends: keystrokes or a new terminal size.
type clientMsg struct {
	Type string `json:"type"` // "input" or "resize"
	Data string `json:"data,omitempty"`
	Cols int    `json:"cols,omitempty"`
	Rows int    `json:"rows,omitempty"`
}

func servePTY(w http.ResponseWriter, r *http.Request, shell string) {
	// With no OriginPatterns, Accept only allows same-origin requests.
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	conn.SetReadLimit(1 << 20)
	defer conn.CloseNow()

	q := r.URL.Query()
	size := &pty.Winsize{Cols: clampSize(q.Get("cols"), 100, 500), Rows: clampSize(q.Get("rows"), 30, 300)}

	home, _ := os.UserHomeDir()
	cmd := exec.Command(shell, "-l")
	cmd.Dir = home
	cmd.Env = withEnv(os.Environ(), map[string]string{
		"TERM":         "xterm-256color",
		"COLORTERM":    "truecolor",
		"TERM_PROGRAM": "BanglaTerminal",
		"LANG":         envOr("LANG", "en_US.UTF-8"),
		"LC_CTYPE":     envOr("LC_CTYPE", "UTF-8"),
	})

	ptmx, err := pty.StartWithSize(cmd, size)
	if err != nil {
		conn.Close(websocket.StatusInternalError, "could not start shell")
		return
	}
	defer func() {
		_ = cmd.Process.Signal(syscall.SIGHUP)
		_ = ptmx.Close()
		go cmd.Wait() // reap the process
	}()

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	// Shell output -> browser. Sent as binary so UTF-8 characters split across
	// two reads are fine; xterm.js reassembles the bytes.
	go func() {
		defer cancel()
		buf := make([]byte, 32*1024)
		for {
			n, err := ptmx.Read(buf)
			if n > 0 {
				if werr := conn.Write(ctx, websocket.MessageBinary, buf[:n]); werr != nil {
					return
				}
			}
			if err != nil {
				conn.Close(websocket.StatusNormalClosure, "shell exited")
				return
			}
		}
	}()

	// Browser -> shell.
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		var msg clientMsg
		if json.Unmarshal(data, &msg) != nil {
			continue
		}
		switch msg.Type {
		case "input":
			if _, err := ptmx.Write([]byte(msg.Data)); err != nil {
				return
			}
		case "resize":
			_ = pty.Setsize(ptmx, &pty.Winsize{
				Cols: clampSize(strconv.Itoa(msg.Cols), 100, 500),
				Rows: clampSize(strconv.Itoa(msg.Rows), 30, 300),
			})
		}
	}
}

func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		h.ServeHTTP(w, r)
	})
}

func tokenMatches(given, want string) bool {
	return subtle.ConstantTimeCompare([]byte(given), []byte(want)) == 1
}

func randomToken() string {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		log.Fatal(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

func clampSize(s string, def, max int) uint16 {
	n, err := strconv.Atoi(s)
	if err != nil || n < 2 {
		n = def
	}
	if n > max {
		n = max
	}
	return uint16(n)
}

func defaultShell() string {
	if s := os.Getenv("SHELL"); s != "" {
		return s
	}
	return "/bin/zsh"
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

// withEnv returns env with the given keys set, replacing existing values.
func withEnv(env []string, set map[string]string) []string {
	out := make([]string, 0, len(env)+len(set))
	for _, kv := range env {
		k, _, _ := strings.Cut(kv, "=")
		if _, replaced := set[k]; !replaced {
			out = append(out, kv)
		}
	}
	for k, v := range set {
		out = append(out, k+"="+v)
	}
	return out
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "linux":
		cmd = exec.Command("xdg-open", url)
	default:
		return
	}
	if err := cmd.Start(); err != nil && !errors.Is(err, exec.ErrNotFound) {
		log.Printf("could not open browser: %v", err)
	}
}
