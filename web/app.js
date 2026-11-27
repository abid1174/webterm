import { Terminal } from '/vendor/xterm.mjs';
import { FitAddon } from '/vendor/addon-fit.mjs';
import { Unicode11Addon } from '/vendor/addon-unicode11.mjs';
import { createMacBanglaProvider } from './bangla-widths.js';
import { BanglaLayer } from './bangla-layer.js';

const FONT_SIZE = 15;
const BANGLA_FONT = '"Noto Sans Bengali"';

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

const statusEl = document.getElementById('status');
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

const term = new Terminal({
  // Latin from JetBrains Mono; Bangla falls through to the invisible BnBlank.
  fontFamily: '"JetBrains Mono", BnBlank, Menlo, monospace',
  fontSize: FONT_SIZE,
  lineHeight: 1.4, // Bangla needs room above and below
  theme,
  cursorBlink: true,
  cursorStyle: 'bar', // a block cursor would hide the Bangla letter under it
  scrollback: 10000,
  macOptionIsMeta: true,
  allowProposedApi: true, // needed for terminal.unicode
});

// Column widths: Unicode 11 for everything, macOS widths for Bangla, so the
// terminal agrees with zsh about where the cursor is. activate() is how the
// addon hands over its provider; we keep it as the base.
let unicode11;
new Unicode11Addon().activate({ unicode: { register: (p) => (unicode11 = p) } });
term.unicode.register(createMacBanglaProvider(unicode11));
term.unicode.activeVersion = 'macos-bangla';

const fit = new FitAddon();
term.loadAddon(fit);
term.open(document.getElementById('terminal'));
fit.fit();

const bangla = new BanglaLayer(term, { fontFamily: BANGLA_FONT });
window.banglaTerminal = { term, bangla }; // handy for debugging in the console

// Connect to the shell.
const wsUrl = new URL('/pty', location.href);
wsUrl.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
wsUrl.search = new URLSearchParams({ token, cols: term.cols, rows: term.rows });
const ws = new WebSocket(wsUrl);
ws.binaryType = 'arraybuffer';

const send = (msg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));

ws.onopen = () => {
  showStatus('');
  term.focus();
};
ws.onmessage = (e) => term.write(typeof e.data === 'string' ? e.data : new Uint8Array(e.data));
ws.onclose = (e) => {
  term.write(`\r\n\x1b[2m[${e.reason || 'disconnected'}. Reload to start a new shell.]\x1b[0m\r\n`);
  showStatus(e.code === 1006 ? 'Could not connect. Is the server running, and is the token right?' : '');
};

term.onData((data) => send({ type: 'input', data }));
term.onResize(({ cols, rows }) => send({ type: 'resize', cols, rows }));
window.addEventListener('resize', () => fit.fit());
