import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LoaderContext } from 'astro/loaders';
import { clearAssetCache, clearSnapshotCache, readManifest, taloredCollections, withGlobalFallbacks } from '../src/loader/index.js';
import config from './fixtures/config.js';
import { deliveryRoutes, entries, globals, ids, mockFetch, space } from './fixtures/api.js';

beforeEach(() => {
    clearSnapshotCache();
    clearAssetCache();
});

function context(collection: string, schema: { parseAsync: (data: unknown) => Promise<unknown> }) {
    const stored = new Map<string, { id: string; data: Record<string, unknown> }>();
    const warnings: string[] = [];
    const root = mkdtempSync(join(tmpdir(), 'talored-m4-'));
    const meta = new Map<string, string>();

    const value = {
        collection,
        store: {
            clear: () => stored.clear(),
            set: ({ id, data }: { id: string; data: Record<string, unknown> }) => stored.set(id, { id, data }) && true,
            delete: (id: string) => stored.delete(id),
            values: () => [...stored.values()],
        },
        meta: { get: (key: string) => meta.get(key), set: (key: string, v: string) => meta.set(key, v), has: () => false, delete: () => false },
        logger: { info: () => {}, warn: (message: string) => warnings.push(message) },
        config: { root: pathToFileURL(`${root}/`), cacheDir: pathToFileURL(`${root}/cache/`), base: '/' },
        parseData: async ({ data }: { data: unknown }) => schema.parseAsync(data),
        generateDigest: () => 'd',
    } as unknown as LoaderContext;

    return { context: value, stored, warnings, cacheDir: join(root, 'cache') };
}

describe('loader (M4)', () => {
    it('fills fields an older CMS does not send yet', async () => {
        const old = entries().map(({ system: _s, translations: _t, fallbacks: _f, ...entry }) => entry);
        const { fetch } = mockFetch({ ...deliveryRoutes(), 'GET /v1/entries': () => ({ body: { data: old, meta: { release: 3, revision: null, page: 1, perPage: 100, total: old.length, lastPage: 1 } } }) });
        const collections = taloredCollections(config, { apiUrl: 'https://cms.test', token: 't', fetch });
        const { context: ctx, stored } = context('page', collections.page.schema as never);

        await collections.page.loader.load(ctx);

        expect(stored.get(ids.home)!.data).toMatchObject({ system: null, translations: [], fallbacks: [], parent: null });
        expect(stored.get(ids.home)!.data.content).toMatchObject({ seo: { title: null, description: null, image: null, noindex: false, canonical: null } });
    });

    it('resolves content.seo, keeps translations and fallbacks and writes the page manifest', async () => {
        const list = entries();
        list[0] = {
            ...list[0]!,
            translations: [{ locale: 'en', id: 'en-home', url: '/en' }],
            fallbacks: [{ locale: 'fr', url: '/fr' }],
            content: { ...list[0]!.content, seo: { title: 'Bäckerei', description: null, image: ids.asset, noindex: false, canonical: { type: 'entry', entry: ids.post } } },
        };
        list[1] = { ...list[1]!, system: 'notFound', url: '/404', slug: '404' };
        const { fetch } = mockFetch({ ...deliveryRoutes(), 'GET /v1/entries': () => ({ body: { data: list, meta: { release: 3, revision: null, page: 1, perPage: 100, total: list.length, lastPage: 1 } } }) });
        const collections = taloredCollections(config, { apiUrl: 'https://cms.test', token: 't', fetch });
        const { context: ctx, stored, cacheDir } = context('page', collections.page.schema as never);

        await collections.page.loader.load(ctx);

        const home = stored.get(ids.home)!.data as any;
        expect(home.content.seo.title).toBe('Bäckerei');
        expect(home.content.seo.image).toMatchObject({ id: ids.asset, width: 1600 });
        expect(home.content.seo.canonical.href).toBe('/blog/neues-brot');
        expect(home.translations).toEqual([{ locale: 'en', id: 'en-home', url: '/en' }]);
        expect(home.fallbacks).toEqual([{ locale: 'fr', url: '/fr' }]);
        expect(stored.get(ids.about)!.data.system).toBe('notFound');

        expect(readManifest(cacheDir)).toEqual([
            {
                id: ids.home,
                url: '/',
                locale: 'de',
                translations: [{ locale: 'en', url: '/en' }],
                fallbacks: [{ locale: 'fr', url: '/fr' }],
                system: null,
                noindex: false,
                canonical: '/blog/neues-brot',
                updatedAt: '2026-12-02T10:00:00.000Z',
            },
            expect.objectContaining({ id: ids.about, url: '/404', system: 'notFound' }),
        ]);
    });

    it('skips pages without a URL instead of failing the build', async () => {
        const list = entries().map((entry) => (entry.id === ids.about ? { ...entry, url: null } : entry));
        const { fetch } = mockFetch({ ...deliveryRoutes(), 'GET /v1/entries': () => ({ body: { data: list, meta: { release: 3, revision: null, page: 1, perPage: 100, total: list.length, lastPage: 1 } } }) });
        const collections = taloredCollections(config, { apiUrl: 'https://cms.test', token: 't', fetch });
        const { context: ctx, stored, warnings } = context('page', collections.page.schema as never);

        await collections.page.loader.load(ctx);

        expect([...stored.keys()]).toEqual([ids.home]);
        expect(warnings.join('\n')).toContain('has no URL in this build');
    });

    it('falls back to the default locale\'s globals when the space says so', async () => {
        const { fetch } = mockFetch(deliveryRoutes({ locales: ['de', 'en'], missingTranslations: 'defaultLocale' }));
        const collections = taloredCollections(config, { apiUrl: 'https://cms.test', token: 't', fetch });
        const { context: ctx, stored } = context('settings', collections.settings.schema as never);

        await collections.settings.loader.load(ctx);

        expect([...stored.keys()]).toEqual(['de', 'en']);
        expect(stored.get('de')!.data).toMatchObject({ locale: 'de', fallback: false });
        expect(stored.get('en')!.data).toMatchObject({ locale: 'de', fallback: true, content: { companyName: 'Bäckerei Demo' } });
    });

    it('withGlobalFallbacks only fills missing locales, and only with the setting', () => {
        const [settings] = globals();
        const en = { ...settings!, locale: 'en' };

        expect(withGlobalFallbacks([settings!], space({ locales: ['de', 'en'] })).map((item) => item.id)).toEqual(['de']);
        expect(withGlobalFallbacks([settings!, en], space({ locales: ['de', 'en'], missingTranslations: 'defaultLocale' })).map((item) => [item.id, item.global.locale])).toEqual([
            ['de', 'de'],
            ['en', 'en'],
        ]);
        expect(withGlobalFallbacks([en], space({ locales: ['de', 'en'], missingTranslations: 'defaultLocale' })).map((item) => item.id)).toEqual(['en']);
    });
});
