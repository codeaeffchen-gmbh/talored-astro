import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AstroConfig, AstroIntegration } from 'astro';
import { normalizeApiUrl } from './api/client.js';
import { readEnv } from './env.js';

export interface TaloredIntegrationOptions {
    /** Default: TALORED_API_URL */
    apiUrl?: string;
    /**
     * Where preview builds (`TALORED_TARGET=preview`) are served from. Default
     * `/_preview`, matching the example deploy jobs. `false` keeps the site's base.
     */
    previewBase?: string | false;
}

/**
 * Astro integration for Talored sites (`npx talored init` adds it):
 *
 * - Images: the CMS host goes into `image.remotePatterns`, so astro:assets
 *   downloads and optimises images from the CMS at build time (concept 4).
 * - Preview builds (`TALORED_TARGET=preview`, set by the reusable workflow):
 *   `base` becomes `/_preview`, `import.meta.env.TALORED_PREVIEW` is true (for a
 *   `noindex` meta tag in the layout), and `dist/` gets `X-Robots-Tag: noindex`
 *   headers for Apache (`.htaccess`) and Netlify/Cloudflare (`_headers`).
 */
export default function talored(options: TaloredIntegrationOptions = {}): AstroIntegration {
    let preview = false;

    return {
        name: '@talored/astro',
        hooks: {
            'astro:config:setup': ({ config, updateConfig, logger }) => {
                const env = readEnv(fileURLToPath(config.root));
                const apiUrl = options.apiUrl ?? env.TALORED_API_URL;
                preview = env.TALORED_TARGET === 'preview';

                const image: Partial<AstroConfig['image']> = {};

                if (apiUrl) {
                    try {
                        const url = new URL(normalizeApiUrl(apiUrl));
                        image.remotePatterns = [
                            ...config.image.remotePatterns,
                            { protocol: url.protocol.replace(':', ''), hostname: url.hostname, ...(url.port ? { port: url.port } : {}) },
                        ];
                    } catch {
                        logger.warn(`TALORED_API_URL "${apiUrl}" is not a URL; images from the CMS won't be optimised.`);
                    }
                } else {
                    logger.warn('TALORED_API_URL is not set; images from the CMS won\'t be optimised.');
                }

                const base = preview && options.previewBase !== false ? (options.previewBase ?? '/_preview') : undefined;

                if (preview) logger.info(`Preview build: drafts, served from ${base ?? config.base}, noindex.`);

                updateConfig({
                    image,
                    ...(base ? { base } : {}),
                    vite: { define: { 'import.meta.env.TALORED_PREVIEW': JSON.stringify(preview) } },
                });
            },
            'astro:build:done': ({ dir }) => {
                if (!preview) return;

                const root = fileURLToPath(dir);
                const htaccess = `${root}/.htaccess`;
                const headers = `${root}/_headers`;

                // Search engines must never index the preview (concept 4). Protect it with
                // basic auth as well (see the deploy docs); that part is the host's.
                if (!existsSync(htaccess)) {
                    writeFileSync(htaccess, '<IfModule mod_headers.c>\n    Header set X-Robots-Tag "noindex, nofollow"\n</IfModule>\n');
                }

                if (!existsSync(headers)) {
                    writeFileSync(headers, '/*\n  X-Robots-Tag: noindex, nofollow\n');
                }
            },
        },
    };
}
