# Bangla Terminal

A terminal for macOS that renders **Bangla (বাংলা) properly**: conjuncts
(ক্ষ ত্র জ্ঞ), reph (কর্ম), and vowel signs that go before or around a letter (কি কৈ কৌ).

It's a small Go program that runs your shell, with a UI built on xterm.js. It runs as a
**Mac app** in its own window, or as a server for your **web browser**. Everything,
including the fonts, is embedded in one binary and works offline.

## Install

1. Download the latest **Bangla-Terminal-…-macOS.zip** from
   [Releases](https://github.com/abid1174/webterm/releases/latest) and unzip it.
2. Drag **Bangla Terminal** into your **Applications** folder.
3. Open it. macOS blocks it the first time, because the app isn't notarized by Apple yet.
   Go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway**
   next to "Bangla Terminal". You only need to do this once.

   Or, in Terminal: `xattr -dr com.apple.quarantine "/Applications/Bangla Terminal.app"`

Works on Apple Silicon and Intel Macs, macOS 11 or later.

### Build it yourself

Needs Go and Xcode's command line tools (`xcode-select --install`).

```sh
sh scripts/build-app.sh --install   # builds "Bangla Terminal.app" into /Applications
```

Leave out `--install` to only build it into `build/`. `--release` makes a universal
(Apple Silicon + Intel) build and zips it.

### Publishing a release

Push a version tag and GitHub Actions builds the app and publishes it on the Releases page:

```sh
git tag v0.2.0 && git push origin v0.2.0
```

## Mac app

Open **Bangla Terminal** from Launchpad, Spotlight or the Dock.

The app uses the macOS shortcuts you'd expect:

| Shortcut | Action |
|---|---|
| `⌘T` | New tab |
| `⌘W` | Close tab (closing the last one quits; typing `exit` also closes it) |
| `⌘1` … `⌘8` / `⌘9` | Go to tab 1–8 / the last tab |
| `⌘⇧[` / `⌘⇧]` | Previous / next tab |
| `⌘C` / `⌘V` | Copy selection / paste |
| `⌘A` | Select all |
| `⌘K` | Clear |
| `⌘=` / `⌘-` / `⌘0` | Bigger / smaller / reset text size (remembered) |
| `⌘Q` | Quit |

## In a web browser

```sh
go build -o bangla-terminal .
./bangla-terminal -browser
```

It opens your browser at `http://127.0.0.1:4747/?token=…`. Use the exact link it prints,
because the token is required.

| Flag | Default | What it does |
|---|---|---|
| `-browser` | off | Run as a server for your browser instead of opening a window |
| `-port` | `4747` | With `-browser`: port to listen on (always `127.0.0.1`) |
| `-no-open` | off | With `-browser`: don't open the browser |
| `-shell` | `$SHELL` | Shell to run |
| `-dev` | off | Serve `web/` from disk, so UI edits only need a reload |

Set `BANGLA_TERMINAL_TOKEN` to use a fixed token instead of a random one.

In a browser, tab shortcuts use Ctrl, because the browser reserves Cmd+T, Cmd+W and
Cmd+1–9 for its own tabs:

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+T` | New tab |
| `Ctrl+Shift+W` | Close tab (typing `exit` also closes it) |
| `Ctrl+1` … `Ctrl+8` / `Ctrl+9` | Go to tab 1–8 / the last tab |
| `Ctrl+Shift+[` / `]` | Previous / next tab |

In both modes, middle-click a tab to close it. A tab shows the title its shell sets (for
example the current folder, if your zsh theme sets one), or "Shell N" otherwise.

Try it: `cat samples/bangla.txt`

## Why Bangla breaks in terminals, and how this fixes it

Terminals draw text one cell at a time. Bangla can't be drawn that way, because letters
combine and reorder (ক + ্ + ষ → ক্ষ, and ি in কি is typed after ক but drawn before it).
On top of that, the shell (zsh) and the terminal must agree on how many columns each
character takes, or the cursor drifts while you type.

The fix has three parts:

1. **Column widths that match macOS** (`web/bangla-widths.js`). macOS's `wcwidth()`, which
   zsh uses, gives every Bangla vowel sign zero columns. xterm.js's default table disagrees
   for some of them, so we register a custom table that matches macOS exactly.
2. **An invisible font for xterm.js** (`web/fonts/bn-blank.otf`). xterm.js "draws" Bangla
   with blank glyphs. It still reserves the right cells and shows its cursor and selection,
   but its broken cell-by-cell Bangla never appears.
3. **A Bangla layer on top** (`web/bangla-layer.js`). It finds each Bangla phrase on screen
   and draws it as one piece of text in Noto Sans Bengali, so the browser shapes it
   correctly. Then it fits the phrase into exactly the cells the terminal gave it: first by
   picking a narrower width of the variable font (down to 62.5%), then by a slight squeeze,
   and only as a last resort by a smaller size.

The grid never changes, so the cursor stays in sync with the shell.

## Layout

```
main.go                  Go server: pty + WebSocket + embedded web UI
window.go                native macOS window (WebKit) for app mode
web/
  app.js                 terminal setup and connection
  bangla-layer.js        draws shaped Bangla over the terminal
  bangla-widths.js       macOS-compatible column widths
  fonts/bn-blank.otf     invisible Bangla font (generated)
  vendor/                xterm.js and fonts (copied from npm)
assets/icon.png          app icon (from scripts/make-icon.swift)
.github/workflows/       release workflow: builds and publishes the app on version tags
scripts/
  build-app.sh           builds "Bangla Terminal.app"
  make-icon.swift        draws the app icon
  vendor.sh              refreshes web/vendor from node_modules
  make-blank-font.js     regenerates bn-blank.otf
samples/bangla.txt       test text
```

Node is only needed to update the vendored files: `npm install && npm run vendor && npm run font`.

## Security

Anyone who can open the terminal page controls your Mac, so the server:

- listens only on `127.0.0.1` (the app uses a random free port each launch),
- requires a random per-launch token for the shell connection,
- rejects WebSocket connections from other websites (Origin check),
- rejects requests for any other hostname (blocks DNS-rebinding attacks).

Don't expose it to the internet. To reach it from your phone, use Tailscale (still
private) rather than a public tunnel.

## Known limits

- Bangla is squeezed to fit the columns macOS assigns. Phrases with many vowel signs
  (ভালোবাসি) get few columns, so they're drawn condensed.
- Inside a Bangla word, the cursor shows its terminal column, which can sit slightly off
  from the letter it's on, because shaped text isn't evenly spaced.
- Programs that count columns their own way (some versions of vim/neovim, some Node CLIs)
  may disagree with macOS widths and misplace Bangla.
