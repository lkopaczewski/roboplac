// Kopiuje pliki Pyodide z node_modules do public/pyodide, zeby aplikacja
// dzialala bez CDN (i bez problemow z naglowkami COOP/COEP).
import { cpSync, mkdirSync, existsSync } from 'node:fs';
const src = 'node_modules/pyodide';
const dst = 'public/pyodide';
if (!existsSync(src)) process.exit(0);
mkdirSync(dst, { recursive: true });
for (const f of ['pyodide.mjs', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) {
  cpSync(`${src}/${f}`, `${dst}/${f}`);
}
console.log('pyodide -> public/pyodide');
