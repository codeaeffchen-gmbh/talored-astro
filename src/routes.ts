/**
 * Params for a catch-all route (`src/pages/[...slug].astro`) from an entry URL
 * computed by the CMS: `/` → `{ slug: undefined }`, `/about/team` → `{ slug: 'about/team' }`.
 */
export function urlToParams(url: string): { slug: string | undefined } {
    const slug = url.replace(/^\/+|\/+$/g, '');

    return { slug: slug === '' ? undefined : slug };
}

/**
 * Params for a route file pattern like `/blog/[slug]` or `/docs/[...path]`, or null
 * when the URL does not fit the route (e.g. a URL of another locale).
 */
export function routeParams(
    url: string,
    route: string,
): Record<string, string | undefined> | null {
    const names: string[] = [];
    let pattern = '';

    for (const segment of route.split('/').filter(Boolean)) {
        const rest = /^\[\.\.\.(\w+)\]$/.exec(segment);
        const param = /^\[(\w+)\]$/.exec(segment);

        if (rest) {
            names.push(rest[1]!);
            pattern += '(?:/(.*))?';
        } else if (param) {
            names.push(param[1]!);
            pattern += '/([^/]+)';
        } else {
            pattern += `/${segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
        }
    }

    const trimmed = url.replace(/^\/+|\/+$/g, '');
    const match = new RegExp(`^${pattern}$`).exec(trimmed === '' ? '' : `/${trimmed}`);

    if (!match) return null;

    return Object.fromEntries(names.map((name, i) => [name, match[i + 1] || undefined]));
}
