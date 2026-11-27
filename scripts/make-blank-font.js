// Generates web/fonts/bn-blank.otf: a font whose Bangla glyphs are empty.
//
// xterm.js draws text one cell at a time, which breaks Bangla shaping. We let
// xterm "draw" Bangla with this invisible font (so it still reserves the cells,
// and keeps its cursor and selection), and paint the real, properly shaped
// Bangla on top in web/bangla-layer.js.
import opentype from 'opentype.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANGLA_ZERO_WIDTH } from '../web/bangla-widths.js';

const UPM = 1000;
const ADVANCE = 600; // matches the advance of common monospace fonts (0.6em)

const codepoints = [];
for (let cp = 0x0980; cp <= 0x09ff; cp++) codepoints.push(cp);
codepoints.push(0x0964, 0x0965, 0x200c, 0x200d); // danda, double danda, ZWNJ, ZWJ

const glyphs = [
  new opentype.Glyph({ name: '.notdef', unicode: undefined, advanceWidth: ADVANCE, path: new opentype.Path() }),
  ...codepoints.map(
    (cp) =>
      new opentype.Glyph({
        name: `uni${cp.toString(16).toUpperCase().padStart(4, '0')}`,
        unicode: cp,
        advanceWidth: BANGLA_ZERO_WIDTH.has(cp) || cp === 0x200c || cp === 0x200d ? 0 : ADVANCE,
        path: new opentype.Path(),
      }),
  ),
];

const font = new opentype.Font({
  familyName: 'BnBlank',
  styleName: 'Regular',
  unitsPerEm: UPM,
  ascender: 800,
  descender: -200,
  glyphs,
});

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'fonts', 'bn-blank.otf');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(font.toArrayBuffer()));
console.log(`wrote ${out} (${codepoints.length} blank glyphs)`);
