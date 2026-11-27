// The Bangla layer: draws Bangla text properly on top of xterm.js.
//
// xterm.js lays text out one cell at a time, which breaks Bangla: conjuncts
// (ক্ষ) fall apart and pre-base vowel signs (ি in কি) land in the wrong place.
// Underneath, xterm draws Bangla with an invisible font (BnBlank), so it
// still reserves the right cells and shows its cursor and selection. This
// layer finds each run of Bangla cells and draws the whole run as one
// piece of text, so the browser shapes it, then fits it into exactly the
// cells the terminal gave it. The grid, and so the cursor, never changes.
import { isBangla } from './bangla-widths.js';

export class BanglaLayer {
  /**
   * @param {import('@xterm/xterm').Terminal} term  an opened terminal
   * @param {object} opts
   * @param {string} opts.fontFamily   CSS font family for Bangla
   * @param {number} [opts.scale]      Bangla font size relative to the terminal's
   * @param {number} [opts.minSqueeze] narrowest horizontal squeeze before shrinking instead
   */
  constructor(term, { fontFamily, scale = 1.0, minSqueeze = 0.75 }) {
    this.term = term;
    this.fontFamily = fontFamily;
    this.scale = scale;
    this.minSqueeze = minSqueeze;

    this.screen = term.element.querySelector('.xterm-screen');
    this.el = document.createElement('div');
    this.el.className = 'bn-layer';
    this.el.setAttribute('aria-hidden', 'true'); // xterm already exposes the text
    this.screen.appendChild(this.el);

    this.rowEls = [];
    this.rowHtml = [];
    this.cell = undefined;
    this.measureCtx = document.createElement('canvas').getContext('2d');
    this.widths = new Map();
    this.frame = 0;

    const schedule = () => this.schedule();
    term.onRender(schedule);
    term.onResize(schedule);
    term.onScroll(schedule);
    term.onWriteParsed(schedule);
    this.schedule();
  }

  schedule() {
    if (!this.frame) this.frame = requestAnimationFrame(() => ((this.frame = 0), this.render()));
  }

  // Re-measure text after options such as the font size change.
  invalidate() {
    this.widths.clear();
    this.rowHtml = [];
    this.schedule();
  }

  render() {
    const term = this.term;
    const buf = term.buffer.active;
    const rect = this.screen.getBoundingClientRect();
    if (!rect.width || !term.cols) return;
    const cellW = rect.width / term.cols;
    const cellH = rect.height / term.rows;
    const fontSize = term.options.fontSize * this.scale;
    const colors = new ColorResolver(term.options.theme || {}, term.options.drawBoldTextInBrightColors !== false);

    this.syncRowCount(term.rows, cellH);

    for (let y = 0; y < term.rows; y++) {
      const line = buf.getLine(buf.viewportY + y);
      const html = line ? this.rowToHtml(line, term.cols, cellW, cellH, fontSize, colors) : '';
      if (this.rowHtml[y] !== html) {
        this.rowHtml[y] = html;
        this.rowEls[y].innerHTML = html;
      }
    }
  }

  syncRowCount(rows, cellH) {
    while (this.rowEls.length < rows) {
      const row = document.createElement('div');
      row.className = 'bn-row';
      this.el.appendChild(row);
      this.rowEls.push(row);
    }
    while (this.rowEls.length > rows) this.rowEls.pop().remove();
    this.rowHtml.length = Math.min(this.rowHtml.length, rows);
    this.rowEls.forEach((row, y) => {
      const top = `${y * cellH}px`;
      if (row.style.top !== top) row.style.top = top;
      row.style.height = `${cellH}px`;
    });
  }

  // Builds the HTML for one row: one absolutely placed span per Bangla run.
  //
  // A run is a phrase: Bangla words plus the spaces between them. macOS gives
  // vowel signs zero columns, so a word like "কি" gets 1 cell while "ক্ষ"
  // gets 2. Fitting whole phrases spreads that unevenness out, so text on a
  // line stays one consistent size instead of every word being scaled alone.
  rowToHtml(line, cols, cellW, cellH, fontSize, colors) {
    let html = '';
    let run = null;
    let pendingSpaces = 0; // blank cells after the run, kept if Bangla follows
    const flush = () => {
      if (run) html += this.runToHtml(run, cellW, cellH, fontSize);
      run = null;
      pendingSpaces = 0;
    };

    for (let x = 0; x < cols; x++) {
      const cell = (this.cell = line.getCell(x, this.cell));
      if (!cell) break;
      const width = cell.getWidth();
      if (width === 0) continue; // right half of a wide (CJK) character
      const chars = cell.getChars();
      if (run && (chars === '' || chars === ' ')) {
        pendingSpaces++;
        continue;
      }
      if (!chars || !isBangla(chars.codePointAt(0)) || cell.isInvisible()) {
        flush();
        continue;
      }
      const style = cellStyle(cell, colors);
      if (run && run.style.key === style.key && run.end + pendingSpaces === x) {
        run.text += ' '.repeat(pendingSpaces) + chars;
        run.end = x + width;
        pendingSpaces = 0;
      } else {
        flush();
        run = { start: x, end: x + width, text: chars, style };
      }
    }
    flush();
    return html;
  }

  runToHtml(run, cellW, cellH, fontSize) {
    const { style } = run;
    const box = (run.end - run.start) * cellW;

    // Fit the shaped text into its cells, gentlest option first:
    //  1. the widest cut of the font that fits (normal down to extra-condensed),
    //  2. then a slight horizontal squeeze,
    //  3. and only as a last resort, a smaller size.
    let stretch = STRETCHES[STRETCHES.length - 1];
    let natural = 0;
    for (const s of STRETCHES) {
      natural = this.measure(run.text, fontSize, style.bold, s);
      stretch = s;
      if (natural <= box) break;
    }
    let squeeze = 1;
    let size = fontSize;
    if (natural > box && natural > 0) {
      const fit = box / natural;
      squeeze = Math.max(fit, this.minSqueeze);
      size = fontSize * (fit / squeeze);
    }

    // Note: the `font` shorthand resets line-height and font-stretch, so both
    // must come after it.
    let css =
      `left:${run.start * cellW}px;` +
      `font:${style.bold ? 700 : 400} ${size.toFixed(2)}px ${this.fontFamily};` +
      `line-height:${cellH}px;font-stretch:${stretch.percent};color:${style.color};`;
    if (squeeze !== 1) css += `transform:scaleX(${squeeze.toFixed(4)});`;
    if (style.italic) css += 'font-style:italic;';
    if (style.dim) css += 'opacity:0.5;';
    if (style.decoration) css += `text-decoration:${style.decoration};`;
    return `<span class="bn-run" style="${escapeHtml(css)}">${escapeHtml(run.text)}</span>`;
  }

  measure(text, fontSize, bold, stretch) {
    const key = `${bold ? 'b' : 'r'}${fontSize}${stretch.keyword}|${text}`;
    let w = this.widths.get(key);
    if (w === undefined) {
      const weight = bold ? 700 : 400;
      if (this.canvasStretches()) {
        // Canvas only understands the keyword form of font-stretch.
        this.measureCtx.font = `${weight} ${stretch.keyword} ${fontSize}px ${this.fontFamily}`;
        w = this.measureCtx.measureText(text).width;
      } else {
        const probe = this.probe();
        probe.style.font = `${weight} ${fontSize}px ${this.fontFamily}`;
        probe.style.fontStretch = stretch.percent;
        probe.textContent = text;
        w = probe.getBoundingClientRect().width;
      }
      if (this.widths.size > 5000) this.widths.clear();
      this.widths.set(key, w);
    }
    return w;
  }

  // Some engines (older WebKit) ignore font-stretch when measuring on a
  // canvas. Check once; if so, measure with a hidden element instead.
  canvasStretches() {
    if (this._canvasStretches === undefined) {
      const sample = 'বাংলা ভাষা';
      this.measureCtx.font = `400 normal 20px ${this.fontFamily}`;
      const normal = this.measureCtx.measureText(sample).width;
      this.measureCtx.font = `400 extra-condensed 20px ${this.fontFamily}`;
      const condensed = this.measureCtx.measureText(sample).width;
      this._canvasStretches = condensed < normal * 0.95;
    }
    return this._canvasStretches;
  }

  probe() {
    if (!this._probe) {
      this._probe = document.createElement('span');
      this._probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre';
      this.el.appendChild(this._probe);
    }
    return this._probe;
  }
}

// Font widths to try, widest first. Noto Sans Bengali's width axis goes
// down to 62.5% (extra-condensed).
const STRETCHES = [
  { keyword: 'normal', percent: '100%' },
  { keyword: 'semi-condensed', percent: '87.5%' },
  { keyword: 'condensed', percent: '75%' },
  { keyword: 'extra-condensed', percent: '62.5%' },
];

function cellStyle(cell, colors) {
  const bold = !!cell.isBold();
  let fg = colors.fg(cell, bold);
  if (cell.isInverse()) fg = colors.bg(cell);
  const decoration = [cell.isUnderline() && 'underline', cell.isStrikethrough() && 'line-through', cell.isOverline() && 'overline']
    .filter(Boolean)
    .join(' ');
  const italic = !!cell.isItalic();
  const dim = !!cell.isDim();
  return { color: fg, bold, italic, dim, decoration, key: `${fg}|${+bold}${+italic}${+dim}|${decoration}` };
}

// Turns a cell's color attributes into CSS colors, using the terminal theme.
class ColorResolver {
  constructor(theme, boldIsBright) {
    this.theme = theme;
    this.boldIsBright = boldIsBright;
    this.palette = buildPalette(theme);
  }
  fg(cell, bold) {
    if (cell.isFgRGB()) return hex(cell.getFgColor());
    if (cell.isFgPalette()) {
      let i = cell.getFgColor();
      if (bold && this.boldIsBright && i < 8) i += 8;
      return this.palette[i];
    }
    return this.theme.foreground || '#ffffff';
  }
  bg(cell) {
    if (cell.isBgRGB()) return hex(cell.getBgColor());
    if (cell.isBgPalette()) return this.palette[cell.getBgColor()];
    return this.theme.background || '#000000';
  }
}

const ANSI_NAMES = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
];
const ANSI_DEFAULTS = [
  '#2e3436', '#cc0000', '#4e9a06', '#c4a000', '#3465a4', '#75507b', '#06989a', '#d3d7cf',
  '#555753', '#ef2929', '#8ae234', '#fce94f', '#729fcf', '#ad7fa8', '#34e2e2', '#eeeeec',
];

// The standard 256-color xterm palette, with the first 16 taken from the theme.
function buildPalette(theme) {
  const p = ANSI_NAMES.map((name, i) => theme[name] || ANSI_DEFAULTS[i]);
  const steps = [0, 95, 135, 175, 215, 255];
  for (let i = 0; i < 216; i++) {
    p.push(rgb(steps[Math.floor(i / 36) % 6], steps[Math.floor(i / 6) % 6], steps[i % 6]));
  }
  for (let i = 0; i < 24; i++) {
    const v = 8 + i * 10;
    p.push(rgb(v, v, v));
  }
  return p;
}

const rgb = (r, g, b) => hex((r << 16) | (g << 8) | b);
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
