import { describe, expect, it } from 'vitest';
import type { ManifestEntry } from '../src/loader/manifest.js';
import {
    MARKER,
    htaccessBlock,
    htaccessRedirects,
    mergeBlock,
    netlifyRedirects,
    notFoundFolders,
    pageRedirects,
    redirectPage,
    robotsTxt,
    sitemapXml,
} from '../src/output.js';

const page = (overrides: Partial<ManifestEntry>): ManifestEntry => ({
    id: 'x',
    url: '/',
    locale: 'de',
    translations: [],
    fallbacks: [],
    system: null,
    noindex: false,
    canonical: null,
    updatedAt: null,
    ...overrides,
});

describe('sitemapXml', () => {
    it('lists indexable pages with hreflang alternates, escaped', () => {
        const xml = sitemapXml(
            [
                page({ id: 'a', url: '/über-uns', updatedAt: '2026-12-02T10:00:00.000Z', translations: [{ locale: 'en', url: '/en/about' }, { locale: 'fr', url: '/fr/a-propos' }] }),
                page({ id: 'b', url: '/en/about', locale: 'en', translations: [{ locale: 'de', url: '/über-uns' }] }),
                page({ id: 'c', url: '/fr/a-propos', locale: 'fr', noindex: true }),
                page({ id: 'd', url: '/404', system: 'notFound' }),
                page({ id: 'e', url: '/kopie', canonical: 'https://example.com/original' }),
                page({ id: 'f', url: '/self', canonical: '/self' }),
                page({ id: 'g', url: '/a&b' }),
            ],
            { site: 'https://example.com', defaultLocale: 'de' },
        );

        expect(xml).toContain(MARKER);
        expect(xml).toContain('<loc>https://example.com/%C3%BCber-uns</loc>\n    <lastmod>2026-12-02T10:00:00.000Z</lastmod>');
        expect(xml).toContain('<xhtml:link rel="alternate" hreflang="en" href="https://example.com/en/about"/>');
        expect(xml).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://example.com/%C3%BCber-uns"/>');
        expect(xml).not.toContain('hreflang="fr"');
        expect(xml).not.toContain('/404');
        expect(xml).not.toContain('/kopie');
        expect(xml).toContain('<loc>https://example.com/self</loc>');
        expect(xml).toContain('<loc>https://example.com/a&amp;b</loc>');
    });
});

describe('robotsTxt', () => {
    it('allows production with the sitemap and blocks previews', () => {
        expect(robotsTxt({ sitemapUrl: 'https://example.com/sitemap.xml' })).toContain('Allow: /\n\nSitemap: https://example.com/sitemap.xml');
        expect(robotsTxt({ preview: true })).toContain('Disallow: /');
    });
});

describe('notFoundFolders', () => {
    it('finds the folder of every 404 page, deepest first', () => {
        expect(notFoundFolders([page({ url: '/404', system: 'notFound' }), page({ url: '/en/404', system: 'notFound' }), page({ url: '/x' })])).toEqual([
            { folder: '/en', url: '/en/404' },
            { folder: '', url: '/404' },
        ]);
    });
});

describe('htaccessRedirects', () => {
    it('escapes paths and targets for mod_rewrite', () => {
        const lines = htaccessRedirects([
            { from: '/alt.html', to: '/neu', status: 301 },
            { from: '/mit leerzeichen/(x)', to: '/ziel$1 100%', status: 302 },
            { from: '/%C3%BCber', to: '/über#team', status: 301 },
            { from: '/?p=123', to: '/blog/post', status: 301 },
            { from: '/zitat"', to: 'https://example.com/a?b=1&c=2', status: 301 },
        ]);

        expect(lines[0]).toBe('<IfModule mod_rewrite.c>');
        expect(lines).toContain('RewriteCond %{REQUEST_URI} "^/alt\\.html(?:/|/index\\.html)?$"');
        expect(lines).toContain('RewriteCond %{REQUEST_URI} "^/mit leerzeichen/\\(x\\)(?:/|/index\\.html)?$"');
        expect(lines).toContain('RewriteRule ^ "/ziel\\$1\\%20100\\%25" [R=302,L,NE]');
        // REQUEST_URI is decoded; the target is encoded, the anchor kept (NE).
        expect(lines).toContain('RewriteCond %{REQUEST_URI} "^/über(?:/|/index\\.html)?$"');
        expect(lines).toContain('RewriteRule ^ "/\\%C3\\%BCber#team" [R=301,L,NE]');
        expect(lines).toContain('RewriteCond %{REQUEST_URI} "^/(?:index\\.html)?$"');
        expect(lines).toContain('RewriteCond %{QUERY_STRING} "^p=123$"');
        expect(lines).toContain('RewriteRule ^ "/blog/post" [R=301,L,NE,QSD]');
        expect(lines).toContain('RewriteCond %{REQUEST_URI} "^/zitat\\"(?:/|/index\\.html)?$"');
        expect(lines).toContain('RewriteRule ^ "https://example.com/a?b=1&c=2" [R=301,L,NE]');
        expect(lines.at(-1)).toBe('</IfModule>');
    });

    it('writes wildcards after exact sources, longest prefix first, without touching files and folders', () => {
        expect(
            htaccessRedirects([
                { from: '/kategorie/*', to: '/blog', status: 301 },
                { from: '/kategorie/rezepte/*', to: '/blog/rezepte', status: 302 },
                { from: '/alt', to: '/neu', status: 301 },
            ]),
        ).toEqual([
            '<IfModule mod_rewrite.c>',
            'RewriteEngine On',
            'RewriteCond %{REQUEST_URI} "^/alt(?:/|/index\\.html)?$"',
            'RewriteRule ^ "/neu" [R=301,L,NE]',
            'RewriteCond %{REQUEST_URI} "^/kategorie/rezepte/"',
            'RewriteCond %{REQUEST_FILENAME} !-f',
            'RewriteCond %{REQUEST_FILENAME} !-d',
            'RewriteRule ^ "/blog/rezepte" [R=302,L,NE]',
            'RewriteCond %{REQUEST_URI} "^/kategorie/"',
            'RewriteCond %{REQUEST_FILENAME} !-f',
            'RewriteCond %{REQUEST_FILENAME} !-d',
            'RewriteRule ^ "/blog" [R=301,L,NE]',
            '</IfModule>',
        ]);
        expect(htaccessRedirects([{ from: '/über/*', to: '/neu', status: 301 }], { base: '/_preview' })).toContain('RewriteCond %{REQUEST_URI} "^/_preview/über/"');
    });

    it('adds the base for preview builds', () => {
        expect(htaccessRedirects([{ from: '/alt', to: '/neu', status: 301 }], { base: '/_preview' })).toEqual([
            '<IfModule mod_rewrite.c>',
            'RewriteEngine On',
            'RewriteCond %{REQUEST_URI} "^/_preview/alt(?:/|/index\\.html)?$"',
            'RewriteRule ^ "/_preview/neu" [R=301,L,NE]',
            '</IfModule>',
        ]);
        expect(htaccessRedirects([])).toEqual([]);
    });
});

describe('htaccessBlock and mergeBlock', () => {
    const block = htaccessBlock({ errorDocument: '/404.html', redirects: ['RewriteEngine On'], noindex: true });

    it('writes one marked block', () => {
        expect(block).toMatch(/^# BEGIN Talored[^\n]*\n<IfModule mod_headers.c>\n {4}Header set X-Robots-Tag "noindex, nofollow"\n<\/IfModule>\nErrorDocument 404 \/404.html\nRewriteEngine On\n# END Talored\n$/);
    });

    it('goes before the site\'s own lines and replaces itself later', () => {
        const merged = mergeBlock('Options -Indexes\n', block);

        expect(merged).toBe(`${block}\nOptions -Indexes\n`);
        expect(mergeBlock(merged, htaccessBlock({ errorDocument: '/x.html' }))).toBe(`${htaccessBlock({ errorDocument: '/x.html' }).trimEnd()}\n\nOptions -Indexes\n`);
        expect(mergeBlock(null, block)).toBe(block);
    });
});

describe('netlifyRedirects', () => {
    it('writes redirects and 404 rules per locale folder', () => {
        const file = netlifyRedirects(
            [
                { from: '/alt seite', to: '/neu', status: 301 },
                { from: '/?p=1&x=2', to: 'https://example.com', status: 302 },
            ],
            [{ folder: '/en', url: '/en/404' }, { folder: '', url: '/404' }],
        );

        expect(file).toContain('/alt%20seite /neu 301\n/ p=1 x=2 https://example.com 302\n/en/* /en/404.html 404\n# END Talored');
    });

    it('writes wildcards as splats after exact sources', () => {
        const file = netlifyRedirects(
            [
                { from: '/kategorie/*', to: '/blog', status: 301 },
                { from: '/alt', to: '/neu', status: 301 },
            ],
            [],
            { base: '/_preview' },
        );

        expect(file).toContain('/_preview/alt /_preview/neu 301\n/_preview/kategorie/* /_preview/blog 301\n# END Talored');
    });
});

describe('redirect pages', () => {
    it('only for path sources', () => {
        expect(pageRedirects([{ from: '/a/', to: '/b', status: 301 }, { from: '/?p=1', to: '/c', status: 301 }, { from: '/', to: '/d', status: 302 }, { from: '/x/*', to: '/e', status: 301 }])).toEqual([
            { from: '/a/', to: '/b', status: 301, path: '/a' },
        ]);
    });

    it('escapes the target and adds the base', () => {
        const html = redirectPage('/neu"><script>', { base: '/_preview', site: 'https://example.com' });

        expect(html).toContain('content="0;url=/_preview/neu%22%3E%3Cscript%3E"');
        expect(html).toContain('<link rel="canonical" href="https://example.com/_preview/neu%22%3E%3Cscript%3E">');
        expect(html).not.toContain('<script>');
    });
});
