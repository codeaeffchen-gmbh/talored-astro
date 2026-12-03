import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the build output needs to know about the pages of a build (sitemap,
 * hreflang, 404 pages): written by the loader per collection into Astro's cache
 * directory, read by the `talored()` integration when the build is done. Built
 * from the data store, so it also covers entries an incremental sync kept.
 */
export interface ManifestEntry {
    id: string;
    url: string;
    locale: string;
    translations: { locale: string; url: string | null }[];
    fallbacks: { locale: string; url: string }[];
    system: 'notFound' | null;
    noindex: boolean;
    /** The page names another page as canonical: it is left out of the sitemap. */
    canonical: string | null;
    updatedAt: string | null;
}

const MANIFEST_VERSION = 1;

export function manifestDir(cacheDir: string): string {
    return join(cacheDir, 'talored', 'manifest');
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The manifest record of a stored entry (`entry.data`), or null without a URL. */
export function manifestEntry(data: Json): ManifestEntry | null {
    if (typeof data.url !== 'string' || typeof data.id !== 'string') return null;

    const seo = isObject(data.content) && isObject(data.content.seo) ? data.content.seo : {};
    const canonical = isObject(seo.canonical) && typeof seo.canonical.href === 'string' ? seo.canonical.href : null;
    const updatedAt = data.updatedAt instanceof Date ? data.updatedAt.toISOString() : typeof data.updatedAt === 'string' ? data.updatedAt : null;

    return {
        id: data.id,
        url: data.url,
        locale: String(data.locale ?? ''),
        translations: (Array.isArray(data.translations) ? data.translations : []).filter(isObject).map((item) => ({
            locale: String(item.locale),
            url: typeof item.url === 'string' ? item.url : null,
        })),
        fallbacks: (Array.isArray(data.fallbacks) ? data.fallbacks : []).filter(isObject).map((item) => ({
            locale: String(item.locale),
            url: String(item.url),
        })),
        system: data.system === 'notFound' ? 'notFound' : null,
        noindex: seo.noindex === true,
        canonical,
        updatedAt,
    };
}

export function writeManifest(cacheDir: string, collection: string, entries: ManifestEntry[]): void {
    const dir = manifestDir(cacheDir);

    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${collection}.json`), JSON.stringify({ version: MANIFEST_VERSION, entries }));
}

/** All pages the loader wrote in this build. */
export function readManifest(cacheDir: string): ManifestEntry[] {
    const dir = manifestDir(cacheDir);

    if (!existsSync(dir)) return [];

    return readdirSync(dir)
        .filter((file) => file.endsWith('.json'))
        .flatMap((file) => {
            try {
                const parsed = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { version?: number; entries?: ManifestEntry[] };

                return parsed.version === MANIFEST_VERSION ? (parsed.entries ?? []) : [];
            } catch {
                return [];
            }
        });
}

/** Called before content is synced, so manifests of collections that no longer exist don't linger. */
export function clearManifest(cacheDir: string): void {
    rmSync(manifestDir(cacheDir), { recursive: true, force: true });
}
