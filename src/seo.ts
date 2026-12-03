import { absoluteUrl, hreflangLinks, type AlternateLink, type PageEntryData } from './pages.js';
import type { JsonLdObject, StructuredDataType } from './schema/types.js';

/*
 * What `<Seo>` renders, as pure functions (concept 5.5, "SEO" and "Structured
 * data"). The component only collects the data (site settings, parent pages,
 * optimised images) and prints the result.
 */

/** The part of `entry.data` `<Seo>` reads. */
export interface SeoEntryData extends PageEntryData {
    type: string;
    title: string;
    parent?: string | null;
    system?: 'notFound' | null;
    updatedAt?: Date | string | null;
    content: Record<string, unknown> & {
        seo?: {
            title?: string | null;
            description?: string | null;
            noindex?: boolean;
            canonical?: { href?: string | null } | null;
        };
    };
}

/** An image ready for meta tags: `src` site-relative (optimised by astro:assets) or absolute. */
export interface SeoImage {
    src: string;
    width?: number | null;
    height?: number | null;
    alt?: string | null;
}

/** The site settings global's content (`defineSiteSettings()`); every field optional. */
export interface SiteSettingsData {
    name?: string | null;
    organizationType?: string | null;
    description?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: { street?: string | null; postalCode?: string | null; city?: string | null; region?: string | null; country?: string | null } | null;
    geo?: { latitude?: number | null; longitude?: number | null } | null;
    openingHours?: readonly { day?: string | null; opens?: string | null; closes?: string | null }[] | null;
    socialProfiles?: readonly { url?: string | null }[] | null;
    priceRange?: string | null;
}

export interface SeoInput {
    entry: SeoEntryData;
    /** Locale of the page; differs from the entry's on fallback pages. */
    locale?: string;
    /** The page shows the entry in place of a missing translation. */
    fallback?: boolean;
    /** Public site URL without trailing slash (space site URL or Astro's `site`). */
    site?: string | null;
    base?: string;
    defaultLocale?: string | null;
    /** Preview builds are never indexed. */
    preview?: boolean;
    /** Overrides of the entry's values. */
    title?: string | null;
    description?: string | null;
    /** `%s · Bakery`. Default: `%s · <site name>` when the site settings have a name. Not applied to an SEO title set in the CMS. */
    titleTemplate?: string | null;
    image?: SeoImage | null;
    siteSettings?: SiteSettingsData | null;
    logo?: SeoImage | null;
    /** The site settings' default image (preferred over the logo for the organisation's `image`). */
    defaultImage?: SeoImage | null;
    /** Parent pages, top first (page trees), for `BreadcrumbList`. */
    ancestors?: readonly { title: string; url: string | null }[];
    structuredData?: StructuredDataType | null;
    /** Your own JSON-LD objects, output as they are. */
    jsonLd?: readonly JsonLdObject[];
}

export interface SeoTags {
    title: string;
    description: string | null;
    canonical: string | null;
    robots: string | null;
    alternates: AlternateLink[];
    /** `<meta property=… content=…>` */
    openGraph: { property: string; content: string }[];
    /** `<meta name=… content=…>` */
    twitter: { name: string; content: string }[];
    jsonLd: JsonLdObject[];
}

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

export function seoTags(input: SeoInput): SeoTags {
    const { entry } = input;
    const seo = entry.content.seo ?? {};
    const locale = input.locale ?? entry.locale;
    const site = input.site ? input.site.replace(/\/+$/, '') : null;
    const abs = (path: string | null | undefined) => absoluteUrl(path, { site, base: input.base });
    const siteName = nonEmpty(input.siteSettings?.name) ? input.siteSettings.name : null;

    const ownTitle = nonEmpty(input.title) ? input.title : nonEmpty(seo.title) ? seo.title : null;
    const template = input.titleTemplate ?? (siteName ? `%s · ${siteName}` : '%s');
    const title = ownTitle ?? (entry.url === '/' && siteName && !input.titleTemplate ? siteName : template.replace('%s', entry.title));

    const description = nonEmpty(input.description) ? input.description : nonEmpty(seo.description) ? seo.description : null;

    // An explicit canonical wins; fallback pages point to the original (entry.url).
    const canonical = abs(nonEmpty(seo.canonical?.href) ? seo.canonical.href : entry.url);

    const noindex = input.preview || seo.noindex === true || entry.system === 'notFound';
    const robots = input.preview ? 'noindex, nofollow' : noindex ? 'noindex' : null;

    const alternates = noindex || input.fallback ? [] : hreflangLinks(entry, { defaultLocale: input.defaultLocale, site, base: input.base });

    const image = input.image ? { ...input.image, src: abs(input.image.src) ?? input.image.src } : null;
    const ogUrl = input.fallback ? abs(currentFallbackUrl(entry, locale)) : canonical;
    const openGraph: { property: string; content: string }[] = [
        { property: 'og:type', content: input.structuredData ? 'article' : 'website' },
        { property: 'og:title', content: ownTitle ?? entry.title },
        ...(description ? [{ property: 'og:description', content: description }] : []),
        ...(ogUrl ? [{ property: 'og:url', content: ogUrl }] : []),
        ...(siteName ? [{ property: 'og:site_name', content: siteName }] : []),
        { property: 'og:locale', content: ogLocale(entry.locale) },
        ...alternates
            .filter((link) => link.hreflang !== 'x-default' && link.hreflang !== entry.locale)
            .map((link) => ({ property: 'og:locale:alternate', content: ogLocale(link.hreflang) })),
        ...(image ? imageTags(image) : []),
    ];
    const twitter = [
        { name: 'twitter:card', content: image ? 'summary_large_image' : 'summary' },
        ...(image ? [{ name: 'twitter:image', content: image.src }] : []),
    ];

    const jsonLd = noindex
        ? []
        : buildJsonLd({ ...input, site, locale, title: ownTitle ?? entry.title, description, canonical, image, siteName });

    return { title, description, canonical, robots, alternates, openGraph, twitter, jsonLd };
}

function currentFallbackUrl(entry: SeoEntryData, locale: string): string | null {
    return entry.fallbacks?.find((fallback) => fallback.locale === locale)?.url ?? entry.url;
}

function imageTags(image: SeoImage): { property: string; content: string }[] {
    return [
        { property: 'og:image', content: image.src },
        ...(image.width ? [{ property: 'og:image:width', content: String(image.width) }] : []),
        ...(image.height ? [{ property: 'og:image:height', content: String(image.height) }] : []),
        ...(nonEmpty(image.alt) ? [{ property: 'og:image:alt', content: image.alt }] : []),
    ];
}

/** `de` → `de`, `de-AT` → `de_AT` (Open Graph uses an underscore). */
export function ogLocale(locale: string): string {
    return locale.replace('-', '_');
}

interface JsonLdInput extends SeoInput {
    site: string | null;
    locale: string;
    title: string;
    description: string | null;
    canonical: string | null;
    image: SeoImage | null;
    siteName: string | null;
}

function buildJsonLd(input: JsonLdInput): JsonLdObject[] {
    const result: JsonLdObject[] = [];
    const home = input.entry.url === '/' || (input.entry.url !== null && input.entry.url === `/${input.entry.locale}`);
    const root = input.site ? absoluteUrl('/', { site: input.site, base: input.base }) : null;
    const abs = (image: SeoImage | null | undefined) => (image ? (absoluteUrl(image.src, { site: input.site, base: input.base }) ?? null) : null);
    const organization =
        input.siteSettings && input.siteName
            ? organizationJsonLd(input.siteSettings, { url: root, logo: abs(input.logo), image: abs(input.defaultImage) })
            : null;
    const organizationId = organization?.['@id'] as string | undefined;

    if (home && organization) result.push(organization);

    if (home && input.siteName) {
        result.push(clean({
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            '@id': root ? `${root}#website` : undefined,
            url: input.canonical ?? root,
            name: input.siteName,
            inLanguage: input.entry.locale,
            publisher: organizationId ? { '@id': organizationId } : undefined,
        }));
    }

    if (input.ancestors && input.ancestors.length > 0 && !input.fallback) {
        const items = [...input.ancestors, { title: input.entry.title, url: input.entry.url }];

        result.push({
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: items.map((item, index) => clean({
                '@type': 'ListItem',
                position: index + 1,
                name: item.title,
                item: absoluteUrl(item.url, { site: input.site, base: input.base }) ?? undefined,
            })),
        });
    }

    if (input.structuredData) {
        const content = input.entry.content;
        const published = typeof content.date === 'string' ? content.date : typeof content.publishedAt === 'string' ? content.publishedAt : undefined;
        const modified = input.entry.updatedAt instanceof Date ? input.entry.updatedAt.toISOString() : (input.entry.updatedAt ?? undefined);

        result.push(clean({
            '@context': 'https://schema.org',
            '@type': input.structuredData,
            headline: input.title.slice(0, 110),
            description: input.description ?? undefined,
            image: input.image ? [input.image.src] : undefined,
            datePublished: published ?? modified,
            dateModified: modified,
            inLanguage: input.entry.locale,
            mainEntityOfPage: input.canonical ?? undefined,
            url: input.canonical ?? undefined,
            publisher: organizationId ? { '@id': organizationId } : input.siteName ? { '@type': 'Organization', name: input.siteName } : undefined,
        }));
    }

    result.push(...(input.jsonLd ?? []));

    return result;
}

/**
 * `Organization` / `LocalBusiness` (or a subtype) from the site settings.
 * Address, geo, opening hours and price range only exist on `LocalBusiness`.
 */
export function organizationJsonLd(
    settings: SiteSettingsData,
    options: { url?: string | null; logo?: string | null; image?: string | null } = {},
): JsonLdObject {
    const type = nonEmpty(settings.organizationType) ? settings.organizationType : 'Organization';
    const local = type !== 'Organization';
    const address = settings.address;
    const hasAddress = address && [address.street, address.postalCode, address.city, address.region, address.country].some(nonEmpty);
    const geo = settings.geo;
    const sameAs = (settings.socialProfiles ?? []).map((profile) => profile.url).filter(nonEmpty);
    const hours = openingHoursSpecification(settings.openingHours ?? []);

    return clean({
        '@context': 'https://schema.org',
        '@type': type,
        '@id': options.url ? `${options.url}#organization` : undefined,
        name: settings.name ?? undefined,
        description: settings.description ?? undefined,
        url: options.url ?? undefined,
        logo: options.logo ?? undefined,
        // The default image shows the business; the logo only stands in for it on a LocalBusiness.
        image: options.image ?? (local ? options.logo : undefined) ?? undefined,
        telephone: settings.phone ?? undefined,
        email: settings.email ?? undefined,
        address: hasAddress
            ? clean({
                  '@type': 'PostalAddress',
                  streetAddress: address.street ?? undefined,
                  postalCode: address.postalCode ?? undefined,
                  addressLocality: address.city ?? undefined,
                  addressRegion: address.region ?? undefined,
                  addressCountry: address.country ?? undefined,
              })
            : undefined,
        geo: local && typeof geo?.latitude === 'number' && typeof geo.longitude === 'number'
            ? { '@type': 'GeoCoordinates', latitude: geo.latitude, longitude: geo.longitude }
            : undefined,
        openingHoursSpecification: local && hours.length > 0 ? hours : undefined,
        priceRange: local ? (settings.priceRange ?? undefined) : undefined,
        sameAs: sameAs.length > 0 ? sameAs : undefined,
    });
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Rows with the same times become one `OpeningHoursSpecification` with several days. */
export function openingHoursSpecification(rows: readonly { day?: string | null; opens?: string | null; closes?: string | null }[]): JsonLdObject[] {
    const groups = new Map<string, { days: string[]; opens: string; closes: string }>();

    for (const row of rows) {
        if (!nonEmpty(row.day) || !nonEmpty(row.opens) || !nonEmpty(row.closes) || !DAYS.includes(row.day)) continue;

        const key = `${row.opens}-${row.closes}`;
        const group = groups.get(key) ?? { days: [], opens: row.opens, closes: row.closes };

        if (!group.days.includes(row.day)) group.days.push(row.day);
        groups.set(key, group);
    }

    return [...groups.values()].map((group) => ({
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: group.days.sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b)),
        opens: group.opens,
        closes: group.closes,
    }));
}

/** JSON for a `<script type="application/ld+json">`: `<` escaped so content can't close the script. */
export function jsonLdScript(data: JsonLdObject | readonly JsonLdObject[]): string {
    return JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function clean(object: Record<string, unknown>): JsonLdObject {
    return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ''));
}
