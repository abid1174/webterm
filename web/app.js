import { Terminal } from '/vendor/xterm.mjs';
import { FitAddon } from '/vendor/addon-fit.mjs';
import { Unicode11Addon } from '/vendor/addon-unicode11.mjs';
import { createMacBanglaProvider } from './bangla-widths.js';
import { BanglaLayer } from './bangla-layer.js';

const FONT_SIZE = 15;
const BANGLA_FONT = '"Noto Sans Bengali"';

// Running inside the Mac app's own window (window.go)? Then there's no browser
// to keep Cmd+T/W/1-9 for itself, so we use the real Mac shortcuts.
const native = typeof window.nativeQuit === 'function';
const KEYS = native
  ? { newTab: '⌘T', closeTab: '⌘W', tab: (n) => `⌘${n}` }
  : { newTab: 'Ctrl+Shift+T', closeTab: 'Ctrl+Shift+W', tab: (n) => `Ctrl+${n}` };

let fontSize = FONT_SIZE;
try {
  fontSize = Number(localStorage.getItem('fontSize')) || FONT_SIZE;
} catch {}

// Tokyo Night-ish theme.
const theme = {
  background: '#16161e',
  foreground: '#c0caf5',
  cursor: '#c0caf5',
  cursorAccent: '#16161e',
  selectionBackground: '#33467c',
  black: '#15161e', red: '#f7768e', green: '#9ece6a', yellow: '#e0af68',
  blue: '#7aa2f7', magenta: '#bb9af7', cyan: '#7dcfff', white: '#a9b1d6',
  brightBlack: '#414868', brightRed: '#f7768e', brightGreen: '#9ece6a', brightYellow: '#e0af68',
  brightBlue: '#7aa2f7', brightMagenta: '#bb9af7', brightCyan: '#7dcfff', brightWhite: '#c0caf5',
};

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const tabsEl = $('tabs');
const panesEl = $('panes');
const emptyEl = $('empty');

function showStatus(text) {
  statusEl.textContent = text;
  statusEl.hidden = !text;
}

const token = new URLSearchParams(location.search).get('token');
if (!token) {
  showStatus('Missing token. Open the link that the server printed in your terminal.');
  throw new Error('missing token');
}

// xterm measures its cell size when it opens, so the fonts must be ready first.
await Promise.all([
  document.fonts.load(`${FONT_SIZE}px "JetBrains Mono"`),
  document.fonts.load(`700 ${FONT_SIZE}px "JetBrains Mono"`),
  document.fonts.load(`${FONT_SIZE}px ${BANGLA_FONT}`, 'অ'),
  document.fonts.load(`700 ${FONT_SIZE}px ${BANGLA_FONT}`, 'অ'),
  document.fonts.load(`${FONT_SIZE}px BnBlank`, 'অ'),
]);

// Column widths: Unicode 11 for everything, macOS widths for Bangla, so the
// terminal agrees with zsh about where the cursor is. activate() is how the
// addon hands over its provider; we keep it as the base.
let unicode11;
new Unicode11Addon().activate({ unicode: { register: (p) => (unicode11 = p) } });
const banglaWidths = createMacBanglaProvider(unicode11);

// One tab: a terminal, its Bangla layer, and its own shell on the server.
class Session {
  static nextNumber = 1;

  constructor({ onExit, onTitle }) {
    this.number = Session.nextNumber++;
    this.title = '';
    this.onExit = onExit;
    this.onTitle = onTitle;

    this.pane = document.createElement('div');
    this.pane.className = 'pane';
    panesEl.appendChild(this.pane);

    this.term = new Terminal({
      // Latin from JetBrains Mono; Bangla falls through to the invisible BnBlank.
      fontFamily: '"JetBrains Mono", BnBlank, Menlo, monospace',
      fontSize,
      lineHeight: 1.4, // Bangla needs room above and below
      theme,
      cursorBlink: true,
      cursorStyle: 'bar', // a block cursor would hide the Bangla letter under it
      scrollback: 10000,
      macOptionIsMeta: true,
      allowProposedApi: true, // needed for terminal.unicode
    });
    this.term.unicode.register(banglaWidths);
    this.term.unicode.activeVersion = banglaWidths.version;

    this.fit = new FitAddon();
    this.term.loadAddon(this.fit);
    this.term.attachCustomKeyEventHandler((e) => !isTabShortcut(e)); // let tab shortcuts through
    this.term.open(this.pane);
    this.fit.fit();
    this.bangla = new BanglaLayer(this.term, { fontFamily: BANGLA_FONT });

    // Programs can set the title (e.g. oh-my-zsh shows the current folder).
    this.term.onTitleChange((t) => {
      this.title = t;
      this.onTitle(this);
    });
    this.connect();
  }

  get label() {
    return this.title || `Shell ${this.number}`;
  }

  connect() {
    const url = new URL('/pty', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({ token, cols: this.term.cols, rows: this.term.rows });
    const ws = (this.ws = new WebSocket(url));
    ws.binaryType = 'arraybuffer';

    const send = (msg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));
    ws.onopen = () => showStatus('');
    ws.onmessage = (e) => this.term.write(typeof e.data === 'string' ? e.data : new Uint8Array(e.data));
    ws.onclose = (e) => {
      if (this.closed) return;
      if (e.reason === 'shell exited') {
        this.onExit(this); // typing `exit` closes the tab, like a normal terminal
      } else {
        this.term.write(`\r\n\x1b[2m[${e.reason || 'disconnected'}. Press ${KEYS.closeTab} to close this tab.]\x1b[0m\r\n`);
        if (e.code === 1006) showStatus('Could not connect. Is the server running, and is the token right?');
      }
    };
    this.term.onData((data) => send({ type: 'input', data }));
    this.term.onResize(({ cols, rows }) => send({ type: 'resize', cols, rows }));
  }

  show(visible) {
    this.pane.classList.toggle('active', visible);
    if (visible) {
      this.fit.fit();
      this.bangla.schedule();
      this.term.focus();
    }
  }

  dispose() {
    this.closed = true;
    this.ws.close(); // the server ends the shell when the connection closes
    this.term.dispose();
    this.pane.remove();
  }
}

// The tab list and which tab is showing.
const tabs = {
  sessions: [],
  active: null,

  open() {
    const s = new Session({ onExit: (s) => this.close(s), onTitle: () => this.render() });
    this.sessions.push(s);
    this.activate(s);
    return s;
  },

  close(s) {
    const i = this.sessions.indexOf(s);
    if (i === -1) return;
    this.sessions.splice(i, 1);
    s.dispose();
    if (native && this.sessions.length === 0) {
      window.nativeQuit(); // closing the last tab closes the app, like Terminal.app's last window
      return;
    }
    if (this.active === s) {
      this.active = null;
      const next = this.sessions[Math.min(i, this.sessions.length - 1)];
      if (next) this.activate(next);
    }
    this.render();
  },

  activate(s) {
    if (!s) return;
    this.active = s;
    for (const other of this.sessions) other.show(other === s);
    this.render();
  },

  move(step) {
    const n = this.sessions.length;
    if (n < 2) return;
    const i = this.sessions.indexOf(this.active);
    this.activate(this.sessions[(i + step + n) % n]);
  },

  render() {
    tabsEl.replaceChildren(
      ...this.sessions.map((s, i) => {
        const tab = document.createElement('div');
        tab.className = 'tab' + (s === this.active ? ' active' : '');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(s === this.active));
        tab.title = i < 9 ? `${s.label}  (${KEYS.tab(i + 1)})` : s.label;

        const label = document.createElement('span');
        label.className = 'tab-label';
        label.textContent = s.label;

        const close = document.createElement('button');
        close.className = 'tab-close';
        close.setAttribute('aria-label', `Close ${s.label}`);
        close.title = `Close tab (${KEYS.closeTab})`;
        close.textContent = '×';
        close.addEventListener('click', (e) => {
          e.stopPropagation();
          this.close(s);
        });

        tab.addEventListener('mousedown', (e) => {
          if (e.button === 1) {
            e.preventDefault(); // middle-click closes, like browser tabs
            this.close(s);
          }
        });
        tab.addEventListener('click', () => this.activate(s));
        tab.append(label, close);
        return tab;
      }),
    );
    emptyEl.hidden = this.sessions.length > 0;
    document.title = this.active ? `${this.active.label} · Bangla Terminal` : 'Bangla Terminal';
    if (native) window.nativeSetTitle(this.active ? this.active.label : 'Bangla Terminal');
  },
};

// Ctrl/Cmd+9 goes to the last tab, as in browsers.
const switchTo = (n) => () => tabs.activate(n === 9 ? tabs.sessions.at(-1) : tabs.sessions[n - 1]);

// Keyboard shortcuts. Returns the action for a key event, or null.
function tabShortcut(e) {
  const key = e.key.toLowerCase();
  if (e.shiftKey && (e.metaKey || e.ctrlKey) && !e.altKey) {
    if (e.code === 'BracketLeft') return () => tabs.move(-1);
    if (e.code === 'BracketRight') return () => tabs.move(1);
  }

  if (native) {
    // Inside the app window: the usual Mac shortcuts.
    if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
    if (key === 't') return () => tabs.open();
    if (key === 'w') return () => tabs.active && tabs.close(tabs.active);
    if (key === 'q') return () => window.nativeQuit();
    if (key === 'c') return copySelection;
    if (key === 'v') return paste;
    if (key === 'a') return () => tabs.active?.term.selectAll();
    if (key === 'k') return () => tabs.active?.term.clear();
    if (key === '=' || key === '+') return () => zoom(1);
    if (key === '-') return () => zoom(-1);
    if (key === '0') return () => zoom(0);
    if (/^Digit[1-9]$/.test(e.code)) return switchTo(Number(e.code.slice(5)));
    return null;
  }

  // In a web browser, which keeps Cmd+T / Cmd+W / Cmd+1-9 for its own tabs
  // and won't let a page use them, so these use Ctrl instead.
  if (!e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.shiftKey && key === 't') return () => tabs.open();
  if (e.shiftKey && key === 'w') return () => tabs.active && tabs.close(tabs.active);
  if (!e.shiftKey && /^Digit[1-9]$/.test(e.code)) return switchTo(Number(e.code.slice(5)));
  return null;
}
const isTabShortcut = (e) => tabShortcut(e) !== null;

// Copy and paste in the app window, which has no browser menu to do it.
async function copySelection() {
  const text = tabs.active?.term.getSelection();
  if (text) await window.nativeClipboardWrite(text);
}
async function paste() {
  const term = tabs.active?.term;
  const text = term && (await window.nativeClipboardRead());
  if (text) term.paste(text); // handles bracketed paste for zsh/vim
}

// Text size: Cmd+= bigger, Cmd+- smaller, Cmd+0 reset. Remembered next time.
function zoom(step) {
  fontSize = step === 0 ? FONT_SIZE : Math.min(32, Math.max(10, fontSize + step));
  try {
    localStorage.setItem('fontSize', String(fontSize));
  } catch {}
  for (const s of tabs.sessions) {
    s.term.options.fontSize = fontSize;
    s.fit.fit();
    s.bangla.invalidate();
  }
}

window.addEventListener(
  'keydown',
  (e) => {
    const action = tabShortcut(e);
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    action();
  },
  true,
);

$('new-tab').title = `New tab (${KEYS.newTab})`;
$('empty-hint').textContent = `or press ${KEYS.newTab}`;
$('new-tab').addEventListener('click', () => tabs.open());
$('empty-new').addEventListener('click', () => tabs.open());
window.addEventListener('resize', () => tabs.sessions.forEach((s) => s.fit.fit()));

tabs.open();
window.banglaTerminal = tabs; // handy for debugging in the console
