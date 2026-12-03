/**
 * Copies the freshly built package (repo root) into node_modules/@talored/astro.
 * `npm install --install-links` copies a local package, but npm's cache can hand
 * back an older copy of the same version, so the files are refreshed here.
 */
import { cpSync, existsSync, rmSync } from 'node:fs';

const source = new URL('../../', import.meta.url);
const target = new URL('../node_modules/@talored/astro/', import.meta.url);

if (!existsSync(new URL('dist/', source))) {
    console.error('The package has no dist/. Run `npm run build` in the repo root first.');
    process.exit(1);
}

rmSync(target, { recursive: true, force: true });

for (const entry of ['package.json', 'README.md', 'dist', 'components', 'php']) {
    cpSync(new URL(entry, source), new URL(entry, target), { recursive: true });
}

console.log('node_modules/@talored/astro refreshed from the repo root.');
