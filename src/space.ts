// @ts-expect-error Virtual module of the talored() integration (astro.config.mjs).
import data from 'virtual:talored/space';
import type { Hosting } from './output.js';

/**
 * The space of the build (`GET /v1/space`, read by the `talored()` integration
 * when Astro starts): languages, site URL, translation fallback, hosting. Fields
 * are null when the integration could not reach the CMS (e.g. `astro check`
 * without a token).
 *
 * ```ts
 * import { space } from '@talored/astro/space';
 * ```
 */
export interface TaloredSpaceInfo {
    name: string | null;
    defaultLocale: string | null;
    /** Enabled locales, the default first. */
    locales: string[];
    /** Public URL of the live site, without trailing slash. */
    siteUrl: string | null;
    missingTranslations: 'notFound' | 'defaultLocale';
    hosting: Hosting;
    /** A preview build (`TALORED_TARGET=preview`). */
    preview: boolean;
    /** How forms are delivered and protected (docs/forms.md); `php` + `honeypot` when unknown. */
    forms: {
        delivery: 'php' | 'cms';
        spamProtection: 'honeypot' | 'altcha' | 'recaptcha';
        recaptchaSiteKey: string | null;
        /** Base URL of the CMS form endpoint (`…/v1/forms`), null when unknown. */
        endpoint: string | null;
    };
}

export const space: TaloredSpaceInfo = data as TaloredSpaceInfo;

export default space;
