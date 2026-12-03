import { beforeEach, describe, expect, it } from 'vitest';
import { clearSnapshotCache, fetchSnapshot, getSnapshot, resolvePin } from '../src/loader/snapshot.js';
import { deliveryRoutes, mockFetch, space } from './fixtures/api.js';

const options = { apiUrl: 'https://cms.test/v1/', token: 'secret' };

beforeEach(() => clearSnapshotCache());

describe('resolvePin', () => {
    it('prefers an explicit release or revision', () => {
        expect(resolvePin(space(), { release: 2 })).toEqual({ release: 2, revision: null });
        expect(resolvePin(space(), { revision: 9 })).toEqual({ release: null, revision: 9 });
        expect(() => resolvePin(space(), { release: 1, revision: 1 })).toThrow(/not both/);
    });

    it('builds drafts with a preview token and the current release otherwise', () => {
        expect(resolvePin(space({ token: { scope: 'preview' }, revision: 42 }), {})).toEqual({ release: null, revision: 42 });
        expect(resolvePin(space(), {})).toEqual({ release: 3, revision: null });
        expect(resolvePin(space({ release: null }), {})).toEqual({ release: null, revision: null });
        expect(resolvePin(space({ token: { scope: 'preview' }, revision: 0, release: null }), {})).toEqual({ release: null, revision: null });
    });
});

describe('fetchSnapshot', () => {
    it('fetches all pages pinned to the current release, with the token', async () => {
        const { fetch, calls } = mockFetch(deliveryRoutes({}, 3));
        const snapshot = await fetchSnapshot({ ...options, fetch });

        expect(snapshot.entries).toHaveLength(4);
        expect(snapshot.globals).toHaveLength(1);
        expect(snapshot.pin).toEqual({ release: 3, revision: null });
        expect(calls.map((call) => `${call.url.pathname}${call.url.search}`)).toEqual([
            '/v1/space',
            '/v1/entries?release=3&page=1&perPage=100',
            '/v1/entries?release=3&page=2&perPage=100',
            '/v1/globals?release=3',
        ]);
        expect(calls.every((call) => call.authorization === 'Bearer secret')).toBe(true);
    });

    it('pins preview tokens to the current revision', async () => {
        const { fetch, calls } = mockFetch(deliveryRoutes({ token: { scope: 'preview' }, revision: 145 }));

        await fetchSnapshot({ ...options, fetch });

        expect(calls[1]!.url.search).toBe('?revision=145&page=1&perPage=100');
    });

    it('returns empty collections with a warning before the first release', async () => {
        const { fetch, calls } = mockFetch(deliveryRoutes({ release: null }));
        const snapshot = await fetchSnapshot({ ...options, fetch });

        expect(snapshot.entries).toEqual([]);
        expect(snapshot.warnings[0]).toMatch(/Nothing has been published/);
        expect(calls).toHaveLength(1);
    });

    it('refuses management tokens and explains HTTP errors', async () => {
        await expect(fetchSnapshot({ ...options, fetch: mockFetch(deliveryRoutes({ token: { scope: 'management' } })).fetch })).rejects.toThrow(
            /management token/,
        );
        await expect(
            fetchSnapshot({ ...options, fetch: mockFetch({ 'GET /v1/space': () => ({ status: 401, body: { message: 'Unauthenticated.' } }) }).fetch }),
        ).rejects.toThrow(/rejected the token \(401/);
    });

    it('explains TLS errors with the mkcert hint', async () => {
        const fetch = (async () => {
            throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' } });
        }) as typeof globalThis.fetch;

        await expect(fetchSnapshot({ ...options, fetch })).rejects.toThrow(/NODE_EXTRA_CA_CERTS="\$\(mkcert -CAROOT\)\/rootCA.pem"/);
    });
});

describe('getSnapshot', () => {
    it('shares one snapshot between collections and refetches after the TTL', async () => {
        const { fetch, calls } = mockFetch(deliveryRoutes());

        const [a, b] = await Promise.all([getSnapshot({ ...options, fetch }, 1000), getSnapshot({ ...options, fetch }, 1001)]);
        expect(a).toBe(b);
        expect(calls.filter((call) => call.url.pathname === '/v1/space')).toHaveLength(1);

        const c = await getSnapshot({ ...options, fetch }, 1000 + 60_000);
        expect(c).not.toBe(a);
    });
});
