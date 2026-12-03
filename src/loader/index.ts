import { fileURLToPath } from 'node:url';
import type { Loader, LoaderContext } from 'astro/loaders';
import type { z } from 'astro/zod';
import { readEnv, parsePinNumber } from '../env.js';
import { collectBlocks, toSchemaJson } from '../schema/json.js';
import type { InferEntry, InferGlobal } from '../schema/infer.js';
import type {
    BlockDefinition,
    ContentTypeDefinition,
    GlobalDefinition,
    TaloredConfig,
} from '../schema/types.js';
import { resolveFields, type IndexedEntry } from './resolve.js';
import type { ApiEntry, ApiGlobal, ApiSpace } from '../api/client.js';
import type { SnapshotOptions } from './snapshot.js';
import {
    configDigest,
    indexEntries,
    indexMap,
    planSync,
    readSyncState,
    writeSyncState,
    type SyncPlan,
    type SyncState,
} from './sync.js';
import { entrySchema, globalSchema } from './zod.js';
import { collectAssetIds, fetchAssets } from './assets.js';
import { contentFields, pageTypesOf } from '../schema/seo.js';
import { formManifestEntry, writeFormsManifest, type FormManifestEntry } from '../forms/manifest.js';
import { manifestEntry, writeManifest, type ManifestEntry } from './manifest.js';

export { getSnapshot, getSpace, fetchSnapshot, fetchDelta, fetchRedirects, resolvePin, clearSnapshotCache } from './snapshot.js';
export type { Snapshot, SnapshotOptions, Pin, Delta } from './snapshot.js';
export { planSync, readSyncState, SYNC_META_KEY } from './sync.js';
export type { SyncPlan, SyncState } from './sync.js';
export { resolveFields, withBase } from './resolve.js';
export { collectAssetIds, fetchAssets, clearAssetCache } from './assets.js';
export type { ResolveContext, IndexedEntry } from './resolve.js';
export { TaloredApiError } from '../api/client.js';
export { readManifest, manifestDir } from './manifest.js';
export { readFormsManifest, formsManifestDir } from '../forms/manifest.js';
export type { FormManifestEntry } from '../forms/manifest.js';
export type { ManifestEntry } from './manifest.js';

export interface LoaderOptions {
    /** Default: TALORED_API_URL */
    apiUrl?: string;
    /** Delivery or preview token. Default: TALORED_TOKEN */
    token?: string;
    /** Default: TALORED_RELEASE */
    release?: number;
    /** Default: TALORED_REVISION (preview tokens only) */
    revision?: number;
    /**
     * Fetch only what changed since the last build (`updated_since`), using what
     * Astro's data store kept from it (e.g. a cached `.astro/data-store.json` in CI).
     * Default: true; `TALORED_FULL_SYNC=1` turns it off.
     */
    incremental?: boolean;
    fetch?: typeof fetch;
}

/** What `defineCollection()` from `astro:content` returns for a Content Layer loader. */
type Collection<S> = { type: 'content_layer'; loader: Loader; schema: S };

/** One Astro collection per content type (entry ID) and per global (locale as ID). */
export type TaloredCollections<C extends TaloredConfig> = {
    [T in C['contentTypes'][number] as T['name']]: Collection<z.ZodType<InferEntry<T>>>;
} & {
    [G in NonNullable<C['globals']>[number] as G['name']]: Collection<
        z.ZodType<InferGlobal<G>>
    >;
};

/**
 * Content Layer collections for every content type and global of the config.
 *
 * ```ts
 * // src/content.config.ts
 * import { taloredCollections } from '@talored/astro/loader';
 * import config from '../talored.config';
 *
 * export const collections = taloredCollections(config);
 * ```
 */
export function taloredCollections<const C extends TaloredConfig>(
    config: C,
    options: LoaderOptions = {},
): TaloredCollections<C> {
    const blocks = new Map(collectBlocks(config).map((block) => [block.name, block]));
    const collections: Record<string, Collection<unknown>> = {};
    const digest = configDigest(toSchemaJson(config));
    const pageTypes = pageTypesOf(config);

    for (const type of config.contentTypes) {
        collections[type.name] = {
            type: 'content_layer',
            loader: contentTypeLoader(type, blocks, options, digest, pageTypes),
            schema: entrySchema(type, blocks, pageTypes),
        };
    }

    for (const global of config.globals ?? []) {
        if (collections[global.name]) {
            throw new Error(`"${global.name}" is used for a content type and a global; names must be unique.`);
        }

        collections[global.name] = {
            type: 'content_layer',
            loader: globalLoader(global, blocks, options, digest),
            schema: globalSchema(global, blocks),
        };
    }

    return collections as TaloredCollections<C>;
}

function snapshotOptions(options: LoaderOptions, context: LoaderContext): SnapshotOptions {
    const env = readEnv(fileURLToPath(context.config.root));
    const apiUrl = options.apiUrl ?? env.TALORED_API_URL;
    const token = options.token ?? env.TALORED_TOKEN;

    if (!apiUrl) {
        throw new Error('TALORED_API_URL is not set (base URL of the CMS, e.g. https://talored.ddev.site). Add it to .env.');
    }

    if (!token) {
        throw new Error('TALORED_TOKEN is not set (a delivery or preview token of the space). Add it to .env.');
    }

    return {
        apiUrl,
        token,
        release: options.release ?? parsePinNumber('TALORED_RELEASE', env.TALORED_RELEASE),
        revision: options.revision ?? parsePinNumber('TALORED_REVISION', env.TALORED_REVISION),
        fetch: options.fetch,
    };
}

const reported = new WeakSet<object>();

function pinLabel(pin: { release: number | null; revision: number | null }): string {
    return pin.revision !== null ? `revision ${pin.revision} (drafts)` : pin.release !== null ? `release ${pin.release}` : 'no release';
}

/** Logs what a build syncs, once per snapshot / delta (all collections share them). */
function report(plan: SyncPlan, context: LoaderContext): void {
    if (plan.mode === 'full') {
        const { snapshot } = plan;

        if (reported.has(snapshot)) return;
        reported.add(snapshot);

        context.logger.info(
            `Talored: space "${snapshot.space.name}", ${pinLabel(snapshot.pin)}: ${snapshot.entries.length} entries, ${snapshot.globals.length} globals.`,
        );

        for (const warning of snapshot.warnings) context.logger.warn(warning);
    } else if (plan.mode === 'delta') {
        const { delta } = plan;

        if (reported.has(delta)) return;
        reported.add(delta);

        context.logger.info(
            `Talored: space "${delta.space.name}", ${pinLabel(delta.pin)}: incremental sync, ${delta.changed.length} changed entries since ${pinLabel(plan.previous.pin)}.`,
        );
    }
}

async function plan(options: LoaderOptions, context: LoaderContext, digest: string): Promise<SyncPlan> {
    const snapshot = snapshotOptions(options, context);
    const env = readEnv(fileURLToPath(context.config.root));
    const incremental = options.incremental ?? !['1', 'true'].includes(env.TALORED_FULL_SYNC ?? '');
    const result = await planSync(snapshot, readSyncState(context.meta), digest, incremental);

    report(result, context);

    return result;
}

/** Collects resolver warnings per entry: logged now and kept for unchanged entries in later incremental builds. */
function warningCollector(context: LoaderContext, warnings: Record<string, string[]>) {
    return (id: string) => {
        delete warnings[id];

        return (message: string) => {
            context.logger.warn(message);
            (warnings[id] ??= []).push(message);
        };
    };
}

function nextState(plan: SyncPlan, warnings: Record<string, string[]>): SyncState {
    if (plan.mode === 'full') {
        const { snapshot, key } = plan;

        return { format: 1, key, pin: snapshot.pin, changedAt: snapshot.changedAt, index: indexEntries(snapshot.entries), warnings };
    }

    const pin = plan.mode === 'delta' ? plan.delta.pin : plan.previous.pin;
    const changedAt = plan.mode === 'delta' ? plan.delta.changedAt : plan.previous.changedAt;

    return { ...plan.previous, pin, changedAt, warnings };
}

function relog(context: LoaderContext, warnings: Record<string, string[]>, skip: Set<string>): void {
    for (const [id, messages] of Object.entries(warnings)) {
        if (!skip.has(id)) for (const message of messages) context.logger.warn(message);
    }
}

const indexes = new WeakMap<object, Map<string, IndexedEntry>>();

/** The URL index links are resolved against: the whole state, shared by all collections. */
function indexOf(plan: SyncPlan): Map<string, IndexedEntry> {
    const owner: object = plan.mode === 'full' ? plan.snapshot : plan.previous.index;
    let index = indexes.get(owner);

    if (!index) {
        index = plan.mode === 'full' ? indexMap(indexEntries(plan.snapshot.entries)) : indexMap(plan.previous.index);
        indexes.set(owner, index);
    }

    return index;
}

function contentTypeLoader(
    type: ContentTypeDefinition,
    blocks: Map<string, BlockDefinition>,
    options: LoaderOptions,
    digest: string,
    pageTypes: readonly string[] = [],
): Loader {
    return {
        name: '@talored/astro',
        load: async (context) => {
            const sync = await plan(options, context, digest);
            const index = indexOf(sync);
            const warnings: Record<string, string[]> = sync.mode === 'full' ? {} : { ...sync.previous.warnings };
            const warnFor = warningCollector(context, warnings);

            let entries: ApiEntry[] = [];

            if (sync.mode === 'full') {
                context.store.clear();
                entries = sync.snapshot.entries;
            } else if (sync.mode === 'delta') {
                entries = sync.delta.changed;
            }

            const fields = contentFields(type, pageTypes);
            const mine = entries.filter((item) => item.type === type.name);
            const ids = new Set<string>();

            for (const entry of mine) collectAssetIds(fields, entry.content, blocks, ids);

            const assets = ids.size > 0 ? await fetchAssets(snapshotOptions(options, context), ids) : new Map();

            for (const entry of mine) {
                const warn = warnFor(entry.id);

                // A page whose parent is not part of this state (e.g. a draft under a deleted page) has no URL.
                if (type.routable && entry.url === null) {
                    warn(`${type.name} "${entry.title}" (${entry.id}) has no URL in this build (its parent page is not part of it); skipped.`);
                    context.store.delete?.(entry.id);
                    continue;
                }

                const content = resolveFields(fields, entry.content, {
                    index,
                    blocks,
                    assets,
                    base: context.config.base,
                    label: `${type.name} "${entry.title}" (${entry.id})`,
                    warn,
                });
                const raw = withEntryDefaults(entry, content);
                const data = await context.parseData({ id: entry.id, data: raw });

                context.store.set({ id: entry.id, data, digest: context.generateDigest(raw) });
            }

            if (sync.mode !== 'full') relog(context, warnings, new Set(mine.map((entry) => entry.id)));

            if (type.routable) storeManifest(context, type.name);
            if (type.form) storeFormsManifest(context, type.name);

            writeSyncState(context.meta, nextState(sync, warnings));
        },
    };
}

function globalLoader(
    global: GlobalDefinition,
    blocks: Map<string, BlockDefinition>,
    options: LoaderOptions,
    digest: string,
): Loader {
    return {
        name: '@talored/astro',
        load: async (context) => {
            const sync = await plan(options, context, digest);

            if (sync.mode === 'unchanged') {
                relog(context, sync.previous.warnings, new Set());
                writeSyncState(context.meta, nextState(sync, sync.previous.warnings));

                return;
            }

            // Globals are few: always all of them (no updated_since).
            const all: ApiGlobal[] = sync.mode === 'full' ? sync.snapshot.globals : sync.delta.globals;
            const index = indexOf(sync);
            const warnings: Record<string, string[]> = {};
            const warnFor = warningCollector(context, warnings);

            const space = sync.mode === 'full' ? sync.snapshot.space : sync.delta.space;

            context.store.clear();

            const mine = all.filter((candidate) => candidate.name === global.name);
            const ids = new Set<string>();

            for (const item of mine) collectAssetIds(global.fields, item.content, blocks, ids);

            const assets = ids.size > 0 ? await fetchAssets(snapshotOptions(options, context), ids) : new Map();

            for (const item of withGlobalFallbacks(mine, space)) {
                const content = resolveFields(global.fields, item.global.content, {
                    index,
                    blocks,
                    assets,
                    base: context.config.base,
                    label: `global ${global.name} (${item.id})`,
                    warn: warnFor(item.id),
                });
                const raw = { ...item.global, fallback: item.id !== item.global.locale, content };
                const data = await context.parseData({ id: item.id, data: raw });

                context.store.set({ id: item.id, data, digest: context.generateDigest(raw) });
            }

            writeSyncState(context.meta, nextState(sync, warnings));
        },
    };
}


/**
 * Fields newer CMS versions send (M4: system pages, translations, fallbacks);
 * an older CMS leaves them out, so they get their empty values here.
 */
function withEntryDefaults(entry: ApiEntry, content: Record<string, unknown>): Record<string, unknown> {
    const partial = entry as Partial<ApiEntry>;

    return {
        ...entry,
        parent: partial.parent ?? null,
        system: partial.system ?? null,
        translations: partial.translations ?? [],
        fallbacks: partial.fallbacks ?? [],
        content,
    };
}

/**
 * Globals by collection ID (locale). With `missingTranslations: defaultLocale`,
 * every enabled locale without its own global gets the default locale's
 * (`fallback: true`; `locale` stays the language of the content).
 */
export function withGlobalFallbacks(
    globals: ApiGlobal[],
    space: Pick<ApiSpace, 'defaultLocale' | 'locales'> & { missingTranslations?: ApiSpace['missingTranslations'] },
): { id: string; global: ApiGlobal }[] {
    const result = globals.map((global) => ({ id: global.locale, global }));

    if (space.missingTranslations !== 'defaultLocale') return result;

    const fallback = globals.find((global) => global.locale === space.defaultLocale);

    if (!fallback) return result;

    for (const locale of space.locales) {
        if (!globals.some((global) => global.locale === locale)) result.push({ id: locale, global: fallback });
    }

    return result;
}

/** Writes what the build output (sitemap, 404 pages) needs about this collection's pages. */
function storeManifest(context: LoaderContext, collection: string): void {
    const store = context.store as Partial<Pick<LoaderContext['store'], 'values'>>;
    const cacheDir = (context.config as { cacheDir?: URL } | undefined)?.cacheDir;

    if (typeof store.values !== 'function' || !cacheDir) return;

    const pages: ManifestEntry[] = [];

    for (const item of store.values()) {
        const page = manifestEntry(item.data as Record<string, unknown>);

        if (page) pages.push(page);
    }

    writeManifest(fileURLToPath(cacheDir), collection, pages);
}

/** The forms of this build for the PHP handler (dist/_forms/forms.php, written by the integration). */
function storeFormsManifest(context: LoaderContext, collection: string): void {
    const store = context.store as Partial<Pick<LoaderContext['store'], 'values'>>;
    const cacheDir = (context.config as { cacheDir?: URL } | undefined)?.cacheDir;

    if (typeof store.values !== 'function' || !cacheDir) return;

    const forms: FormManifestEntry[] = [];

    for (const item of store.values()) {
        const form = formManifestEntry(item.data as Record<string, unknown>);

        if (form) forms.push(form);
    }

    writeFormsManifest(fileURLToPath(cacheDir), collection, forms);
}
