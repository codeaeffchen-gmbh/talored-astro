import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import talored, { type TaloredIntegrationOptions } from '../src/integration.js';
import { writeManifest, type ManifestEntry } from '../src/loader/manifest.js';
import { writeFormsManifest } from '../src/forms/manifest.js';
import { clearSnapshotCache } from '../src/loader/snapshot.js';
import { mockFetch, space } from './fixtures/api.js';

const logs: string[] = [];
const logger = { info: (message: string) => logs.push(message), warn: (message: string) => logs.push(message) };

type Hook = (options: unknown) => unknown;

async function setup(env: Record<string, string>, options: TaloredIntegrationOptions = {}, site?: string) {
    Object.assign(process.env, env);
    const root = mkdtempSync(join(tmpdir(), 'talored-int-'));
    const cacheDir = pathToFileURL(`${root}/node_modules/.astro/`);
    const updates: Record<string, unknown>[] = [];
    const scripts: { stage: string; content: string }[] = [];
    const integration = talored(options);

    await (integration.hooks['astro:config:setup'] as unknown as Hook)({
        config: { root: pathToFileURL(`${root}/`), base: '/', site, cacheDir, image: { remotePatterns: [{ hostname: 'cdn.example.test' }] } },
        updateConfig: (update: Record<string, unknown>) => updates.push(update),
        injectScript: (stage: string, content: string) => scripts.push({ stage, content }),
        logger,
    });

    const update = updates[0] as {
        image: { remotePatterns: unknown[] };
        base?: string;
        site?: string;
        vite: { define: Record<string, string>; plugins: { resolveId: (id: string) => string | undefined; load: (id: string) => string | undefined }[] };
    };

    (integration.hooks['astro:config:done'] as unknown as Hook)({
        config: { root: pathToFileURL(`${root}/`), base: update.base ?? '/', site: site ?? update.site, cacheDir },
    });

    const dist = join(root, 'dist');
    mkdirSync(dist, { recursive: true });
    const done = () => (integration.hooks['astro:build:done'] as unknown as Hook)({ dir: pathToFileURL(`${dist}/`), logger });

    return { integration, update, scripts, root, dist, cacheDir: join(root, 'node_modules/.astro'), done };
}

const page = (overrides: Partial<ManifestEntry>): ManifestEntry => ({
    id: 'x',
    url: '/',
    locale: 'de',
    translations: [],
    fallbacks: [],
    system: null,
    noindex: false,
    canonical: null,
    updatedAt: '2026-12-02T10:00:00.000Z',
    ...overrides,
});

const write = (file: string, content = '<html></html>') => {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, content);
};

beforeEach(() => {
    clearSnapshotCache();
    logs.length = 0;
});

afterEach(() => {
    for (const key of ['TALORED_API_URL', 'TALORED_TOKEN', 'TALORED_TARGET', 'TALORED_RELEASE', 'TALORED_REVISION', 'TALORED_EDITOR_URL']) delete process.env[key];
});

function cms(overrides: Parameters<typeof space>[0] = {}, redirects: unknown[] = [], redirectStatus = 200) {
    return mockFetch({
        'GET /v1/space': () => ({ body: { data: space({ locales: ['de', 'en'], ...overrides }) } }),
        'GET /v1/redirects': () => ({ status: redirectStatus, body: redirectStatus === 200 ? { data: redirects, meta: { release: 3, revision: null } } : { message: 'Not found' } }),
    });
}

describe('talored() integration', () => {
    it('lets astro:assets optimise images from the CMS host', async () => {
        const { update } = await setup({ TALORED_API_URL: 'https://cms.example.test:8443/v1' });

        expect(update.image.remotePatterns).toEqual([
            { hostname: 'cdn.example.test' },
            { protocol: 'https', hostname: 'cms.example.test', port: '8443' },
        ]);
        expect(update.base).toBeUndefined();
        expect(update.vite.define['import.meta.env.TALORED_PREVIEW']).toBe('false');
    });

    it('builds previews for /_preview/ with noindex headers', async () => {
        const { update, done, dist } = await setup({ TALORED_API_URL: 'https://cms.example.test', TALORED_TARGET: 'preview' });

        expect(update.base).toBe('/_preview');
        expect(update.vite.define['import.meta.env.TALORED_PREVIEW']).toBe('true');

        await done();

        expect(readFileSync(join(dist, '.htaccess'), 'utf8')).toContain('X-Robots-Tag "noindex, nofollow"');
        expect(readFileSync(join(dist, '_headers'), 'utf8')).toContain('X-Robots-Tag: noindex');
        expect(readFileSync(join(dist, 'robots.txt'), 'utf8')).toContain('Disallow: /');
        expect(existsSync(join(dist, 'sitemap.xml'))).toBe(false);
    });

    it('adds the click-to-select bridge to preview builds only, with a hash of the CMS origin', async () => {
        const origin = 'https://cms.example.test';
        const hash = createHash('sha256').update(origin).digest('hex');
        const { scripts } = await setup({ TALORED_API_URL: `${origin}/v1`, TALORED_TARGET: 'preview' });

        expect(scripts).toHaveLength(1);
        expect(scripts[0]!.stage).toBe('page');
        expect(scripts[0]!.content).toContain("from '@talored/astro/preview-bridge'");
        expect(scripts[0]!.content).toContain(`"originHash":"${hash}"`);
        expect(scripts[0]!.content).toContain('"base":"/_preview"');
        expect(scripts[0]!.content).not.toContain('cms.example.test');

        expect((await setup({ TALORED_API_URL: origin, TALORED_TARGET: '' })).scripts).toEqual([]);
        expect((await setup({ TALORED_API_URL: origin, TALORED_TARGET: 'preview' }, { editorOrigin: false })).scripts).toEqual([]);

        const other = await setup({ TALORED_API_URL: origin, TALORED_TARGET: 'preview', TALORED_EDITOR_URL: 'https://app.example.test/dashboard' });
        expect(other.scripts[0]!.content).toContain(createHash('sha256').update('https://app.example.test').digest('hex'));
    });

    it('provides the space as a virtual module and takes the site URL from the CMS', async () => {
        const { fetch } = cms();
        const { update } = await setup({ TALORED_API_URL: 'https://cms.test', TALORED_TOKEN: 't' }, { fetch });
        const plugin = update.vite.plugins[0]!;
        const id = plugin.resolveId('virtual:talored/space')!;

        expect(update.site).toBe('https://bakery.example.test');
        expect(plugin.load(id)).toContain(
            'export default {"name":"Bakery Website","defaultLocale":"de","locales":["de","en"],"siteUrl":"https://bakery.example.test","missingTranslations":"notFound","hosting":"apache","preview":false,"forms":{"delivery":"php","spamProtection":"honeypot","recaptchaSiteKey":null,"endpoint":"https://cms.example.test/v1/forms"}};',
        );
        expect(plugin.load(id)).toContain('export const files = {"dir":null,"base":"/"};');
    });

    it('keeps an explicit `site` and works without the CMS', async () => {
        const { update } = await setup({}, {}, 'https://own.example.test');
        const plugin = update.vite.plugins[0]!;

        expect(update.site).toBeUndefined();
        expect(plugin.load(plugin.resolveId('virtual:talored/space')!)).toContain('"defaultLocale":null');
    });

    it('writes 404 pages, .htaccess rules, redirect pages, sitemap and robots.txt (Apache)', async () => {
        const { fetch } = cms({}, [
            { from: '/alte-seite', to: '/ueber-uns', status: 301 },
            { from: '/en/old', to: 'https://other.example.test/x?a=1&b=2', status: 302 },
            { from: '/ueber-uns', to: '/x', status: 301 },
        ]);
        const { done, dist, cacheDir } = await setup({ TALORED_API_URL: 'https://cms.test', TALORED_TOKEN: 't' }, { fetch });

        writeManifest(cacheDir, 'page', [
            page({ id: 'home', url: '/', translations: [{ locale: 'en', url: '/en' }] }),
            page({ id: 'home-en', url: '/en', locale: 'en', translations: [{ locale: 'de', url: '/' }] }),
            page({ id: 'about', url: '/ueber-uns' }),
            page({ id: 'nf', url: '/404', system: 'notFound' }),
            page({ id: 'nf-en', url: '/en/404', locale: 'en', system: 'notFound' }),
            page({ id: 'hidden', url: '/intern', noindex: true }),
        ]);
        for (const file of ['index.html', 'en/index.html', 'ueber-uns/index.html', '404/index.html', 'en/404/index.html', 'intern/index.html']) write(join(dist, file));

        await done();

        expect(existsSync(join(dist, '404.html'))).toBe(true);
        expect(existsSync(join(dist, '404'))).toBe(false);
        expect(existsSync(join(dist, 'en/404.html'))).toBe(true);
        expect(existsSync(join(dist, 'en/404'))).toBe(false);

        const htaccess = readFileSync(join(dist, '.htaccess'), 'utf8');
        expect(htaccess).toContain('ErrorDocument 404 /404.html');
        expect(htaccess).toContain('RewriteCond %{REQUEST_URI} "^/alte-seite(?:/|/index\\.html)?$"');
        expect(htaccess).not.toContain('^/ueber-uns');
        expect(htaccess).toContain('RewriteRule ^ "/ueber-uns" [R=301,L,NE]');
        expect(htaccess).toContain('RewriteRule ^ "https://other.example.test/x?a=1&b=2" [R=302,L,NE]');
        expect(readFileSync(join(dist, 'en/.htaccess'), 'utf8')).toContain('ErrorDocument 404 /en/404.html');

        expect(readFileSync(join(dist, 'alte-seite/index.html'), 'utf8')).toContain('content="0;url=/ueber-uns"');
        // A redirect source that is a page keeps the page.
        expect(readFileSync(join(dist, 'ueber-uns/index.html'), 'utf8')).toBe('<html></html>');

        const sitemap = readFileSync(join(dist, 'sitemap.xml'), 'utf8');
        expect(sitemap).toContain('<loc>https://bakery.example.test/ueber-uns</loc>');
        expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="en" href="https://bakery.example.test/en"/>');
        expect(sitemap).toContain('hreflang="x-default" href="https://bakery.example.test/"');
        expect(sitemap).not.toContain('/404');
        expect(sitemap).not.toContain('/intern');
        expect(readFileSync(join(dist, 'robots.txt'), 'utf8')).toContain('Sitemap: https://bakery.example.test/sitemap.xml');
    });

    it('writes _redirects for Netlify and keeps the site\'s own robots.txt and .htaccess lines', async () => {
        const { fetch } = cms({ hosting: 'netlify' }, [{ from: '/alt', to: '/neu', status: 301 }]);
        const { done, dist, cacheDir } = await setup({ TALORED_API_URL: 'https://cms.test', TALORED_TOKEN: 't' }, { fetch });

        writeManifest(cacheDir, 'page', [page({ id: 'nf-en', url: '/en/404', locale: 'en', system: 'notFound' })]);
        write(join(dist, 'en/404/index.html'));
        write(join(dist, 'robots.txt'), 'User-agent: *\nDisallow: /intern\n');
        write(join(dist, '_redirects'), '/shop https://shop.example.test 301\n');

        await done();

        const redirects = readFileSync(join(dist, '_redirects'), 'utf8');
        expect(redirects).toContain('/alt /neu 301\n/en/* /en/404.html 404');
        expect(redirects).toContain('/shop https://shop.example.test 301');
        expect(readFileSync(join(dist, 'robots.txt'), 'utf8')).toBe('User-agent: *\nDisallow: /intern\n');
        expect(existsSync(join(dist, '.htaccess'))).toBe(false);

        // A second build replaces our block instead of adding another one.
        await done();
        expect(readFileSync(join(dist, '_redirects'), 'utf8').match(/BEGIN Talored/g)).toHaveLength(1);
    });

    describe('forms', () => {
        const form = {
            id: '01JDFORM',
            title: 'Kontakt',
            locale: 'de',
            content: { fields: [{ type: 'text', label: 'Name', key: 'name', required: true }], privacy: { label: 'OK' }, recipients: [{ email: 'info@example.com' }], successMessage: 'Danke' },
        };

        it('writes the PHP handler with the forms of the build', async () => {
            const { fetch } = cms({ forms: { delivery: 'php', spamProtection: 'altcha', recaptchaSiteKey: null, endpoint: 'https://cms.test/v1/forms' } });
            const { done, dist, cacheDir } = await setup({ TALORED_API_URL: 'https://cms.test', TALORED_TOKEN: 't' }, { fetch, forms: { configPath: '/home/site/talored-forms.php' } });

            writeFormsManifest(cacheDir, 'form', [form]);
            await done();

            const forms = readFileSync(join(dist, '_forms/forms.php'), 'utf8');
            expect(forms).toContain("'spamProtection' => 'altcha'");
            expect(forms).toContain("'configPath' => '/home/site/talored-forms.php'");
            expect(forms).toContain("'info@example.com'");
            expect(existsSync(join(dist, '_forms/submit.php'))).toBe(true);
            expect(existsSync(join(dist, '_forms/challenge.php'))).toBe(true);
            expect(readFileSync(join(dist, '_forms/.htaccess'), 'utf8')).toContain('Require all denied');
        });

        it('writes nothing with the CMS endpoint and allows its URL in the pages', async () => {
            const { fetch } = cms({ forms: { delivery: 'cms', spamProtection: 'honeypot', recaptchaSiteKey: null, endpoint: 'https://cms.test/v1/forms' } });
            const { done, dist, cacheDir } = await setup({ TALORED_API_URL: 'https://cms.test', TALORED_TOKEN: 't' }, { fetch });

            writeFormsManifest(cacheDir, 'form', [form]);
            write(join(dist, 'kontakt/index.html'), '<form action="https://cms.test/v1/forms/01JDFORM/submit"></form>');
            await done();

            expect(existsSync(join(dist, '_forms'))).toBe(false);
            expect(logs.some((line) => line.includes('link to the CMS'))).toBe(false);
        });

        it('can be turned off', async () => {
            const { fetch } = cms();
            const { done, dist, cacheDir } = await setup({ TALORED_API_URL: 'https://cms.test', TALORED_TOKEN: 't' }, { fetch, forms: false });

            writeFormsManifest(cacheDir, 'form', [form]);
            await done();

            expect(existsSync(join(dist, '_forms'))).toBe(false);
        });
    });

    it('skips redirects when the CMS has no redirects endpoint yet', async () => {
        const { fetch } = cms({}, [], 404);
        const { done, dist } = await setup({ TALORED_API_URL: 'https://cms.test', TALORED_TOKEN: 't' }, { fetch });

        await done();

        expect(logs.join('\n')).toContain('no redirects endpoint');
        expect(readFileSync(join(dist, '.htaccess'), 'utf8')).not.toContain('RewriteRule');
    });
});

describe('talored() integration: files from the CMS', () => {
    it('ships downloaded files with the site and warns about links to the CMS', async () => {
        Object.assign(process.env, { TALORED_API_URL: 'https://cms.test', TALORED_TOKEN: 't' });
        const root = mkdtempSync(join(tmpdir(), 'talored-int-'));
        const cacheDir = pathToFileURL(`${root}/cache/`);
        const updates: { vite: { plugins: { load: (id: string) => string | undefined }[] } }[] = [];
        const integration = talored({ fetch: cms().fetch });

        await (integration.hooks['astro:config:setup'] as unknown as Hook)({
            config: { root: pathToFileURL(`${root}/`), base: '/', cacheDir, image: { remotePatterns: [] } },
            updateConfig: (update: never) => updates.push(update),
            logger,
            command: 'build',
        });
        (integration.hooks['astro:config:done'] as unknown as Hook)({ config: { root: pathToFileURL(`${root}/`), base: '/', cacheDir } });

        const files = JSON.parse(/export const files = (.*);/.exec(updates[0]!.vite.plugins[0]!.load('\0virtual:talored/space')!)![1]!) as { dir: string; base: string };
        expect(files).toEqual({ dir: join(root, 'cache/talored/files'), base: '/' });

        // What localAsset() writes while pages render:
        write(join(files.dir, 'logo.0123456789abcdef.svg'), '<svg/>');
        const dist = join(root, 'dist');
        write(join(dist, 'index.html'), '<img src="https://cms.test/files/x/logo.svg?signature=s">');

        await (integration.hooks['astro:build:done'] as unknown as Hook)({ dir: pathToFileURL(`${dist}/`), logger });

        expect(readFileSync(join(dist, '_talored/logo.0123456789abcdef.svg'), 'utf8')).toBe('<svg/>');
        expect(logs.join('\n')).toContain('These files link to the CMS (index.html)');
    });
});
