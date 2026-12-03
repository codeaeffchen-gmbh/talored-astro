import {
    TaloredApiError,
    TaloredClient,
    type ApiEntry,
    type ApiGlobal,
    type ApiRedirect,
    type ApiSpace,
} from '../api/client.js';

export interface Pin {
    release: number | null;
    revision: number | null;
}

export interface SnapshotOptions {
    apiUrl: string;
    token: string;
    /** Pin to a release (production builds). */
    release?: number;
    /** Pin to a space revision (drafts; preview tokens only). */
    revision?: number;
    fetch?: typeof fetch;
}

/** One consistent content state of a space: what every collection of a build reads. */
export interface Snapshot {
    space: ApiSpace;
    pin: Pin;
    entries: ApiEntry[];
    globals: ApiGlobal[];
    /** When the pinned state last changed (API `meta.changedAt`); null if unknown. */
    changedAt: string | null;
    /** Problems that concern the whole build (e.g. nothing published yet). */
    warnings: string[];
}

/**
 * What changed in a pinned state since an earlier one (incremental sync): the
 * entries that changed at or after `since`, all globals (always few), and the
 * number of entries in the whole state, to notice removed entries.
 */
export interface Delta {
    space: ApiSpace;
    pin: Pin;
    changed: ApiEntry[];
    total: number;
    globals: ApiGlobal[];
    changedAt: string | null;
}

const PER_PAGE = 100;

/**
 * Which content state to build:
 * - an explicit release or revision (CI passes `content_version`),
 * - otherwise a preview token builds the current revision (drafts),
 * - any other token the current release (nothing if nothing was published).
 */
export function resolvePin(
    space: ApiSpace,
    explicit: { release?: number; revision?: number },
): Pin {
    if (explicit.release !== undefined && explicit.revision !== undefined) {
        throw new Error('Set either TALORED_RELEASE or TALORED_REVISION, not both.');
    }

    if (explicit.release !== undefined) return { release: explicit.release, revision: null };
    if (explicit.revision !== undefined) return { release: null, revision: explicit.revision };

    if (space.token.scope === 'preview' && space.revision !== null && space.revision > 0) {
        return { release: null, revision: space.revision };
    }

    return { release: space.release?.number ?? null, revision: null };
}

export async function fetchSpace(options: SnapshotOptions): Promise<ApiSpace> {
    const { body } = await new TaloredClient(options).get<{ data: ApiSpace }>('/space');

    return body.data;
}

type EntriesPage = { data: ApiEntry[]; meta: { lastPage: number; total: number; changedAt?: string | null } };

async function fetchAllEntries(
    client: TaloredClient,
    query: Record<string, string | number | null | undefined>,
): Promise<{ entries: ApiEntry[]; changedAt: string | null }> {
    const entries: ApiEntry[] = [];
    let changedAt: string | null = null;

    for (let page = 1; ; page++) {
        const { body } = await client.get<EntriesPage>('/entries', { ...query, page, perPage: PER_PAGE });

        entries.push(...body.data);
        changedAt = body.meta.changedAt ?? null;

        if (page >= body.meta.lastPage || body.data.length === 0) break;
    }

    return { entries, changedAt };
}

export async function fetchSnapshot(options: SnapshotOptions): Promise<Snapshot> {
    const client = new TaloredClient(options);
    const space = await fetchSpace(options);
    const pin = resolvePin(space, options);
    const warnings: string[] = [];

    if (space.token.scope === 'management') {
        throw new Error(
            'TALORED_TOKEN is a management token. Builds need a delivery token (published content) or a preview token (drafts).',
        );
    }

    if (pin.release === null && pin.revision === null) {
        warnings.push(
            `Nothing has been published in space "${space.name}" yet, so all Talored collections are empty. Publish a release, or build with a preview token to see drafts.`,
        );

        return { space, pin, entries: [], globals: [], changedAt: null, warnings };
    }

    const query = { release: pin.release, revision: pin.revision };
    const { entries, changedAt } = await fetchAllEntries(client, query);
    const { body: globalsBody } = await client.get<{ data: ApiGlobal[] }>('/globals', query);

    return { space, pin, entries, globals: globalsBody.data, changedAt, warnings };
}

/**
 * Entries of `pin` that changed at or after `since` (`updated_since`), all globals,
 * and the total number of entries in the state.
 */
export async function fetchDelta(options: SnapshotOptions, pin: Pin, since: string): Promise<Delta> {
    const client = new TaloredClient(options);
    const space = await getSpace(options);
    const query = { release: pin.release, revision: pin.revision };

    const { entries: changed, changedAt } = await fetchAllEntries(client, { ...query, updated_since: since });
    const { body: count } = await client.get<EntriesPage>('/entries', { ...query, page: 1, perPage: 1 });
    const { body: globalsBody } = await client.get<{ data: ApiGlobal[] }>('/globals', query);

    return { space, pin, changed, total: count.meta.total, globals: globalsBody.data, changedAt };
}

/**
 * Redirects of a pinned state (`GET /v1/redirects`), already resolved by the CMS.
 * Null when the CMS is older and has no redirects endpoint (404).
 */
export async function fetchRedirects(options: SnapshotOptions, pin: Pin): Promise<ApiRedirect[] | null> {
    if (pin.release === null && pin.revision === null) return [];

    try {
        const { body } = await new TaloredClient(options).get<{ data: ApiRedirect[] }>('/redirects', {
            release: pin.release,
            revision: pin.revision,
        });

        return body.data;
    } catch (error) {
        if (error instanceof TaloredApiError && error.status === 404 && !String((error.body as { message?: unknown })?.message ?? '').includes('Release')) {
            return null;
        }

        throw error;
    }
}

const cache = new Map<string, { promise: Promise<unknown>; expires: number }>();

/** How long one snapshot is shared. Long enough for every collection of a build, short enough for `astro dev`. */
export const SNAPSHOT_TTL_MS = 30_000;

function memoise<T>(parts: unknown[], load: () => Promise<T>, now = Date.now()): Promise<T> {
    const key = JSON.stringify(parts);
    const cached = cache.get(key);

    if (cached && cached.expires > now) return cached.promise as Promise<T>;

    const promise = load();
    cache.set(key, { promise, expires: now + SNAPSHOT_TTL_MS });
    promise.catch(() => cache.delete(key));

    return promise;
}

function optionsKey(options: SnapshotOptions): unknown[] {
    return [options.apiUrl, options.token, options.release ?? null, options.revision ?? null];
}

/**
 * Memoised fetchSnapshot(): all collections of one build share one request set,
 * so they all see the same content state.
 */
export function getSnapshot(options: SnapshotOptions, now = Date.now()): Promise<Snapshot> {
    return memoise(['snapshot', ...optionsKey(options)], () => fetchSnapshot(options), now);
}

/** Memoised fetchDelta(): collections that synced the same earlier state share it. */
export function getDelta(options: SnapshotOptions, pin: Pin, since: string, now = Date.now()): Promise<Delta> {
    return memoise(['delta', ...optionsKey(options), pin.release, pin.revision, since], () => fetchDelta(options, pin, since), now);
}

/** Memoised `GET /v1/space`. */
export function getSpace(options: SnapshotOptions, now = Date.now()): Promise<ApiSpace> {
    return memoise(['space', options.apiUrl, options.token], () => fetchSpace(options), now);
}

export function clearSnapshotCache(): void {
    cache.clear();
}
