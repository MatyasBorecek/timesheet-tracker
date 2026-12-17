// Contrast contract for design/tokens.css.  Usage: node design/tools/check-contrast.mjs
// Parses both theme blocks and checks every declared foreground/background pair. Exit 1 on any failure.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'tokens.css'), 'utf8');

function block(selectorRe) {
  const m = css.match(selectorRe);
  if (!m) throw new Error('block not found: ' + selectorRe);
  let i = css.indexOf('{', m.index) + 1, depth = 1, start = i;
  while (depth) { const c = css[i++]; if (c === '{') depth++; else if (c === '}') depth--; }
  return css.slice(start, i - 1);
}
function vars(body) {
  const out = {};
  for (const m of body.matchAll(/(--st-[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
const themes = {
  dark: vars(block(/:root,\s*\n\[data-theme="dark"\]\s*\{/)),
  light: vars(block(/\n\[data-theme="light"\]\s*\{/)),
};

const hex = (h) => { h = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// colour token → rgb (supports #hex and rgb(r g b / a) composited over a backdrop)
function rgbOf(t, name, over) {
  const v = t[name];
  if (!v) throw new Error('missing ' + name);
  if (v.startsWith('#')) return hex(v);
  const m = v.match(/rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\s*\)/);
  if (!m) throw new Error('cannot parse ' + name + ': ' + v);
  const a = +m[4], bg = over || [0, 0, 0];
  return [0, 1, 2].map((i) => Math.round(+m[i + 1] * a + bg[i] * (1 - a)));
}

const surfaces = ['--st-bg-0', '--st-bg-1', '--st-bg-2', '--st-bg-3'];
const proj = Array.from({ length: 12 }, (_, i) => `--st-proj-${i + 1}`);

const checks = []; // [label, fg, bg, min]
const add = (label, fg, bg, min = 4.5) => checks.push({ label, fg, bg, min });

for (const s of surfaces) {
  add(`text-1 on ${s}`, '--st-text-1', s);
  add(`text-2 on ${s}`, '--st-text-2', s);
  add(`text-3 on ${s}`, '--st-text-3', s);
  add(`accent-text on ${s}`, '--st-accent-text', s);
  add(`live-text on ${s}`, '--st-live-text', s);
  add(`warn-text on ${s}`, '--st-warn-text', s);
  add(`danger-text on ${s}`, '--st-danger-text', s);
  add(`border-control on ${s} (UI 3:1)`, '--st-border-control', s, 3);
  add(`focus ring on ${s} (UI 3:1)`, '--st-focus', s, 3);
  for (const p of proj) add(`${p} as text/graphic on ${s}`, p, s, s === '--st-bg-3' ? 3 : 4.5);
}
add('on-accent on accent', '--st-on-accent', '--st-accent');
add('on-accent on accent-hover', '--st-on-accent', '--st-accent-hover');
add('on-accent on accent-press', '--st-on-accent', '--st-accent-press');
add('on-live on live', '--st-on-live', '--st-live');
add('on-warn on warn', '--st-on-warn', '--st-warn');
add('on-danger on danger', '--st-on-danger', '--st-danger');
add('text-on-inverse on bg-inverse', '--st-text-on-inverse', '--st-bg-inverse');
for (const p of proj) add(`on-proj on ${p}`, '--st-on-proj', p);
add('now-line on bg-1 (UI 3:1)', '--st-now', '--st-bg-1', 3);
add('accent fill on bg-1 (UI 3:1)', '--st-accent', '--st-bg-1', 3);
add('live fill on bg-1 (UI 3:1)', '--st-live', '--st-bg-1', 3);

let fail = 0, total = 0;
for (const [name, t] of Object.entries(themes)) {
  console.log(`\n== ${name} ==`);
  for (const c of checks) {
    const bg = rgbOf(t, c.bg);
    const fg = rgbOf(t, c.fg, bg);
    const r = cr(fg, bg);
    total++;
    const ok = r >= c.min;
    if (!ok) { fail++; console.log(`FAIL ${r.toFixed(2)} < ${c.min}  ${c.label}`); }
  }
}
console.log(`\n${total - fail}/${total} passed${fail ? `, ${fail} FAILED` : ''}`);
process.exit(fail ? 1 : 0);
