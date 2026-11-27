// Column widths for Bangla, matching macOS libc wcwidth() exactly.
//
// zsh, bash and most CLI tools ask wcwidth() how many columns a character
// takes. macOS returns 0 for every Bangla vowel sign and mark (both "Mn" and
// "Mc"), while xterm.js's Unicode 11 table returns 1 for the spacing ones
// (া ি ী ো ৌ ং ঃ …). If the two disagree, the cursor drifts as you type.
// Verified on macOS 26 with a small C program calling wcwidth().
export const BANGLA_ZERO_WIDTH = new Set([
  0x0981, 0x0982, 0x0983, 0x09bc, 0x09be, 0x09bf, 0x09c0, 0x09c1, 0x09c2,
  0x09c3, 0x09c4, 0x09c7, 0x09c8, 0x09cb, 0x09cc, 0x09cd, 0x09d7, 0x09e2,
  0x09e3, 0x09fe,
]);

export function isBangla(cp) {
  return (cp >= 0x0980 && cp <= 0x09ff) || cp === 0x0964 || cp === 0x0965;
}

// Builds an xterm.js Unicode provider: Unicode 11 widths everywhere, with
// macOS widths for Bangla. `base` is the Unicode 11 provider.
export function createMacBanglaProvider(base) {
  return {
    version: 'macos-bangla',
    wcwidth(cp) {
      if (cp >= 0x0980 && cp <= 0x09ff) return BANGLA_ZERO_WIDTH.has(cp) ? 0 : 1;
      return base.wcwidth(cp);
    },
    // Same joining rule as xterm's built-in providers: a zero-width character
    // attaches to the cell before it.
    charProperties(cp, preceding) {
      let width = this.wcwidth(cp);
      let shouldJoin = width === 0 && preceding !== 0;
      if (shouldJoin) {
        const precedingWidth = (preceding >> 1) & 3;
        if (precedingWidth === 0) shouldJoin = false;
        else if (precedingWidth > width) width = precedingWidth;
      }
      return ((width & 3) << 1) | (shouldJoin ? 1 : 0);
    },
  };
}
