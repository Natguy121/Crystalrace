// Copies the build in dist/ to the repository root (index.html + assets/) for GitHub Pages.
import { cpSync, rmSync, renameSync, existsSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const dist = new URL('../dist/', import.meta.url);
if (existsSync(new URL('dist/game.html', root))) renameSync(new URL('dist/game.html', root), new URL('dist/index.html', root));
rmSync(new URL('assets/', root), { recursive: true, force: true });
cpSync(new URL('assets/', dist), new URL('assets/', root), { recursive: true });
cpSync(new URL('index.html', dist), new URL('index.html', root));
writeFileSync(new URL('.nojekyll', root), '');
console.log('Copied the build to index.html and assets/ for GitHub Pages.');
