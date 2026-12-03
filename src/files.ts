import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

/*
 * Files from the CMS that astro:assets can't optimise (SVGs, PDFs, images
 * without dimensions) are downloaded at build time and shipped with the site
 * under /_talored/: the live site never loads anything from the CMS (concept 4),
 * and signed file URLs never end up in public HTML.
 */

export interface LocalFilesOptions {
    /** Where downloads go during the build; the integration copies it to `dist/_talored/`. */
    dir: string;
    /** Astro's base (preview builds: `/_preview`). */
    base: string;
    fetch?: typeof fetch;
}

export interface FileSource {
    url: string;
    filename?: string | null;
    mimeType?: string | null;
}

export const LOCAL_FILES_PATH = '_talored';

const EXTENSIONS: Record<string, string> = {
    'image/svg+xml': '.svg',
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/avif': '.avif',
    'application/pdf': '.pdf',
};

const downloads = new Map<string, Promise<string>>();

export function clearLocalFiles(): void {
    downloads.clear();
}

/** `Brot & Butter.SVG` → `brot-butter` (safe in URLs and on every file system). */
function stem(filename: string): string {
    const base = filename.replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[̀-ͯ]/g, '');
    const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

    return slug === '' ? 'file' : slug;
}

/**
 * Downloads a CMS file once per build into `dir` as `<name>.<content hash>.<ext>`
 * and returns its site URL (`/_talored/brot.3f2a9c1e7b4d5a60.svg`, with the base).
 */
export function downloadFile(source: FileSource, options: LocalFilesOptions): Promise<string> {
    const key = `${options.dir}|${options.base}|${source.url}`;
    let pending = downloads.get(key);

    if (!pending) {
        pending = download(source, options);
        downloads.set(key, pending);
        pending.catch(() => downloads.delete(key));
    }

    return pending;
}

async function download(source: FileSource, options: LocalFilesOptions): Promise<string> {
    const pathname = (() => {
        try {
            return decodeURIComponent(new URL(source.url).pathname);
        } catch {
            return '';
        }
    })();
    const filename = source.filename || pathname.split('/').pop() || 'file';
    // The URL carries a signature: never put it into messages.
    const label = `"${filename}"`;
    let response: Response;

    try {
        response = await (options.fetch ?? globalThis.fetch)(source.url);
    } catch (error) {
        throw new Error(`Could not download ${label} from the CMS: ${(error as Error).message}`);
    }

    if (!response.ok) throw new Error(`Could not download ${label} from the CMS (HTTP ${response.status}).`);

    const body = Buffer.from(await response.arrayBuffer());
    const hash = createHash('sha256').update(body).digest('hex').slice(0, 16);
    const extension = (extname(filename).toLowerCase() || EXTENSIONS[source.mimeType ?? ''] || '').replace(/[^.a-z0-9]/g, '');
    const name = `${stem(filename)}.${hash}${extension}`;
    const file = join(options.dir, name);

    if (!existsSync(file)) {
        mkdirSync(options.dir, { recursive: true });
        writeFileSync(file, body);
    }

    return `${options.base.replace(/\/+$/, '')}/${LOCAL_FILES_PATH}/${name}`;
}

/** An absolute http(s) URL, i.e. not (yet) part of the site. */
export function isRemote(src: string): boolean {
    return /^(https?:)?\/\//i.test(src);
}
