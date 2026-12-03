import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { normalizeApiUrl } from './api/client.js';

/** Text files of a build that could link to the CMS. */
const TEXT = /\.(html?|xml|txt|json|css|js|mjs|webmanifest|svg)$|(^|\/)(\.htaccess|_redirects|_headers)$/i;

/**
 * Files in a build output that mention the CMS host (`//cms.example.com`):
 * the live site must never load from the CMS, and signed file URLs must never
 * become public (concept 4). Returns paths relative to `dir`.
 */
export function findCmsUrls(dir: string, apiUrl: string): string[] {
    let host: string;

    try {
        host = new URL(normalizeApiUrl(apiUrl)).host;
    } catch {
        return [];
    }

    const needle = `//${host}`.toLowerCase();
    const found: string[] = [];

    const walk = (folder: string) => {
        for (const name of readdirSync(folder)) {
            const path = join(folder, name);

            if (statSync(path).isDirectory()) {
                walk(path);
            } else if (TEXT.test(relative(dir, path)) && readFileSync(path, 'utf8').toLowerCase().includes(needle)) {
                found.push(relative(dir, path));
            }
        }
    };

    walk(dir);

    return found.sort();
}
