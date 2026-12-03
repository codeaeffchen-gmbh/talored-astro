// @ts-expect-error Virtual module of the talored() integration (astro.config.mjs).
import { files } from 'virtual:talored/space';
import { downloadFile, type FileSource } from './files.js';

interface FilesInfo {
    /** null outside builds (astro dev): files are linked from the CMS there. */
    dir: string | null;
    base: string;
}

const info = files as FilesInfo;

/**
 * The site URL of a CMS file (an `asset` field, a rich text image src): downloaded
 * at build time to `/_talored/…`, so the live site never links to the CMS. Use
 * it for files astro:assets doesn't handle (SVGs, PDFs):
 *
 * ```astro
 * <a href={await localAsset(entry.data.content.brochure)}>Download</a>
 * ```
 *
 * In `astro dev` it returns the CMS URL as is.
 */
export async function localAsset(source: FileSource | string): Promise<string> {
    const file = typeof source === 'string' ? { url: source } : source;

    if (info.dir === null) return file.url;

    return downloadFile(file, { dir: info.dir, base: info.base });
}
