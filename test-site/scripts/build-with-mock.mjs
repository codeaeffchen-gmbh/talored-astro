/**
 * Builds the site twice against the mock API and checks the output:
 * a delivery token build has only published content, a preview token build the drafts.
 *
 *   node scripts/build-with-mock.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { startMockApi } from './mock-api.mjs';

const server = await startMockApi();
const apiUrl = `http://127.0.0.1:${server.address().port}`;
const failures = [];

// Async on purpose: the mock server runs in this process and must keep answering.
function build(token) {
    rmSync('dist', { recursive: true, force: true });
    rmSync('.astro/data-store.json', { force: true });

    return new Promise((resolve, reject) => {
        const child = spawn('npx', ['astro', 'build'], {
            stdio: 'inherit',
            env: { ...process.env, TALORED_API_URL: apiUrl, TALORED_TOKEN: token, TALORED_RELEASE: '', TALORED_REVISION: '' },
        });

        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`astro build exited with ${code}`))));
    });
}

const read = (file) => (existsSync(`dist/${file}`) ? readFileSync(`dist/${file}`, 'utf8') : null);
const check = (label, condition) => {
    console.log(`${condition ? 'ok  ' : 'FAIL'} ${label}`);
    if (!condition) failures.push(label);
};

try {
    await build('mock-delivery');
    const home = read('index.html') ?? '';
    check('delivery: home page rendered with published headline', home.includes('Frisch gebacken') && !home.includes('(Entwurf)'));
    check('delivery: hero link resolved to /ueber-uns#team', home.includes('href="/ueber-uns#team"'));
    check('delivery: rich text bold + entry link resolved', home.includes('<strong>48 Stunden</strong>') && home.includes('href="/blog/neues-brot"'));
    check('delivery: faq rendered', home.includes('Habt ihr sonntags offen?'));
    check('delivery: footer uses the settings global', home.includes('Bäckerei Demo') && home.includes('06:00'));
    check('delivery: blog post with author reference', (read('blog/neues-brot/index.html') ?? '').includes('Bäckermeisterin'));
    check('delivery: no draft-only page', read('neu/index.html') === null);

    await build('mock-preview');
    check('preview: draft headline', (read('index.html') ?? '').includes('Frisch gebacken (Entwurf)'));
    check('preview: draft-only page exists', (read('neu/index.html') ?? '').includes('Nur im Entwurf'));
} finally {
    server.close();
}

if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exit(1);
}

console.log('\nAll mock build checks passed.');
