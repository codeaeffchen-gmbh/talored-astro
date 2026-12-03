/**
 * Builds the site twice against the mock API and checks the output:
 * a delivery token build has only published content, a preview token build the drafts.
 *
 *   node scripts/build-with-mock.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { findCmsUrls } from '@talored/astro/integration';
import { startMockApi } from './mock-api.mjs';

const server = await startMockApi();
const apiUrl = `http://127.0.0.1:${server.address().port}`;
const failures = [];

// Async on purpose: the mock server runs in this process and must keep answering.
function build(token, target = 'production') {
    rmSync('dist', { recursive: true, force: true });
    rmSync('.astro/data-store.json', { force: true });

    return new Promise((resolve, reject) => {
        const child = spawn('npx', ['astro', 'build'], {
            stdio: 'inherit',
            env: { ...process.env, TALORED_API_URL: apiUrl, TALORED_TOKEN: token, TALORED_TARGET: target, TALORED_RELEASE: '', TALORED_REVISION: '' },
        });

        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`astro build exited with ${code}`))));
    });
}

/** The live site must never load from the CMS, and signed file URLs must never be public (concept 4). */
const noCmsUrls = () => {
    const leaks = findCmsUrls('dist', apiUrl);
    if (leaks.length > 0) console.error(`  CMS URLs in: ${leaks.join(', ')}`);
    return leaks.length === 0;
};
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

    // M4: languages, menus, SEO, redirects, 404 pages
    check('delivery: English home page', (read('en/index.html') ?? '').includes('Freshly baked'));
    check('delivery: hreflang alternates + x-default', home.includes('hreflang="en" href="https://baeckerei.example/en"') && home.includes('hreflang="x-default" href="https://baeckerei.example/"'));
    check('delivery: language switcher', home.includes('href="/en" hreflang="en"') && home.includes('aria-current="page"'));
    check('delivery: SEO meta (description, canonical, Open Graph)', home.includes('name="description" content="Frisches Brot aus Kronach."') && home.includes('rel="canonical" href="https://baeckerei.example/"') && home.includes('property="og:site_name"'));
    check('delivery: JSON-LD Bakery + WebSite on the home page', home.includes('"@type":"Bakery"') && home.includes('"@type":"WebSite"') && home.includes('"OpeningHoursSpecification"'));
    check('delivery: BlogPosting JSON-LD', (read('blog/neues-brot/index.html') ?? '').includes('"@type":"BlogPosting"'));
    check('delivery: main menu with resolved links', home.includes('<a href="/ueber-uns">Über uns</a>') && home.includes('href="https://instagram.com/baeckerei"'));
    check('delivery: 404 pages per language', (read('404.html') ?? '').includes('Diese Seite gibt es nicht') && (read('en/404.html') ?? '').includes('This page does not exist') && read('404/index.html') === null && read('en/404/index.html') === null);
    const fallback = read('en/ueber-uns/index.html') ?? '';
    check('delivery: fallback page in German with canonical to the original', fallback.includes('Seit 1921') && fallback.includes('rel="canonical" href="https://baeckerei.example/ueber-uns"') && fallback.includes('<html lang="de"'));
    check('delivery: fallback page uses the English menu, globals fall back to German', fallback.includes('>About</a>') && fallback.includes('Bäckerei Demo'));
    check('delivery: no route collision for /404', read('404/index.html') === null);
    check('delivery: 404 pages are noindex', (read('404.html') ?? '').includes('content="noindex"'));
    const htaccess = read('.htaccess') ?? '';
    check('delivery: .htaccess with 404 + redirects', htaccess.includes('ErrorDocument 404 /404.html') && htaccess.includes('RewriteRule ^ "/ueber-uns" [R=301,L,NE]') && (read('en/.htaccess') ?? '').includes('ErrorDocument 404 /en/404.html'));
    check('delivery: redirect page fallback', (read('alte-seite/index.html') ?? '').includes('url=/ueber-uns'));
    const sitemap = read('sitemap.xml') ?? '';
    check('delivery: sitemap with hreflang, without 404 pages', sitemap.includes('<loc>https://baeckerei.example/ueber-uns</loc>') && sitemap.includes('hreflang="en"') && !sitemap.includes('404'));
    check('delivery: no file of the build links to the CMS', noCmsUrls());
    check('delivery: SVG hero image downloaded into the build', /<img src="\/_talored\/brot\.[0-9a-f]{16}\.svg"/.test(home) && existsSync(`dist/${/\/_talored\/brot\.[0-9a-f]{16}\.svg/.exec(home)?.[0]}`));
    check('delivery: JSON-LD logo (SVG) local, image = default image (PNG, optimised)', /"logo":"https:\/\/baeckerei\.example\/_talored\/logo\.[0-9a-f]{16}\.svg"/.test(home) && /"image":"https:\/\/baeckerei\.example\/_astro\/[^"]+\.jpg"/.test(home));
    check('delivery: og:image from the default image, local', /property="og:image" content="https:\/\/baeckerei\.example\/_astro\//.test(home));
    check('delivery: robots.txt with sitemap', (read('robots.txt') ?? '').includes('Sitemap: https://baeckerei.example/sitemap.xml'));

    await build('mock-preview', 'preview');
    check('preview: draft headline', (read('index.html') ?? '').includes('Frisch gebacken (Entwurf)'));
    check('preview: draft-only page exists', (read('neu/index.html') ?? '').includes('Nur im Entwurf'));
    check('preview: no file of the build links to the CMS', noCmsUrls());
    check('preview: downloaded files under the preview base', (read('index.html') ?? '').includes('src="/_preview/_talored/brot.'));
    check('preview: noindex, no sitemap, robots disallow', (read('index.html') ?? '').includes('content="noindex, nofollow"') && read('sitemap.xml') === null && (read('robots.txt') ?? '').includes('Disallow: /'));
} finally {
    server.close();
}

if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed.`);
    process.exit(1);
}

console.log('\nAll mock build checks passed.');
