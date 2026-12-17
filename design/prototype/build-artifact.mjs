// Flattens the prototype into a self-contained folder that can be published as a plain web page
// (e.g. a sandboxed artifact): everything at one level, `../` paths rewritten, Download hidden.
//
//   node design/prototype/build-artifact.mjs [outDir]      (default: ./stint-prototype-dist next to cwd)
//
// The prototype itself needs no build step; this only exists for hosting where relative `../` URLs
// or file downloads are not available.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const design = resolve(here, '..');
const out = resolve(process.argv[2] ?? 'stint-prototype-dist');

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'fonts'), { recursive: true });

for (const f of readdirSync(here)) {
  if (f.endsWith('.js') || f.endsWith('.css')) cpSync(join(here, f), join(out, f));
}
cpSync(join(design, 'tokens.css'), join(out, 'tokens.css'));
cpSync(join(design, 'fonts.css'), join(out, 'fonts.css'));
cpSync(join(design, 'fonts'), join(out, 'fonts'), { recursive: true });

let html = readFileSync(join(here, 'index.html'), 'utf8');
html = html
  .replace('../tokens.css', 'tokens.css')
  .replace('../fonts.css', 'fonts.css')
  .replace('<script src="data.js"></script>', '<script>window.STINT_NO_DOWNLOAD = true;</script>\n<script src="data.js"></script>');
if (!html.includes('STINT_NO_DOWNLOAD') || html.includes('../')) throw new Error('index.html rewrite failed');
writeFileSync(join(out, 'index.html'), html);

console.log(`built ${out}`);
