import { describe, expect, it } from 'vitest';
import { jsonLdScript, openingHoursSpecification, organizationJsonLd, seoTags, type SeoEntryData } from '../src/seo.js';

const home: SeoEntryData = {
    id: 'home',
    type: 'page',
    locale: 'de',
    title: 'Startseite',
    url: '/',
    parent: null,
    system: null,
    updatedAt: new Date('2026-12-02T10:00:00Z'),
    translations: [{ locale: 'en', id: 'home-en', url: '/en' }],
    fallbacks: [],
    content: { seo: { title: null, description: 'Frisches Brot.', noindex: false, canonical: null } },
};

const settings = {
    name: 'Bäckerei Demo',
    organizationType: 'Bakery',
    phone: '+49 1',
    email: null,
    address: { street: 'Marktplatz 1', postalCode: '96317', city: 'Kronach', region: null, country: 'DE' },
    geo: { latitude: 50.24, longitude: 11.33 },
    openingHours: [
        { day: 'Tuesday', opens: '06:00', closes: '18:00' },
        { day: 'Monday', opens: '06:00', closes: '18:00' },
        { day: 'Sunday', opens: '08:00', closes: '11:00' },
        { day: 'Saturday', opens: null, closes: null },
    ],
    socialProfiles: [{ url: 'https://instagram.com/demo' }, { url: '' }],
    priceRange: '€',
};

describe('seoTags', () => {
    it('renders title, description, canonical, hreflang and Open Graph', () => {
        const tags = seoTags({ entry: home, site: 'https://example.com', base: '/', defaultLocale: 'de', siteSettings: settings, image: { src: '/_astro/og.jpg', width: 1200, height: 630, alt: 'Brot' } });

        expect(tags.title).toBe('Bäckerei Demo');
        expect(tags.description).toBe('Frisches Brot.');
        expect(tags.canonical).toBe('https://example.com/');
        expect(tags.robots).toBeNull();
        expect(tags.alternates).toEqual([
            { hreflang: 'de', href: 'https://example.com/' },
            { hreflang: 'en', href: 'https://example.com/en' },
            { hreflang: 'x-default', href: 'https://example.com/' },
        ]);
        expect(tags.openGraph).toContainEqual({ property: 'og:image', content: 'https://example.com/_astro/og.jpg' });
        expect(tags.openGraph).toContainEqual({ property: 'og:locale:alternate', content: 'en' });
        expect(tags.openGraph).toContainEqual({ property: 'og:site_name', content: 'Bäckerei Demo' });
        expect(tags.twitter).toContainEqual({ name: 'twitter:card', content: 'summary_large_image' });
        expect(tags.jsonLd.map((item) => item['@type'])).toEqual(['Bakery', 'WebSite']);
    });

    it('uses the SEO title as is and the template otherwise', () => {
        const about = { ...home, id: 'a', url: '/ueber-uns', title: 'Über uns', translations: [] };

        expect(seoTags({ entry: about, siteSettings: settings }).title).toBe('Über uns · Bäckerei Demo');
        expect(seoTags({ entry: about, titleTemplate: '%s | Demo' }).title).toBe('Über uns | Demo');
        expect(seoTags({ entry: { ...about, content: { seo: { title: 'Wer wir sind' } } }, siteSettings: settings }).title).toBe('Wer wir sind');
    });

    it('marks noindex pages, 404 pages and previews', () => {
        expect(seoTags({ entry: { ...home, content: { seo: { noindex: true } } } }).robots).toBe('noindex');
        expect(seoTags({ entry: { ...home, system: 'notFound' } })).toMatchObject({ robots: 'noindex', alternates: [], jsonLd: [] });
        expect(seoTags({ entry: home, preview: true }).robots).toBe('noindex, nofollow');
    });

    it('points fallback pages and explicit canonicals to the original', () => {
        const contact = { ...home, id: 'c', url: '/kontakt', translations: [], fallbacks: [{ locale: 'en', url: '/en/kontakt' }] };
        const fallback = seoTags({ entry: contact, locale: 'en', fallback: true, site: 'https://example.com' });

        expect(fallback.canonical).toBe('https://example.com/kontakt');
        expect(fallback.openGraph).toContainEqual({ property: 'og:url', content: 'https://example.com/en/kontakt' });
        expect(fallback.alternates).toEqual([]);

        const canonical = seoTags({ entry: { ...contact, content: { seo: { canonical: { href: 'https://other.test/x' } } } }, site: 'https://example.com' });
        expect(canonical.canonical).toBe('https://other.test/x');
    });

    it('adds breadcrumbs, articles and custom JSON-LD', () => {
        const team = { ...home, id: 't', url: '/ueber-uns/team', title: 'Team', translations: [], content: { date: '2026-11-30' } };
        const tags = seoTags({
            entry: team,
            site: 'https://example.com',
            ancestors: [{ title: 'Über uns', url: '/ueber-uns' }],
            structuredData: 'BlogPosting',
            siteSettings: settings,
            jsonLd: [{ '@type': 'JobPosting', title: 'Bäcker' }],
        });

        expect(tags.jsonLd[0]).toEqual({
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Über uns', item: 'https://example.com/ueber-uns' },
                { '@type': 'ListItem', position: 2, name: 'Team', item: 'https://example.com/ueber-uns/team' },
            ],
        });
        expect(tags.jsonLd[1]).toMatchObject({
            '@type': 'BlogPosting',
            headline: 'Team',
            datePublished: '2026-11-30',
            dateModified: '2026-12-02T10:00:00.000Z',
            mainEntityOfPage: 'https://example.com/ueber-uns/team',
            publisher: { '@id': 'https://example.com/#organization' },
        });
        expect(tags.jsonLd[2]).toEqual({ '@type': 'JobPosting', title: 'Bäcker' });
        expect(tags.openGraph[0]).toEqual({ property: 'og:type', content: 'article' });
    });
});

describe('organizationJsonLd', () => {
    it('maps the site settings to LocalBusiness', () => {
        expect(organizationJsonLd(settings, { url: 'https://example.com/', logo: 'https://example.com/_astro/logo.png' })).toEqual({
            '@context': 'https://schema.org',
            '@type': 'Bakery',
            '@id': 'https://example.com/#organization',
            name: 'Bäckerei Demo',
            url: 'https://example.com/',
            logo: 'https://example.com/_astro/logo.png',
            image: 'https://example.com/_astro/logo.png',
            telephone: '+49 1',
            address: { '@type': 'PostalAddress', streetAddress: 'Marktplatz 1', postalCode: '96317', addressLocality: 'Kronach', addressCountry: 'DE' },
            geo: { '@type': 'GeoCoordinates', latitude: 50.24, longitude: 11.33 },
            openingHoursSpecification: [
                { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday'], opens: '06:00', closes: '18:00' },
                { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Sunday'], opens: '08:00', closes: '11:00' },
            ],
            priceRange: '€',
            sameAs: ['https://instagram.com/demo'],
        });
    });

    it('leaves out LocalBusiness-only properties for an Organization', () => {
        const organization = organizationJsonLd({ ...settings, organizationType: 'Organization' });

        expect(organization['@type']).toBe('Organization');
        expect(organization).not.toHaveProperty('geo');
        expect(organization).not.toHaveProperty('openingHoursSpecification');
        expect(organization).toHaveProperty('address');
    });

    it('groups opening hours and ignores incomplete rows', () => {
        expect(openingHoursSpecification([{ day: 'Funday', opens: '1', closes: '2' }, { day: 'Monday', opens: '', closes: '18:00' }])).toEqual([]);
    });
});

describe('jsonLdScript', () => {
    it('cannot close the script tag', () => {
        expect(jsonLdScript({ name: '</script><script>alert(1)</script>' })).toBe('{"name":"\\u003c/script>\\u003cscript>alert(1)\\u003c/script>"}');
    });
});
