/**
 * Project colours. Projects store a plain `#RRGGBB`; the 12 palette colours are rendered through the
 * theme's `--st-proj-N` tokens (so the light theme can darken them), any other colour is used as-is
 * with a text colour picked by {@link onColor}.
 */

/** The design system's project palette (dark-theme values, as stored in the database). */
export const PROJECT_PALETTE: readonly string[] = [
  '#00CAE1',
  '#FE8C2C',
  '#C78FFF',
  '#53CA6D',
  '#FF7AA5',
  '#7BA8FF',
  '#DAA500',
  '#00CFA1',
  '#FF7D76',
  '#F17FD3',
  '#A5BB16',
  '#00BAFF',
];

export const PROJECT_PALETTE_NAMES: readonly string[] = [
  'Cyan',
  'Orange',
  'Violet',
  'Green',
  'Pink',
  'Blue',
  'Amber',
  'Teal',
  'Coral',
  'Magenta',
  'Lime',
  'Sky',
];

const DARK_TEXT = '#07080c';
const LIGHT_TEXT = '#ffffff';
const FALLBACK = '#7f8796';

function parseHex(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const digits =
    match[1].length === 3
      ? match[1]
          .split('')
          .map((d) => d + d)
          .join('')
      : match[1];
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)) as [number, number, number];
}

/** WCAG relative luminance of a hex colour (0..1); `null` when the value is not a hex colour. */
export function relativeLuminance(hex: string): number | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Text colour for a fill: near-black above luminance 0.179, white below (max-contrast crossover). */
export function onColor(hex: string): string {
  const lum = relativeLuminance(hex);
  return lum !== null && lum > 0.179 ? DARK_TEXT : LIGHT_TEXT;
}

/** Index of `hex` in {@link PROJECT_PALETTE}, case-insensitive; `-1` when it is a custom colour. */
export function paletteIndex(hex: string): number {
  const needle = hex.trim().toUpperCase();
  return PROJECT_PALETTE.findIndex((c) => c === needle);
}

export interface ProjectColorVars {
  '--c': string;
  '--oc': string;
}

/** CSS custom properties (`--c` fill, `--oc` text on fill) for a project colour. */
export function projectColorVars(hex: string | null | undefined): ProjectColorVars {
  if (!hex || !parseHex(hex)) return { '--c': FALLBACK, '--oc': onColor(FALLBACK) };
  const index = paletteIndex(hex);
  return index >= 0
    ? { '--c': `var(--st-proj-${index + 1})`, '--oc': 'var(--st-on-proj)' }
    : { '--c': hex, '--oc': onColor(hex) };
}
