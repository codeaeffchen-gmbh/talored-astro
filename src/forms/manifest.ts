import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The forms of a build: written by the loader for the form collection into
 * Astro's cache directory (like the pages manifest), read by the `talored()`
 * integration to generate `dist/_forms/forms.php` for the PHP handler. Built
 * from the data store, so it is exactly the build's content state (incremental
 * syncs included) and needs no extra API requests.
 */
export interface FormManifestEntry {
    id: string;
    title: string;
    locale: string;
    /** The entry's content as the loader stored it (rules, recipients, texts). */
    content: Record<string, unknown>;
}

const VERSION = 1;

export function formsManifestDir(cacheDir: string): string {
    return join(cacheDir, 'talored', 'forms');
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** The manifest record of a stored form entry (`entry.data`), or null. */
export function formManifestEntry(data: Record<string, unknown>): FormManifestEntry | null {
    if (typeof data.id !== 'string' || !isObject(data.content)) return null;

    return {
        id: data.id,
        title: typeof data.title === 'string' ? data.title : '',
        locale: typeof data.locale === 'string' ? data.locale : '',
        content: data.content,
    };
}

export function writeFormsManifest(cacheDir: string, collection: string, forms: FormManifestEntry[]): void {
    const dir = formsManifestDir(cacheDir);

    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${collection}.json`), JSON.stringify({ version: VERSION, forms }));
}

export function readFormsManifest(cacheDir: string): FormManifestEntry[] {
    const dir = formsManifestDir(cacheDir);

    if (!existsSync(dir)) return [];

    return readdirSync(dir)
        .filter((file) => file.endsWith('.json'))
        .flatMap((file) => {
            try {
                const parsed = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { version?: number; forms?: FormManifestEntry[] };

                return parsed.version === VERSION ? (parsed.forms ?? []) : [];
            } catch {
                return [];
            }
        });
}

export function clearFormsManifest(cacheDir: string): void {
    rmSync(formsManifestDir(cacheDir), { recursive: true, force: true });
}
