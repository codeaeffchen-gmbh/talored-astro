import { TaloredClient, normalizeApiUrl, type ApiAsset } from '../api/client.js';
import type { BlockDefinition, Fields } from '../schema/types.js';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Asset IDs in API content (raw IDs): `asset` fields and rich text `image`
 * nodes, found along the local schema.
 */
export function collectAssetIds(
    fields: Fields,
    value: unknown,
    blocks: Map<string, BlockDefinition>,
    ids: Set<string> = new Set(),
): Set<string> {
    const source = isObject(value) ? value : {};

    for (const [name, field] of Object.entries(fields)) {
        const current = source[name];

        switch (field.type) {
            case 'asset':
                if (typeof current === 'string' && current !== '') ids.add(current);
                break;
            case 'richtext':
                collectRichText(current, ids);
                break;
            case 'group':
                collectAssetIds(field.fields, current, blocks, ids);
                break;
            case 'list':
                for (const item of Array.isArray(current) ? current : []) collectAssetIds(field.fields, item, blocks, ids);
                break;
            case 'blocks':
                for (const item of Array.isArray(current) ? current : []) {
                    const block = isObject(item) && typeof item._type === 'string' ? blocks.get(item._type) : undefined;

                    if (block) collectAssetIds(block.fields, item, blocks, ids);
                }
                break;
        }
    }

    return ids;
}

function collectRichText(node: unknown, ids: Set<string>, depth = 0): void {
    if (!isObject(node) || depth > 32) return;

    if (node.type === 'image' && isObject(node.attrs) && typeof node.attrs.asset === 'string') {
        ids.add(node.attrs.asset);
    }

    for (const child of Array.isArray(node.content) ? node.content : []) collectRichText(child, ids, depth + 1);
}

const BATCH = 100;

/** Fetched assets per CMS + token, shared by all collections of a build. */
const caches = new Map<string, Map<string, Promise<ApiAsset | null>>>();

export function clearAssetCache(): void {
    caches.clear();
}

/**
 * Metadata and file URLs of these assets (`GET /v1/assets?ids=`), batched and
 * cached for the build. Assets the token may not see (e.g. used only by drafts
 * in a delivery build) are missing from the result.
 */
export async function fetchAssets(
    options: { apiUrl: string; token: string; fetch?: typeof fetch },
    ids: Iterable<string>,
): Promise<Map<string, ApiAsset>> {
    const key = `${normalizeApiUrl(options.apiUrl)}|${options.token}`;
    let cache = caches.get(key);

    if (!cache) {
        cache = new Map();
        caches.set(key, cache);
    }

    const missing = [...new Set(ids)].filter((id) => !cache.has(id));
    const client = new TaloredClient(options);

    for (let i = 0; i < missing.length; i += BATCH) {
        const batch = missing.slice(i, i + BATCH);
        const request = client
            .get<{ data: ApiAsset[] }>('/assets', { ids: batch.join(','), perPage: BATCH })
            .then(({ body }) => new Map(body.data.map((asset) => [asset.id, asset])));

        for (const id of batch) {
            cache.set(id, request.then((found) => found.get(id) ?? null));
        }
    }

    const result = new Map<string, ApiAsset>();

    for (const id of new Set(ids)) {
        const asset = await cache.get(id);

        if (asset) result.set(id, asset);
    }

    return result;
}
