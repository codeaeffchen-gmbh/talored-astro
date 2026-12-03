/**
 * Integration test against a real Talored CMS seeded with the bakery demo
 * (`php artisan migrate:fresh --seed` in the app repo; fixed local tokens
 * talored_dev_delivery / talored_dev_preview). Run by the app repo's CI
 * (.github/workflows/integration.yml) in phases, with CMS changes in between:
 *
 *   node scripts/cms-build.mjs initial      # preview + delivery build of the seeded state
 *   (CMS: talored:publish → release 2, the drafts incl. a new blog post)
 *   node scripts/cms-build.mjs published    # full sync (a new entry), drafts now live
 *   (CMS: talored:import <change> --publish → release 3, one page changed)
 *   node scripts/cms-build.mjs incremental  # incremental sync: only the changed page is fetched
 *
 * Env: TALORED_API_URL (default http://127.0.0.1:8000), TALORED_DELIVERY_TOKEN,
 * TALORED_PREVIEW_TOKEN. The data store (.astro/data-store.json) is kept between
 * the delivery builds of the phases, like the build cache in CI.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { findCmsUrls } from '@talored/astro/integration';

const phase = process.argv[2];
const apiUrl = process.env.TALORED_API_URL ?? 'http://127.0.0.1:8000';
const tokens = {
    delivery: process.env.TALORED_DELIVERY_TOKEN ?? 'talored_dev_delivery',
    preview: process.env.TALORED_PREVIEW_TOKEN ?? 'talored_dev_preview',
};
const failures = [];

function build(token, target = 'production') {
    rmSync('dist', { recursive: true, force: true });

    return new Promise((resolve, reject) => {
        let output = '';
        const child = spawn('npx', ['astro', 'build'], {
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env, TALORED_API_URL: apiUrl, TALORED_TOKEN: token, TALORED_TARGET: target, TALORED_RELEASE: '', TALORED_REVISION: '', TALORED_FULL_SYNC: '' },
        });

        for (const stream of [child.stdout, child.stderr]) {
            stream.on('data', (chunk) => {
                output += chunk;
                process.stdout.write(chunk);
            });
        }

        child.on('exit', (code) => (code === 0 ? resolve(output) : reject(new Error(`astro build exited with ${code}`))));
    });
}

const leaks = () => {
    const found = findCmsUrls('dist', apiUrl);
    if (found.length > 0) console.error(`  CMS URLs in: ${found.join(', ')}`);
    return found;
};
const read = (file) => (existsSync(`dist/${file}`) ? readFileSync(`dist/${file}`, 'utf8') : null);
const check = (label, condition) => {
    console.log(`${condition ? 'ok  ' : 'FAIL'} ${label}`);
    if (!condition) failures.push(label);
};

if (phase === 'initial') {
    rmSync('.astro/data-store.json', { force: true });
    const previewLog = await build(tokens.preview, 'preview');
    const previewHome = read('index.html') ?? '';
    check('preview: synced the drafts (revision)', /revision \d+ \(drafts\)/.test(previewLog));
    check('preview: draft headline', previewHome.includes('jetzt auch sonntags'));
    check('preview: draft-only blog post', read('blog/sonntagsbroetchen/index.html') !== null);
    check('preview: draft subpage in the page tree', read('ueber-uns/team/index.html') !== null);
    check('preview: links point into /_preview/', previewHome.includes('href="/_preview/ueber-uns"'));
    check('preview: no file links to the CMS', leaks().length === 0);
    check('preview: noindex (meta tag and headers)', previewHome.includes('name="robots" content="noindex') && (read('.htaccess') ?? '').includes('noindex'));

    // A fresh store for the delivery builds of the next phases.
    rmSync('.astro/data-store.json', { force: true });
    const log = await build(tokens.delivery);
    const home = read('index.html') ?? '';
    check('delivery: release 1, full sync', /release 1: \d+ entries/.test(log));
    check('delivery: published headline only', home.includes('Frisches Brot aus der Nachbarschaft') && !home.includes('jetzt auch sonntags'));
    check('delivery: blog post rendered', read('blog/neues-roggenbrot/index.html') !== null);
    check('delivery: no draft-only post', read('blog/sonntagsbroetchen/index.html') === null);
    check('delivery: settings global in the layout', home.includes('Bäckerei Brotzeit'));
    check('delivery: hero image downloaded and optimised', /<img[^>]+src="\/_astro\/[^"]+\.webp"[^>]*alt="Frisches Sauerteigbrot/.test(home));
    check('delivery: no file links to the CMS', leaks().length === 0);
    check('delivery: no draft subpage, no noindex', read('ueber-uns/team/index.html') === null && !home.includes('noindex') && !(read('.htaccess') ?? '').includes('noindex'));
    // M5: the seeded contact form, delivered by the PHP handler (space default).
    const contact = read('kontakt/index.html') ?? '';
    const forms = read('_forms/forms.php') ?? '';
    check('delivery: contact form rendered with its fields', /id="talored-form-[a-z0-9]+"/.test(contact) && contact.includes('name="worumGehtEs"') && contact.includes('action="/_forms/submit.php"'));
    check('delivery: privacy checkbox links the privacy page', contact.includes('href="/datenschutz"'));
    check('delivery: recipients only in forms.php, never in HTML', !contact.includes('info@baeckerei.test') && forms.includes('info@baeckerei.test'));
    check('delivery: PHP handler written', read('_forms/submit.php') !== null && read('_forms/challenge.php') !== null);
} else if (phase === 'published') {
    const log = await build(tokens.delivery);
    check('release 2: full sync (a new entry)', /release 2: \d+ entries/.test(log) && !log.includes('incremental sync'));
    check('release 2: published headline', (read('index.html') ?? '').includes('jetzt auch sonntags'));
    check('release 2: new blog post', read('blog/sonntagsbroetchen/index.html') !== null);
    check('release 2: subpage at its tree URL', (read('ueber-uns/team/index.html') ?? '').includes('Wer hier backt'));
    check('release 2: no file links to the CMS', leaks().length === 0);
} else if (phase === 'incremental') {
    const log = await build(tokens.delivery);
    check('release 3: incremental sync', /release 3: incremental sync/.test(log));
    check('release 3: changed page updated', (read('ueber-uns/index.html') ?? '').includes('Unsere Geschichte seit 1987'));
    check('release 3: unchanged pages still built', (read('index.html') ?? '').includes('jetzt auch sonntags') && read('blog/sonntagsbroetchen/index.html') !== null);
    check('release 3: no file links to the CMS', leaks().length === 0);
} else {
    console.error('Usage: node scripts/cms-build.mjs initial|published|incremental');
    process.exit(2);
}

if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exit(1);
}

console.log(`\nAll ${phase} checks passed.`);
