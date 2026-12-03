import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearLocalFiles, downloadFile, isRemote } from '../src/files.js';
import { findCmsUrls } from '../src/leaks.js';
import { organizationJsonLd } from '../src/seo.js';

const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const signed = 'https://cms.example.test/files/01jlogo/Logo%20Bäckerei.SVG?signature=secret';

function fetchStub(status = 200) {
    const calls: string[] = [];
    const impl = (async (input: string | URL | Request) => {
        calls.push(String(input));
        return new Response(status === 200 ? svg : 'nope', { status });
    }) as typeof fetch;

    return { fetch: impl, calls };
}

beforeEach(() => clearLocalFiles());

describe('downloadFile', () => {
    it('stores CMS files under a content-hash name and returns a site URL', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'talored-files-'));
        const { fetch, calls } = fetchStub();
        const options = { dir, base: '/', fetch };

        const url = await downloadFile({ url: signed, filename: 'Logo Bäckerei.SVG', mimeType: 'image/svg+xml' }, options);

        expect(url).toMatch(/^\/_talored\/logo-backerei\.[0-9a-f]{16}\.svg$/);
        expect(readFileSync(join(dir, url.replace('/_talored/', '')), 'utf8')).toBe(svg);
        expect(url).not.toContain('signature');

        // Once per build, also when many pages use the file.
        expect(await downloadFile({ url: signed }, options)).toBe(url);
        expect(calls).toHaveLength(1);
    });

    it('adds the base and derives the name from the URL when there is no filename', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'talored-files-'));

        expect(await downloadFile({ url: 'https://cms.test/files/x/plan.pdf?signature=s' }, { dir, base: '/_preview/', fetch: fetchStub().fetch })).toMatch(
            /^\/_preview\/_talored\/plan\.[0-9a-f]{16}\.pdf$/,
        );
    });

    it('fails the build without revealing the signed URL', async () => {
        const error = await downloadFile({ url: signed, filename: 'logo.svg' }, { dir: mkdtempSync(join(tmpdir(), 'f-')), base: '/', fetch: fetchStub(403).fetch }).catch((e: Error) => e);

        expect((error as Error).message).toBe('Could not download "logo.svg" from the CMS (HTTP 403).');
    });

    it('tells remote from site URLs', () => {
        expect(isRemote('https://cms.test/a.svg')).toBe(true);
        expect(isRemote('//cms.test/a.svg')).toBe(true);
        expect(isRemote('/_astro/a.webp')).toBe(false);
    });
});

describe('findCmsUrls', () => {
    it('finds every text file of a build that mentions the CMS host', () => {
        const dir = mkdtempSync(join(tmpdir(), 'talored-leaks-'));
        const files: Record<string, string> = {
            'index.html': '<img src="/_talored/a.svg">',
            'about/index.html': '<script type="application/ld+json">{"logo":"https://CMS.example.test:8443/files/x.svg?signature=s"}</script>',
            'sitemap.xml': '<loc>https://site.test/</loc>',
            '.htaccess': 'RewriteRule ^ "https://cms.example.test:8443/x"',
            '_astro/photo.webp': 'https://cms.example.test:8443/binary-is-ignored',
            'text.txt': 'cms.example.test:8443 without slashes is a name, not a link',
        };

        for (const [file, content] of Object.entries(files)) {
            mkdirSync(join(dir, file, '..'), { recursive: true });
            writeFileSync(join(dir, file), content);
        }

        expect(findCmsUrls(dir, 'https://cms.example.test:8443/v1')).toEqual(['.htaccess', 'about/index.html']);
        expect(findCmsUrls(dir, 'https://other.test')).toEqual([]);
        expect(existsSync(dir)).toBe(true);
    });
});

describe('organization image', () => {
    it('prefers the default image over the logo', () => {
        const settings = { name: 'Demo', organizationType: 'Bakery' };

        expect(organizationJsonLd(settings, { logo: 'https://s.test/logo.svg', image: 'https://s.test/brot.jpg' })).toMatchObject({ logo: 'https://s.test/logo.svg', image: 'https://s.test/brot.jpg' });
        expect(organizationJsonLd(settings, { logo: 'https://s.test/logo.svg' }).image).toBe('https://s.test/logo.svg');
        expect(organizationJsonLd({ ...settings, organizationType: 'Organization' }, { logo: 'https://s.test/logo.svg', image: 'https://s.test/brot.jpg' }).image).toBe('https://s.test/brot.jpg');
    });
});
