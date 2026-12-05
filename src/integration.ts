import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroConfig, AstroIntegration, AstroIntegrationLogger } from 'astro';
import { normalizeApiUrl, type ApiSpace } from './api/client.js';
import { readEnv, parsePinNumber } from './env.js';
import { clearManifest, readManifest, type ManifestEntry } from './loader/manifest.js';
import { fetchRedirects, getSpace, resolvePin, type SnapshotOptions } from './loader/snapshot.js';
import {
    MARKER,
    htaccessBlock,
    htaccessRedirects,
    mergeBlock,
    netlifyRedirects,
    notFoundFolders,
    pageRedirects,
    redirectPage,
    robotsTxt,
    sitemapXml,
    type Hosting,
} from './output.js';
import { absoluteUrl } from './pages.js';
import { LOCAL_FILES_PATH, clearLocalFiles } from './files.js';
import { findCmsUrls } from './leaks.js';
import { clearFormsManifest, readFormsManifest } from './forms/manifest.js';
import { formsHtaccess, formsPhp, type SpamProtection } from './forms/output.js';

export { findCmsUrls };
import type { TaloredSpaceInfo } from './space.js';

export interface TaloredIntegrationOptions {
    /** Default: TALORED_API_URL */
    apiUrl?: string;
    /** Default: TALORED_TOKEN */
    token?: string;
    /**
     * Where preview builds (`TALORED_TARGET=preview`) are served from. Default
     * `/_preview`, matching the example deploy jobs. `false` keeps the site's base.
     */
    previewBase?: string | false;
    /** How the host serves redirects and 404 pages. Default: the space setting in the CMS (`apache` if unknown). */
    hosting?: Hosting;
    /** Write `sitemap.xml` (production builds). Default true; turn off when another integration writes one. */
    sitemap?: boolean;
    /** Write `robots.txt` unless the site has its own. Default true. */
    robots?: boolean;
    /** Write redirects from the CMS (`.htaccess` / `_redirects` and redirect pages). Default true. */
    redirects?: boolean;
    /**
     * Forms (docs/forms.md): with delivery `php` (the CMS's default) the build
     * writes the PHP handler to `/_forms/`. `configPath`: where the handler finds
     * `talored-forms.php` on the server, if not above the web root. `false`: no handler.
     */
    forms?: false | { configPath?: string };
    /**
     * Click-to-select in the CMS editor (phase 2): preview builds get a small script
     * that answers only the CMS at this origin. Default: `TALORED_EDITOR_URL`, else
     * the origin of the API URL. `false`: no script (the preview still works, without selecting).
     */
    editorOrigin?: string | false;
    fetch?: typeof fetch;
}

const VIRTUAL_SPACE = 'virtual:talored/space';

/** The origin the preview bridge answers (click-to-select), or null. */
export function previewEditorOrigin(option: string | false | undefined, envUrl: string | undefined, apiUrl: string | undefined): string | null {
    if (option === false) return null;

    const url = option ?? envUrl ?? (apiUrl ? normalizeApiUrl(apiUrl) : undefined);

    if (!url) return null;

    try {
        return new URL(url).origin;
    } catch {
        return null;
    }
}

/**
 * Astro integration for Talored sites (`npx talored init` adds it):
 *
 * - Images: the CMS host goes into `image.remotePatterns`, so astro:assets
 *   downloads and optimises images from the CMS at build time (concept 4).
 * - The space (`GET /v1/space`): `@talored/astro/space` and `<Seo>` read its
 *   languages and site URL; Astro's `site` defaults to the site URL of the CMS.
 * - Preview builds (`TALORED_TARGET=preview`, set by the reusable workflow):
 *   `base` becomes `/_preview`, `import.meta.env.TALORED_PREVIEW` is true, and
 *   `dist/` gets `noindex` headers for Apache (`.htaccess`) and Netlify/Cloudflare (`_headers`).
 * - When the build is done (concept 5.3, 5.5, 5.8): `404.html` per locale,
 *   redirects of the build's content state as `.htaccess` rules (Apache) or
 *   `_redirects` (Netlify, Cloudflare) plus redirect pages for every host,
 *   `sitemap.xml` with `hreflang` and `robots.txt`.
 */
export default function talored(options: TaloredIntegrationOptions = {}): AstroIntegration {
    let preview = false;
    let config: AstroConfig | null = null;
    let space: ApiSpace | null = null;
    let api: SnapshotOptions | null = null;
    let filesDir: string | null = null;

    return {
        name: '@talored/astro',
        hooks: {
            'astro:config:setup': async ({ config: initial, updateConfig, injectScript, logger, command }) => {
                const env = readEnv(fileURLToPath(initial.root));
                const apiUrl = options.apiUrl ?? env.TALORED_API_URL;
                const token = options.token ?? env.TALORED_TOKEN;
                preview = env.TALORED_TARGET === 'preview';

                // Manifests and downloaded files of this build are written later (content sync, rendering).
                filesDir = command === 'build' && initial.cacheDir ? join(fileURLToPath(initial.cacheDir), 'talored', 'files') : null;
                if (initial.cacheDir) {
                    clearManifest(fileURLToPath(initial.cacheDir));
                    clearFormsManifest(fileURLToPath(initial.cacheDir));
                }
                if (filesDir) rmSync(filesDir, { recursive: true, force: true });
                clearLocalFiles();

                const image: Partial<AstroConfig['image']> = {};

                if (apiUrl) {
                    try {
                        const url = new URL(normalizeApiUrl(apiUrl));
                        image.remotePatterns = [
                            ...initial.image.remotePatterns,
                            { protocol: url.protocol.replace(':', ''), hostname: url.hostname, ...(url.port ? { port: url.port } : {}) },
                        ];
                    } catch {
                        logger.warn(`TALORED_API_URL "${apiUrl}" is not a URL; images from the CMS won't be optimised.`);
                    }
                } else {
                    logger.warn('TALORED_API_URL is not set; images from the CMS won\'t be optimised.');
                }

                if (apiUrl && token) {
                    api = {
                        apiUrl,
                        token,
                        release: parsePinNumber('TALORED_RELEASE', env.TALORED_RELEASE),
                        revision: parsePinNumber('TALORED_REVISION', env.TALORED_REVISION),
                        fetch: options.fetch,
                    };

                    try {
                        space = await getSpace(api);
                    } catch (error) {
                        logger.warn(`Could not read the space from the CMS: ${(error as Error).message}`);
                    }
                }

                const base = preview && options.previewBase !== false ? (options.previewBase ?? '/_preview') : undefined;
                const site = !initial.site && space?.siteUrl ? space.siteUrl : undefined;

                if (preview) logger.info(`Preview build: drafts, served from ${base ?? initial.base}, noindex.`);

                const editorOrigin = preview ? previewEditorOrigin(options.editorOrigin, env.TALORED_EDITOR_URL, apiUrl) : null;

                if (editorOrigin && injectScript) {
                    // Only a hash of the origin goes into the page: the CMS address must not appear in the site's files.
                    const bridge = { originHash: createHash('sha256').update(editorOrigin).digest('hex'), base: base ?? initial.base };

                    injectScript('page', `import { startBridge } from '@talored/astro/preview-bridge';\nstartBridge(${JSON.stringify(bridge)});`);
                }

                const info: TaloredSpaceInfo = {
                    name: space?.name ?? null,
                    defaultLocale: space?.defaultLocale ?? null,
                    locales: space?.locales ?? [],
                    siteUrl: space?.siteUrl ?? null,
                    missingTranslations: space?.missingTranslations ?? 'notFound',
                    hosting: options.hosting ?? space?.hosting ?? 'apache',
                    preview,
                    forms: formsInfo(space),
                };

                updateConfig({
                    image,
                    ...(base ? { base } : {}),
                    ...(site ? { site } : {}),
                    vite: {
                        define: { 'import.meta.env.TALORED_PREVIEW': JSON.stringify(preview) },
                        plugins: [
                            {
                                name: 'talored:space',
                                resolveId: (id: string) => (id === VIRTUAL_SPACE ? `\0${VIRTUAL_SPACE}` : undefined),
                                load: (id: string) =>
                                    id === `\0${VIRTUAL_SPACE}`
                                        ? `export default ${JSON.stringify(info)};\nexport const files = ${JSON.stringify({ dir: filesDir, base: base ?? initial.base })};`
                                        : undefined,
                            },
                        ],
                    },
                });
            },
            'astro:config:done': ({ config: done }) => {
                config = done;
            },
            'astro:build:done': async ({ dir, logger }) => {
                const root = fileURLToPath(dir);
                const base = config?.base ?? (preview && options.previewBase !== false ? (options.previewBase ?? '/_preview') : '/');
                const site = space?.siteUrl ?? (config?.site ? String(config.site).replace(/\/+$/, '') : null);
                const hosting = options.hosting ?? space?.hosting ?? 'apache';
                const pages = config?.cacheDir ? readManifest(fileURLToPath(config.cacheDir)) : [];
                const notFound = notFoundFolders(pages);

                moveNotFoundPages(root, notFound);

                // CMS files the pages use (SVGs, PDFs, …), downloaded while rendering (localAsset()).
                if (filesDir && existsSync(filesDir)) cpSync(filesDir, join(root, LOCAL_FILES_PATH), { recursive: true });

                const fetched = options.redirects === false ? [] : await loadRedirects(api, space, logger);
                // The CMS leaves out sources that are entry URLs; pages of the site's own routes win too.
                const redirects = fetched.filter((redirect) => {
                    const shadowed = isPage(root, redirect.from);

                    if (shadowed) logger.warn(`Redirect from ${redirect.from} skipped: the site has a page at that URL.`);

                    return !shadowed;
                });

                writeRedirectPages(root, redirects, { base, site });

                if (hosting === 'apache' || preview) {
                    const rootErrorPage = existsSync(join(root, '404.html')) ? withBaseSafe('/404.html', base) : null;
                    const block = htaccessBlock({
                        noindex: preview,
                        errorDocument: rootErrorPage,
                        redirects: hosting === 'apache' ? htaccessRedirects(redirects, { base }) : [],
                    });

                    mergeInto(join(root, '.htaccess'), block);

                    if (hosting === 'apache') {
                        for (const { folder, url } of notFound) {
                            if (folder === '' || !existsSync(join(root, `${decode(url)}.html`))) continue;

                            mergeInto(join(root, decode(folder), '.htaccess'), htaccessBlock({ errorDocument: withBaseSafe(`${url}.html`, base) }));
                        }
                    }
                }

                if (hosting === 'netlify') {
                    mergeInto(join(root, '_redirects'), netlifyRedirects(redirects, notFound, { base }));
                }

                const forms = formsInfo(space);

                if (options.forms !== false && forms.delivery === 'php' && config?.cacheDir) {
                    writeFormHandler(root, readFormsManifest(fileURLToPath(config.cacheDir)), forms.spamProtection, options.forms?.configPath ?? null, logger);
                }

                const apiUrl = api?.apiUrl ?? options.apiUrl;
                // Forms post to the CMS form endpoint (delivery `cms`): that link is meant to be public.
                const leaks = apiUrl ? findCmsUrls(root, apiUrl, forms.delivery === 'cms' && forms.endpoint ? [forms.endpoint] : []) : [];

                if (leaks.length > 0) {
                    logger.warn(
                        `These files link to the CMS (${leaks.join(', ')}). The live site must not load from the CMS and signed file URLs must not be public: ` +
                            'render assets with <TaloredImage> or localAsset() from @talored/astro/files instead of asset.url.',
                    );
                }

                if (preview) {
                    // Search engines must never index the preview (concept 4). Protect it with
                    // basic auth as well (see the deploy docs); that part is the host's.
                    writeIfMissing(join(root, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow\n');
                    if (options.robots !== false) writeOwn(join(root, 'robots.txt'), robotsTxt({ preview: true }), logger);

                    return;
                }

                let sitemapUrl: string | null = null;

                if (options.sitemap !== false && pages.length > 0) {
                    if (site) {
                        if (writeOwn(join(root, 'sitemap.xml'), sitemapXml(pages, { site, base, defaultLocale: space?.defaultLocale }), logger)) {
                            sitemapUrl = absoluteUrl('/sitemap.xml', { site, base });
                        }
                    } else {
                        logger.warn('No sitemap.xml: the site URL is unknown. Set it in the space settings of the CMS, or `site` in astro.config.');
                    }
                }

                if (options.robots !== false) writeOwn(join(root, 'robots.txt'), robotsTxt({ sitemapUrl }), logger);
            },
        },
    };
}

/** How the site's forms are delivered (`GET /v1/space`); an older CMS without forms means the PHP handler. */
export function formsInfo(space: ApiSpace | null): TaloredSpaceInfo['forms'] {
    const forms = (space as (ApiSpace & { forms?: Partial<ApiSpace['forms']> }) | null)?.forms;

    return {
        delivery: forms?.delivery === 'cms' ? 'cms' : 'php',
        spamProtection: forms?.spamProtection === 'altcha' || forms?.spamProtection === 'recaptcha' ? forms.spamProtection : 'honeypot',
        recaptchaSiteKey: forms?.recaptchaSiteKey ?? null,
        endpoint: forms?.endpoint ?? null,
    };
}

const HANDLER_DIR = fileURLToPath(new URL('../php/', import.meta.url));

/**
 * `dist/_forms/`: the PHP handler (copied as is), the forms of this build and an
 * `.htaccess` that denies forms.php. Nothing without forms in the build.
 */
export function writeFormHandler(
    root: string,
    entries: ReturnType<typeof readFormsManifest>,
    spamProtection: SpamProtection,
    configPath: string | null,
    logger?: Pick<AstroIntegrationLogger, 'info'>,
): void {
    if (entries.length === 0) return;

    const dir = join(root, '_forms');

    mkdirSync(dir, { recursive: true });
    cpSync(join(HANDLER_DIR, 'submit.php'), join(dir, 'submit.php'));
    cpSync(join(HANDLER_DIR, 'challenge.php'), join(dir, 'challenge.php'));
    writeFileSync(join(dir, 'forms.php'), formsPhp(entries, { spamProtection, configPath }));
    writeFileSync(join(dir, '.htaccess'), formsHtaccess());

    logger?.info(`Talored: ${entries.length} form(s), PHP handler in /_forms/ (needs talored-forms.php above the web root, see the forms docs).`);
}

async function loadRedirects(api: SnapshotOptions | null, space: ApiSpace | null, logger: AstroIntegrationLogger) {
    if (!api || !space) return [];

    const redirects = await fetchRedirects(api, resolvePin(space, api));

    if (redirects === null) {
        logger.info('The CMS has no redirects endpoint yet (update the CMS); no redirects written.');

        return [];
    }

    if (redirects.length > 0) logger.info(`Talored: ${redirects.length} redirect(s).`);

    return redirects;
}

const decode = (value: string) => {
    try {
        return decodeURI(value);
    } catch {
        return value;
    }
};

function withBaseSafe(path: string, base: string): string {
    const prefix = base.replace(/\/+$/, '');

    return `${prefix}${path}`;
}

/**
 * The CMS's 404 pages are routed like other pages (`/en/404/index.html`); hosts
 * want `/en/404.html`. A `404.html` the site renders itself (src/pages/404.astro) wins.
 */
function moveNotFoundPages(root: string, notFound: { url: string }[]): void {
    for (const { url } of notFound) {
        const folder = join(root, decode(url));
        const source = join(folder, 'index.html');
        const target = `${folder}.html`;

        if (!existsSync(source)) continue;

        if (existsSync(target)) rmSync(source);
        else renameSync(source, target);

        if (readdirSync(folder).length === 0) rmdirSync(folder);
    }
}

function isPage(root: string, from: string): boolean {
    if (from.includes('?')) return false;

    const path = decode(from.replace(/\/+$/, ''));

    const files = [join(root, path, 'index.html'), ...(path !== '' ? [join(root, `${path}.html`)] : [])];

    // Our own redirect pages (an earlier run on the same dist/) are not pages.
    return files.some((file) => existsSync(file) && !readFileSync(file, 'utf8').includes(MARKER));
}

/** Redirect pages (meta refresh) for every redirect whose source is not a page of the site. */
function writeRedirectPages(root: string, redirects: Parameters<typeof pageRedirects>[0], options: { base: string; site: string | null }): void {
    for (const redirect of pageRedirects(redirects)) {
        const file = join(root, decode(redirect.path), 'index.html');

        if (isPage(root, redirect.path)) continue;

        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, redirectPage(redirect.to, options));
    }
}

function mergeInto(file: string, block: string): void {
    const existing = existsSync(file) ? readFileSync(file, 'utf8') : null;

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, mergeBlock(existing, block));
}

function writeIfMissing(file: string, content: string): void {
    if (!existsSync(file)) writeFileSync(file, content);
}

/** Writes a file unless the site has its own (one without our marker). */
function writeOwn(file: string, content: string, logger: AstroIntegrationLogger): boolean {
    if (existsSync(file) && !readFileSync(file, 'utf8').includes(MARKER)) {
        logger.info(`Kept the site's own ${file.split('/').pop()}.`);

        return false;
    }

    writeFileSync(file, content);

    return true;
}

export type { ManifestEntry };
