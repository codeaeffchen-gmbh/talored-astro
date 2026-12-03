import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LoaderContext } from 'astro/loaders';
import type { ApiEntry } from '../src/api/client.js';
import { clearAssetCache, clearSnapshotCache, readSyncState, taloredCollections } from '../src/loader/index.js';
import config from './fixtures/config.js';
import { assets, entries, globals, ids, mockFetch, space } from './fixtures/api.js';

beforeEach(() => {
    clearSnapshotCache();
    clearAssetCache();
});

/**
 * A Delivery API with several releases. Each release lists its entries and when
 * each entered it (`at`), so `updated_since` and `meta.changedAt` behave like the CMS.
 */
class Cms {
    releases = new Map<number, { publishedAt: string; entries: { entry: ApiEntry; at: string }[] }>();
    current = 0;

    publish(publishedAt: string, change: (entries: ApiEntry[]) => ApiEntry[] = (list) => list): void {
        const previous = this.releases.get(this.current)?.entries ?? [];
        const before = new Map(previous.map((item) => [item.entry.id, item]));
        const next = change(previous.map((item) => structuredClone(item.entry)));

        this.current++;
        this.releases.set(this.current, {
            publishedAt,
            entries: next.map((entry) => {
                const old = before.get(entry.id);

                return old && JSON.stringify(old.entry) === JSON.stringify(entry) ? old : { entry, at: publishedAt };
            }),
        });
    }

    routes() {
        const release = (url: URL) => this.releases.get(Number(url.searchParams.get('release') ?? this.current))!;
        const pin = (url: URL) => ({ release: Number(url.searchParams.get('release') ?? this.current), revision: null, changedAt: release(url).publishedAt });

        return {
            'GET /v1/space': () => ({ body: { data: space({ release: { number: this.current, publishedAt: '2026-12-01T00:00:00Z' } }) } }),
            'GET /v1/entries': (url: URL) => {
                const since = url.searchParams.get('updated_since');
                const all = release(url).entries.filter((item) => since === null || item.at >= since).map((item) => item.entry);
                const perPage = Number(url.searchParams.get('perPage') ?? 100);
                const page = Number(url.searchParams.get('page') ?? 1);

                return {
                    body: {
                        data: all.slice((page - 1) * perPage, page * perPage),
                        meta: { ...pin(url), page, perPage, total: all.length, lastPage: Math.max(1, Math.ceil(all.length / perPage)) },
                    },
                };
            },
            'GET /v1/globals': (url: URL) => ({ body: { data: globals(), meta: pin(url) } }),
            'GET /v1/assets': () => ({ body: { data: assets(), meta: { page: 1, perPage: 100, total: 1, lastPage: 1 } } }),
        };
    }
}

/** A persistent "data store" across builds: per collection, entries + meta (like .astro/data-store.json). */
class Store {
    collections = new Map<string, { entries: Map<string, any>; meta: Map<string, string> }>();
    warnings: string[] = [];

    context(collection: string, schema: { parseAsync: (data: unknown) => Promise<unknown> }): LoaderContext {
        const own = this.collections.get(collection) ?? { entries: new Map(), meta: new Map() };
        this.collections.set(collection, own);

        return {
            collection,
            store: {
                clear: () => own.entries.clear(),
                set: ({ id, data }: { id: string; data: unknown }) => (own.entries.set(id, data), true),
            },
            meta: {
                get: (key: string) => own.meta.get(key),
                set: (key: string, value: string) => own.meta.set(key, value),
                has: (key: string) => own.meta.has(key),
                delete: (key: string) => own.meta.delete(key),
            },
            logger: { info: () => {}, warn: (message: string) => this.warnings.push(message) },
            config: { root: pathToFileURL(`${mkdtempSync(join(tmpdir(), 'talored-'))}/`) },
            parseData: async ({ data }: { data: unknown }) => schema.parseAsync(data),
            generateDigest: (data: unknown) => JSON.stringify(data).length.toString(),
        } as unknown as LoaderContext;
    }

    entries(collection: string): Map<string, any> {
        return this.collections.get(collection)!.entries;
    }
}

async function build(cms: Cms, store: Store, options: { incremental?: boolean; config?: typeof config } = {}) {
    clearSnapshotCache();
    store.warnings = [];
    const { fetch, calls } = mockFetch(cms.routes());
    const collections = taloredCollections(options.config ?? config, { apiUrl: 'https://cms.test', token: 't', fetch, incremental: options.incremental });

    for (const name of ['page', 'blogPost', 'teamMember', 'settings'] as const) {
        await collections[name].loader.load(store.context(name, collections[name].schema as never));
    }

    return calls.filter((call) => call.url.pathname === '/v1/entries').map((call) => call.url.search);
}

function setHeadline(list: ApiEntry[], headline: string): ApiEntry[] {
    for (const entry of list) {
        if (entry.id === ids.home) ((entry.content as any).body[0] as any).headline = headline;
    }

    return list;
}

describe('incremental sync', () => {
    let cms: Cms;
    let store: Store;

    beforeEach(() => {
        cms = new Cms();
        cms.publish('2026-12-03T10:00:00Z', () => entries());
        store = new Store();
    });

    it('syncs everything on the first build and remembers the state per collection', async () => {
        const requests = await build(cms, store);

        expect(requests.every((search) => !search.includes('updated_since'))).toBe(true);
        expect([...store.entries('page').keys()]).toEqual([ids.home, ids.about]);
        expect(readSyncState(store.collections.get('page')!.meta)).toMatchObject({ pin: { release: 1, revision: null }, changedAt: '2026-12-03T10:00:00Z' });
    });

    it('fetches no entries when the release did not change', async () => {
        await build(cms, store);
        const requests = await build(cms, store);

        expect(requests).toEqual([]);
        expect([...store.entries('page').keys()]).toEqual([ids.home, ids.about]);
        expect(store.entries('settings').has('de')).toBe(true);
    });

    it('fetches only changed entries of a later release and keeps the rest', async () => {
        await build(cms, store);
        const aboutBefore = store.entries('page').get(ids.about);

        cms.publish('2026-12-03T11:00:00Z', (list) => setHeadline(list, 'Neu gebacken'));
        const requests = await build(cms, store);

        expect(requests.some((search) => search.includes('updated_since=2026-12-03T10%3A00%3A00Z'))).toBe(true);
        expect(store.entries('page').get(ids.home).content.body[0].headline).toBe('Neu gebacken');
        // Links in the changed entry still resolve against the whole state.
        expect(store.entries('page').get(ids.home).content.body[0].buttonLink.href).toBe('/ueber-uns#team');
        // updated_since is inclusive (same-second changes are never missed), so release 1's own
        // entries come back once more; they are unchanged.
        expect(store.entries('page').get(ids.about)).toEqual(aboutBefore);
        expect(store.entries('blogPost').size).toBe(1);
        expect(readSyncState(store.collections.get('blogPost')!.meta)!.pin.release).toBe(2);
    });

    it('syncs everything when an entry was removed', async () => {
        await build(cms, store);

        cms.publish('2026-12-03T11:00:00Z', (list) => list.filter((entry) => entry.id !== ids.about));
        const requests = await build(cms, store);

        expect(requests.filter((search) => !search.includes('updated_since') && /perPage=100/.test(search)).length).toBeGreaterThan(0);
        expect([...store.entries('page').keys()]).toEqual([ids.home]);
        // The home page's link to the removed page is a build warning again.
        expect(store.warnings.some((warning) => warning.includes(ids.about))).toBe(true);
    });

    it('syncs everything when a URL changed (links elsewhere point to it)', async () => {
        await build(cms, store);

        cms.publish('2026-12-03T11:00:00Z', (list) =>
            list.map((entry) => (entry.id === ids.about ? { ...entry, slug: 'about', url: '/about' } : entry)),
        );
        await build(cms, store);

        expect(store.entries('page').get(ids.home).content.body[0].buttonLink.href).toBe('/about#team');
    });

    it('syncs everything for an older release, a schema change or when turned off', async () => {
        await build(cms, store);
        cms.publish('2026-12-03T11:00:00Z', (list) => setHeadline(list, 'Neu'));
        await build(cms, store);

        const fullRequest = (requests: string[]) => requests.some((search) => !search.includes('updated_since') && search.includes('perPage=100'));

        cms.current = 1; // e.g. a build pinned to the previous release
        expect(fullRequest(await build(cms, store))).toBe(true);
        expect(store.entries('page').get(ids.home).content.body[0].headline).toBe('Frisch gebacken');

        cms.current = 2;
        await build(cms, store);
        expect(fullRequest(await build(cms, store, { incremental: false }))).toBe(true);

        const changed = {
            ...config,
            contentTypes: config.contentTypes.map((type) => (type.name === 'teamMember' ? { ...type, label: 'People' } : type)),
        } as unknown as typeof config;
        expect(fullRequest(await build(cms, store, { config: changed }))).toBe(true);
    });

    it('logs warnings of unchanged entries again in incremental builds', async () => {
        cms.publish('2026-12-03T10:30:00Z', (list) => list.map((entry) =>
            entry.id === ids.post ? { ...entry, content: { ...(entry.content as object), author: '01JDEMOMISSING00000000000000' } } : entry,
        ));
        await build(cms, store);
        const first = store.warnings.filter((warning) => warning.includes('01JDEMOMISSING'));
        expect(first.length).toBe(1);

        cms.publish('2026-12-03T11:00:00Z', (list) => setHeadline(list, 'Neu'));
        await build(cms, store);

        expect(store.warnings.filter((warning) => warning.includes('01JDEMOMISSING'))).toEqual(first);
    });
});
