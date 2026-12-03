import { createHash } from 'node:crypto';
import type { ApiEntry } from '../api/client.js';
import { normalizeApiUrl } from '../api/client.js';
import type { IndexedEntry } from './resolve.js';
import {
    getDelta,
    getSnapshot,
    getSpace,
    resolvePin,
    type Delta,
    type Pin,
    type Snapshot,
    type SnapshotOptions,
} from './snapshot.js';

/** Key in a collection's meta store (persisted with Astro's data store, e.g. `.astro/data-store.json`). */
export const SYNC_META_KEY = 'talored:sync';

const SYNC_FORMAT = 1;

/** Astro's per-collection meta store (`LoaderContext['meta']`). */
export interface MetaStore {
    get(key: string): string | undefined;
    set(key: string, value: string): void;
}

/**
 * What a collection remembers about its last sync, to fetch only what changed
 * next time (`updated_since`). `index` covers all entries of the state (links
 * resolve across collections); `warnings` are re-logged for unchanged entries.
 */
export interface SyncState {
    format: typeof SYNC_FORMAT;
    key: string;
    pin: Pin;
    changedAt: string | null;
    index: Record<string, [type: string, url: string | null, title: string]>;
    warnings: Record<string, string[]>;
}

export type SyncPlan =
    | { mode: 'full'; snapshot: Snapshot; key: string }
    | { mode: 'unchanged'; previous: SyncState }
    | { mode: 'delta'; delta: Delta; previous: SyncState };

export function readSyncState(meta: MetaStore): SyncState | null {
    try {
        const state = JSON.parse(meta.get(SYNC_META_KEY) ?? 'null') as SyncState | null;

        return state?.format === SYNC_FORMAT ? state : null;
    } catch {
        return null;
    }
}

export function writeSyncState(meta: MetaStore, state: SyncState): void {
    meta.set(SYNC_META_KEY, JSON.stringify(state));
}

/** sha256 of the site's schema JSON: any schema change locally means a full sync. */
export function configDigest(schemaJson: unknown): string {
    return createHash('sha256').update(JSON.stringify(schemaJson)).digest('hex');
}

export function indexEntries(entries: ApiEntry[]): SyncState['index'] {
    return Object.fromEntries(entries.map((entry) => [entry.id, [entry.type, entry.url, entry.title]]));
}

export function indexMap(index: SyncState['index']): Map<string, IndexedEntry> {
    return new Map(Object.entries(index).map(([id, [type, url, title]]) => [id, { type, url, title }]));
}

/**
 * Decide how a collection syncs:
 *
 * - `unchanged`: same state as last time (same release / revision, schema, config) → keep the store.
 * - `delta`: a later state of the same kind; only changed entries are fetched and stored.
 *   Only if no entry was added or removed and no URL, title or type changed: otherwise links
 *   in unchanged entries could resolve differently, so everything is fetched again.
 * - `full`: everything else (first build, schema/config change, other token, older pin, …).
 */
export async function planSync(
    options: SnapshotOptions,
    previous: SyncState | null,
    digest: string,
    incremental: boolean,
): Promise<SyncPlan> {
    const space = await getSpace(options);
    const key = createHash('sha256')
        .update(JSON.stringify([SYNC_FORMAT, normalizeApiUrl(options.apiUrl), space.id, space.token.scope, space.schemaVersion, digest]))
        .digest('hex');
    const full = async (): Promise<SyncPlan> => ({ mode: 'full', snapshot: await getSnapshot(options), key });

    if (!incremental || previous === null || previous.key !== key || previous.changedAt === null) {
        return full();
    }

    const pin = resolvePin(space, options);
    const comparable =
        (pin.release !== null && previous.pin.release !== null) ||
        (pin.revision !== null && previous.pin.revision !== null);

    if (!comparable) return full();

    const current = (pin.release ?? pin.revision) as number;
    const before = (previous.pin.release ?? previous.pin.revision) as number;

    if (current < before) return full();
    if (current === before) return { mode: 'unchanged', previous };

    const delta = await getDelta(options, pin, previous.changedAt);

    return canApply(previous, delta) ? { mode: 'delta', delta, previous } : full();
}

function canApply(previous: SyncState, delta: Delta): boolean {
    if (delta.changedAt === null || delta.total !== Object.keys(previous.index).length) return false;

    return delta.changed.every((entry) => {
        const known = previous.index[entry.id];

        return known !== undefined && known[0] === entry.type && known[1] === entry.url && known[2] === entry.title;
    });
}
