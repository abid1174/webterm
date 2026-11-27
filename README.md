# Bangla Terminal

A web-based terminal for macOS that renders **Bangla (বাংলা) properly**: conjuncts
(ক্ষ ত্র জ্ঞ), reph (কর্ম), and vowel signs that go before or around a letter (কি কৈ কৌ).

It's a small Go server that runs your shell, plus a browser UI built on xterm.js.
Everything, including the fonts, is embedded in one binary and works offline.

## Run it

```sh
go build -o bangla-terminal .
./bangla-terminal
```

It opens your browser at `http://127.0.0.1:4747/?token=…`. Use the exact link it prints,
because the token is required.

| Flag | Default | What it does |
|---|---|---|
| `-port` | `4747` | Port to listen on (always `127.0.0.1`) |
| `-shell` | `$SHELL` | Shell to run |
| `-no-open` | off | Don't open the browser |
| `-dev` | off | Serve `web/` from disk, so UI edits only need a page reload |

Set `BANGLA_TERMINAL_TOKEN` to use a fixed token instead of a random one.

## Tabs

Each tab runs its own shell. Click **+** or use these shortcuts. They use Ctrl because
the browser reserves Cmd+T, Cmd+W and Cmd+1–9 for its own tabs.

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+T` | New tab |
| `Ctrl+Shift+W` | Close tab (typing `exit` also closes it) |
| `Ctrl+1` … `Ctrl+8` | Go to tab 1–8 |
| `Ctrl+9` | Go to the last tab |
| `Ctrl+Shift+[` / `]` | Previous / next tab |

Middle-click a tab to close it. A tab shows the title its shell sets (for example the
current folder, if your zsh theme sets one), or "Shell N" otherwise.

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
web/
  app.js                 terminal setup and connection
  bangla-layer.js        draws shaped Bangla over the terminal
  bangla-widths.js       macOS-compatible column widths
  fonts/bn-blank.otf     invisible Bangla font (generated)
  vendor/                xterm.js and fonts (copied from npm)
scripts/
  vendor.sh              refreshes web/vendor from node_modules
  make-blank-font.js     regenerates bn-blank.otf
samples/bangla.txt       test text
```

Node is only needed to update the vendored files: `npm install && npm run vendor && npm run font`.

## Security

Anyone who can open the terminal page controls your Mac, so the server:

- listens only on `127.0.0.1`,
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
