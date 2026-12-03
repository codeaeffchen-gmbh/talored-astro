import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LoaderContext } from 'astro/loaders';
import { clearSnapshotCache, taloredCollections } from '../src/loader/index.js';
import config from './fixtures/config.js';
import { deliveryRoutes, ids, mockFetch } from './fixtures/api.js';

beforeEach(() => clearSnapshotCache());

function fakeContext(
    collection: string,
    schema: { parseAsync: (data: unknown) => Promise<unknown> },
    meta = new Map<string, string>(),
    stored = new Map<string, { data: unknown; digest?: string | number }>(),
) {
    const warnings: string[] = [];
    const root = mkdtempSync(join(tmpdir(), 'talored-'));

    const context = {
        collection,
        store: {
            clear: () => stored.clear(),
            set: ({ id, data, digest }: { id: string; data: unknown; digest?: string | number }) => {
                stored.set(id, { data, digest });
                return true;
            },
        },
        meta: {
            get: (key: string) => meta.get(key),
            set: (key: string, value: string) => meta.set(key, value),
            has: (key: string) => meta.has(key),
            delete: (key: string) => meta.delete(key),
        },
        logger: { info: () => {}, warn: (message: string) => warnings.push(message) },
        config: { root: pathToFileURL(`${root}/`) },
        parseData: async ({ data }: { data: unknown }) => schema.parseAsync(data),
        generateDigest: (data: unknown) => JSON.stringify(data).length.toString(),
    } as unknown as LoaderContext;

    return { context, stored, meta, warnings, root: fileURLToPath(pathToFileURL(root)) };
}

describe('taloredCollections', () => {
    it('creates one collection per content type and global', () => {
        expect(Object.keys(taloredCollections(config, { apiUrl: 'x', token: 'y' }))).toEqual(['page', 'blogPost', 'teamMember', 'settings']);
    });

    it('loads, resolves and validates entries of one content type', async () => {
        const { fetch } = mockFetch(deliveryRoutes());
        const collections = taloredCollections(config, { apiUrl: 'https://cms.test', token: 't', fetch });
        const { context, stored, warnings } = fakeContext('page', collections.page.schema as never);

        await collections.page.loader.load(context);

        expect([...stored.keys()]).toEqual([ids.home, ids.about]);
        const home = stored.get(ids.home)!.data as any;
        expect(home.url).toBe('/');
        expect(home.updatedAt).toBeInstanceOf(Date);
        expect(home.content.body[0]).toMatchObject({ _type: 'hero', headline: 'Frisch gebacken', buttonLink: { href: '/ueber-uns#team' } });
        expect(warnings).toEqual([]);
    });

    it('stores globals by locale', async () => {
        const { fetch } = mockFetch(deliveryRoutes());
        const collections = taloredCollections(config, { apiUrl: 'https://cms.test', token: 't', fetch });
        const { context, stored } = fakeContext('settings', collections.settings.schema as never);

        await collections.settings.loader.load(context);

        expect([...stored.keys()]).toEqual(['de']);
        expect((stored.get('de')!.data as any).content.openingHours[0].day).toBe('mon');
    });

    it('asks for missing environment variables', async () => {
        const collections = taloredCollections(config);
        const { context } = fakeContext('page', collections.page.schema as never);
        const previous = { url: process.env.TALORED_API_URL, token: process.env.TALORED_TOKEN };
        delete process.env.TALORED_API_URL;
        delete process.env.TALORED_TOKEN;

        try {
            await expect(collections.page.loader.load(context)).rejects.toThrow(/TALORED_API_URL is not set/);
        } finally {
            if (previous.url !== undefined) process.env.TALORED_API_URL = previous.url;
            if (previous.token !== undefined) process.env.TALORED_TOKEN = previous.token;
        }
    });
});
