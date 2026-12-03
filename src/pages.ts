import { withBase } from './loader/resolve.js';
import { routeParams, urlToParams } from './routes.js';

/*
 * Pages per language (concept 5.3). URLs come from the CMS only: the default
 * locale without a prefix, other locales with one (`prefixDefaultLocale: false`
 * semantics). Nothing here computes a path.
 */

/** The part of `entry.data` these helpers need. */
export interface PageEntryData {
    id: string;
    locale: string;
    url: string | null;
    translations?: readonly { locale: string; id: string; url: string | null }[];
    fallbacks?: readonly { locale: string; url: string }[];
}

/** Props of a page from `taloredPaths()`. */
export interface TaloredPageProps<E> {
    entry: E;
    /** Locale of the page (URL). Differs from `entry.data.locale` on fallback pages. */
    locale: string;
    /** The entry is shown in place of a missing translation (`entry.data.fallbacks`). */
    fallback: boolean;
}

export interface PathOptions {
    /**
     * The site renders `/404` itself (`src/pages/404.astro`, scaffolded by `talored
     * init`): leave the default locale's 404 page out here, so the routes don't collide.
     */
    notFoundPage?: boolean;
}

/**
 * `getStaticPaths()` for Talored entries: one page per entry URL, plus one per
 * fallback URL (space setting "fall back to the default language"). Without
 * `route` the params fit a catch-all route (`src/pages/[...slug].astro`); with
 * `route` (e.g. `/blog/[slug]`) URLs that don't fit it are left out.
 *
 * ```ts
 * export async function getStaticPaths() {
 *     return taloredPaths(await getCollection('page'), undefined, { notFoundPage: true });
 * }
 * const { entry, locale, fallback } = Astro.props;
 * ```
 */
export function taloredPaths<E extends { data: PageEntryData }>(
    entries: readonly E[],
    route?: string,
    options: PathOptions = {},
): { params: Record<string, string | undefined>; props: TaloredPageProps<E> }[] {
    const paths: { params: Record<string, string | undefined>; props: TaloredPageProps<E> }[] = [];
    const add = (url: string, entry: E, locale: string, fallback: boolean) => {
        if (options.notFoundPage && url.replace(/\/+$/, '') === '/404') return;

        const params = route ? routeParams(url, route) : urlToParams(url);

        if (params) paths.push({ params, props: { entry, locale, fallback } });
    };

    for (const entry of entries) {
        if (entry.data.url === null) continue;

        add(entry.data.url, entry, entry.data.locale, false);

        for (const fallback of entry.data.fallbacks ?? []) add(fallback.url, entry, fallback.locale, true);
    }

    return paths;
}

export interface LanguageLink {
    locale: string;
    /** With Astro's base, ready for `href`. */
    href: string;
    /** The language of the page being rendered. */
    current: boolean;
    /** The page in this language shows default-language content. */
    fallback: boolean;
}

export interface LanguageOptions {
    /** Locale of the page (fallback pages: the requested one). Default: the entry's. */
    locale?: string;
    /** Enabled locales in display order (e.g. `space.locales`). Others follow alphabetically. */
    locales?: readonly string[];
    /** Astro's base (`import.meta.env.BASE_URL`). */
    base?: string;
}

/**
 * Data for a language switcher: the languages this page exists in, so missing
 * translations are hidden (concept 5.3). Includes fallback pages when the space
 * falls back to the default language.
 */
export function languageLinks(entry: PageEntryData, options: LanguageOptions = {}): LanguageLink[] {
    const pageLocale = options.locale ?? entry.locale;
    const found = new Map<string, { url: string; fallback: boolean }>();

    if (entry.url !== null) found.set(entry.locale, { url: entry.url, fallback: false });

    for (const translation of entry.translations ?? []) {
        if (translation.url !== null && !found.has(translation.locale)) found.set(translation.locale, { url: translation.url, fallback: false });
    }

    for (const fallback of entry.fallbacks ?? []) {
        if (!found.has(fallback.locale)) found.set(fallback.locale, { url: fallback.url, fallback: true });
    }

    return [...found.entries()]
        .sort(([a], [b]) => localeOrder(a, b, options.locales))
        .map(([locale, { url, fallback }]) => ({
            locale,
            href: withBase(url, options),
            current: locale === pageLocale,
            fallback,
        }));
}

export interface AlternateLink {
    hreflang: string;
    href: string;
}

/**
 * `hreflang` alternates of a page: itself and its translations (not fallback
 * pages, which point their canonical at the original), plus `x-default` for the
 * default-locale version. Absolute when `site` is given (search engines want
 * absolute URLs), otherwise site-relative.
 */
export function hreflangLinks(
    entry: PageEntryData,
    options: { defaultLocale?: string | null; site?: string | null; base?: string } = {},
): AlternateLink[] {
    const urls = new Map<string, string>();

    if (entry.url !== null) urls.set(entry.locale, entry.url);

    for (const translation of entry.translations ?? []) {
        if (translation.url !== null && !urls.has(translation.locale)) urls.set(translation.locale, translation.url);
    }

    if (urls.size < 2) return [];

    const href = (url: string) => absoluteUrl(url, options) ?? withBase(url, options);
    const links = [...urls.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([hreflang, url]) => ({ hreflang, href: href(url) }));
    const fallback = options.defaultLocale ? urls.get(options.defaultLocale) : undefined;

    if (fallback !== undefined) links.push({ hreflang: 'x-default', href: href(fallback) });

    return links;
}

/**
 * `https://example.com` + `/_preview` + `/about` → `https://example.com/_preview/about`.
 * Absolute URLs stay as they are; null when there is no site URL.
 */
export function absoluteUrl(
    path: string | null | undefined,
    options: { site?: string | URL | null; base?: string },
): string | null {
    if (path === null || path === undefined || path === '') return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//')) return path;
    if (!options.site) return null;

    const site = String(options.site).replace(/\/+$/, '');
    const local = withBase(path.startsWith('/') ? path : `/${path}`, options);

    return `${site}${local}`;
}

function localeOrder(a: string, b: string, order?: readonly string[]): number {
    const ia = order?.indexOf(a) ?? -1;
    const ib = order?.indexOf(b) ?? -1;

    if (ia !== -1 || ib !== -1) return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);

    return a.localeCompare(b);
}
