import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import talored from '../src/integration.js';

const logger = { info: () => {}, warn: () => {} };

function setup(env: Record<string, string>) {
    Object.assign(process.env, env);
    const root = mkdtempSync(join(tmpdir(), 'talored-int-'));
    const updates: Record<string, unknown>[] = [];
    const integration = talored();
    const hook = integration.hooks['astro:config:setup'] as unknown as (options: unknown) => void;

    hook({
        config: { root: pathToFileURL(`${root}/`), base: '/', image: { remotePatterns: [{ hostname: 'cdn.example.test' }] } },
        updateConfig: (update: Record<string, unknown>) => updates.push(update),
        logger,
    });

    return { integration, update: updates[0] as { image: { remotePatterns: unknown[] }; base?: string; vite: { define: Record<string, string> } } };
}

afterEach(() => {
    delete process.env.TALORED_API_URL;
    delete process.env.TALORED_TARGET;
});

describe('talored() integration', () => {
    it('lets astro:assets optimise images from the CMS host', () => {
        const { update } = setup({ TALORED_API_URL: 'https://cms.example.test:8443/v1' });

        expect(update.image.remotePatterns).toEqual([
            { hostname: 'cdn.example.test' },
            { protocol: 'https', hostname: 'cms.example.test', port: '8443' },
        ]);
        expect(update.base).toBeUndefined();
        expect(update.vite.define['import.meta.env.TALORED_PREVIEW']).toBe('false');
    });

    it('builds previews for /_preview/ with noindex headers', async () => {
        const { integration, update } = setup({ TALORED_API_URL: 'https://cms.example.test', TALORED_TARGET: 'preview' });

        expect(update.base).toBe('/_preview');
        expect(update.vite.define['import.meta.env.TALORED_PREVIEW']).toBe('true');

        const dist = mkdtempSync(join(tmpdir(), 'talored-dist-'));
        const done = integration.hooks['astro:build:done'] as unknown as (options: unknown) => void;
        done({ dir: pathToFileURL(`${dist}/`) });

        expect(readFileSync(join(dist, '.htaccess'), 'utf8')).toContain('X-Robots-Tag "noindex, nofollow"');
        expect(readFileSync(join(dist, '_headers'), 'utf8')).toContain('X-Robots-Tag: noindex');
    });
});
