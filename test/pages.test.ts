import { describe, expect, it } from 'vitest';
import { absoluteUrl, hreflangLinks, languageLinks, taloredPaths } from '../src/pages.js';

const de = {
    id: 'de1',
    locale: 'de',
    url: '/leistungen',
    translations: [{ locale: 'en', id: 'en1', url: '/en/services' }],
    fallbacks: [] as { locale: string; url: string }[],
};
const en = { id: 'en1', locale: 'en', url: '/en/services', translations: [{ locale: 'de', id: 'de1', url: '/leistungen' }], fallbacks: [] };
const onlyDe = { id: 'de2', locale: 'de', url: '/kontakt', translations: [], fallbacks: [{ locale: 'en', url: '/en/kontakt' }] };

describe('taloredPaths', () => {
    it('makes one page per URL and fallback URL', () => {
        const entries = [{ data: de }, { data: en }, { data: onlyDe }, { data: { ...de, id: 'none', url: null } }];
        const paths = taloredPaths(entries);

        expect(paths.map((path) => [path.params.slug, path.props.locale, path.props.fallback])).toEqual([
            ['leistungen', 'de', false],
            ['en/services', 'en', false],
            ['kontakt', 'de', false],
            ['en/kontakt', 'en', true],
        ]);
        expect(paths[3]!.props.entry.data).toBe(onlyDe);
    });

    it('leaves out /404 when the site renders it itself', () => {
        const pages = [{ data: { id: 'a', locale: 'de', url: '/404' } }, { data: { id: 'b', locale: 'en', url: '/en/404' } }];

        expect(taloredPaths(pages, undefined, { notFoundPage: true }).map((path) => path.params.slug)).toEqual(['en/404']);
        expect(taloredPaths(pages).map((path) => path.params.slug)).toEqual(['404', 'en/404']);
    });

    it('fits URLs to a route and leaves out those that do not fit', () => {
        const posts = [{ data: { id: 'p', locale: 'de', url: '/blog/brot', fallbacks: [{ locale: 'en', url: '/en/blog/brot' }] } }];

        expect(taloredPaths(posts, '/blog/[slug]').map((path) => path.params)).toEqual([{ slug: 'brot' }]);
        expect(taloredPaths(posts, '/[...path]').map((path) => path.params)).toEqual([{ path: 'blog/brot' }, { path: 'en/blog/brot' }]);
    });
});

describe('languageLinks', () => {
    it('lists only the languages the page exists in', () => {
        expect(languageLinks(de, { locales: ['de', 'en', 'fr'] })).toEqual([
            { locale: 'de', href: '/leistungen', current: true, fallback: false },
            { locale: 'en', href: '/en/services', current: false, fallback: false },
        ]);
        expect(languageLinks({ ...onlyDe, fallbacks: [] })).toEqual([{ locale: 'de', href: '/kontakt', current: true, fallback: false }]);
    });

    it('includes fallback pages and marks the current one, with the base', () => {
        expect(languageLinks(onlyDe, { locale: 'en', base: '/_preview' })).toEqual([
            { locale: 'de', href: '/_preview/kontakt', current: false, fallback: false },
            { locale: 'en', href: '/_preview/en/kontakt', current: true, fallback: true },
        ]);
    });
});

describe('hreflangLinks', () => {
    it('lists the translations and x-default, absolute with a site', () => {
        expect(hreflangLinks(en, { defaultLocale: 'de', site: 'https://example.com/' })).toEqual([
            { hreflang: 'de', href: 'https://example.com/leistungen' },
            { hreflang: 'en', href: 'https://example.com/en/services' },
            { hreflang: 'x-default', href: 'https://example.com/leistungen' },
        ]);
    });

    it('is empty for pages in one language and never uses fallback pages', () => {
        expect(hreflangLinks(onlyDe, { defaultLocale: 'de', site: 'https://example.com' })).toEqual([]);
    });
});

describe('absoluteUrl', () => {
    it('adds site and base, keeps absolute URLs', () => {
        expect(absoluteUrl('/a', { site: 'https://x.test', base: '/_preview' })).toBe('https://x.test/_preview/a');
        expect(absoluteUrl('/_preview/a', { site: 'https://x.test', base: '/_preview/' })).toBe('https://x.test/_preview/a');
        expect(absoluteUrl('https://other.test/a', { site: null })).toBe('https://other.test/a');
        expect(absoluteUrl('/a', { site: null })).toBeNull();
        expect(absoluteUrl(null, { site: 'https://x.test' })).toBeNull();
    });
});
