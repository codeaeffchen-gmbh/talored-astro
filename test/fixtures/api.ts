import type { ApiAsset, ApiEntry, ApiGlobal, ApiSpace } from '../../src/api/client.js';

export const ids = {
    home: '01JDEMOHOME00000000000000000',
    about: '01JDEMOABOUT0000000000000000',
    post: '01JDEMOPOST00000000000000000',
    ada: '01JDEMOADA000000000000000000',
    draftOnly: '01JDEMODRAFT0000000000000000',
    asset: '01JDEMOASSET000000000000000',
};

export function assets(): ApiAsset[] {
    return [
        {
            id: ids.asset,
            filename: 'brot.jpg',
            mimeType: 'image/jpeg',
            size: 12345,
            width: 1600,
            height: 900,
            alt: 'Ein Brot',
            focalPoint: { x: 0.5, y: 0.25 },
            hash: 'a'.repeat(64),
            url: 'https://cms.example.test/files/01jdemoasset000000000000000/brot.jpg?signature=abc',
            published: true,
            updatedAt: '2026-12-02T10:00:00Z',
        },
    ];
}

export function space(overrides: Partial<ApiSpace> = {}): ApiSpace {
    return {
        id: '01JDEMOSPACE0000000000000000',
        name: 'Bakery Website',
        siteUrl: 'https://bakery.example.test',
        missingTranslations: 'notFound',
        hosting: 'apache',
        defaultLocale: 'de',
        locales: ['de'],
        release: { number: 3, publishedAt: '2026-12-02T10:00:00Z' },
        revision: null,
        schemaVersion: 1,
        token: { scope: 'delivery' },
        forms: { delivery: 'php', spamProtection: 'honeypot', recaptchaSiteKey: null, endpoint: 'https://cms.example.test/v1/forms' },
        ...overrides,
    };
}

const base = {
    locale: 'de',
    translationGroup: null,
    parent: null,
    version: 1,
    schemaVersion: 1,
    updatedAt: '2026-12-02T10:00:00Z',
    system: null,
    translations: [],
    fallbacks: [],
};

export function entries(): ApiEntry[] {
    return [
        {
            ...base,
            id: ids.home,
            type: 'page',
            title: 'Startseite',
            slug: '',
            url: '/',
            content: {
                body: [
                    {
                        _type: 'hero',
                        _key: 'h1',
                        headline: 'Frisch gebacken',
                        tagline: null,
                        image: '01JDEMOASSET000000000000000',
                        background: 'lavender',
                        buttonText: 'Über uns',
                        buttonLink: { type: 'entry', entry: ids.about, anchor: 'team' },
                    },
                    {
                        _type: 'richText',
                        _key: 'r1',
                        heading: null,
                        body: {
                            type: 'doc',
                            content: [
                                {
                                    type: 'paragraph',
                                    content: [
                                        { type: 'text', text: 'Lies den ' },
                                        { type: 'text', text: 'Blog', marks: [{ type: 'link', attrs: { entry: ids.post } }] },
                                    ],
                                },
                            ],
                        },
                    },
                ],
            },
        },
        {
            ...base,
            id: ids.about,
            type: 'page',
            title: 'Über uns',
            slug: 'ueber-uns',
            url: '/ueber-uns',
            content: { body: [] },
        },
        {
            ...base,
            id: ids.post,
            type: 'blogPost',
            title: 'Neues Brot',
            slug: 'neues-brot',
            url: '/blog/neues-brot',
            content: {
                date: '2026-11-30',
                excerpt: null,
                body: { type: 'doc', content: [] },
                author: ids.ada,
            },
        },
        {
            ...base,
            id: ids.ada,
            type: 'teamMember',
            title: 'Ada',
            slug: 'ada',
            url: null,
            content: { role: 'Bäckerin', bio: null },
        },
    ];
}

export function globals(): ApiGlobal[] {
    return [
        {
            id: '01JDEMOSETTINGS0000000000000',
            name: 'settings',
            locale: 'de',
            version: 1,
            schemaVersion: 1,
            updatedAt: '2026-12-02T10:00:00Z',
            content: {
                companyName: 'Bäckerei Demo',
                phone: null,
                address: null,
                openingHours: [{ _key: 'a', day: 'mon', from: '07:00', to: '18:00' }],
            },
        },
    ];
}

export interface MockCall {
    method: string;
    url: URL;
    body: unknown;
    authorization: string | null;
}

/** A fetch that answers from a route table: `GET /v1/space` → handler. */
export function mockFetch(
    routes: Record<string, (url: URL, body: unknown) => { status?: number; body: unknown }>,
): { fetch: typeof fetch; calls: MockCall[] } {
    const calls: MockCall[] = [];

    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(String(input));
        const method = init?.method ?? 'GET';
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        const headers = new Headers(init?.headers);

        calls.push({ method, url, body, authorization: headers.get('authorization') });

        const handler = routes[`${method} ${url.pathname}`];

        if (!handler) return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });

        const result = handler(url, body);

        return new Response(JSON.stringify(result.body), {
            status: result.status ?? 200,
            headers: { 'Content-Type': 'application/json' },
        });
    }) as typeof fetch;

    return { fetch: fetchImpl, calls };
}

/** Routes of a small Delivery API serving the fixtures above. */
export function deliveryRoutes(spaceOverrides: Partial<ApiSpace> = {}, perPage = 100) {
    const all = entries();

    return {
        'GET /v1/space': () => ({ body: { data: space(spaceOverrides) } }),
        'GET /v1/entries': (url: URL) => {
            const page = Number(url.searchParams.get('page') ?? 1);
            const size = Math.min(perPage, Number(url.searchParams.get('perPage') ?? 100));
            const lastPage = Math.max(1, Math.ceil(all.length / size));

            return {
                body: {
                    data: all.slice((page - 1) * size, page * size),
                    meta: {
                        release: url.searchParams.has('release') ? Number(url.searchParams.get('release')) : null,
                        revision: url.searchParams.has('revision') ? Number(url.searchParams.get('revision')) : null,
                        page,
                        perPage: size,
                        total: all.length,
                        lastPage,
                    },
                },
            };
        },
        'GET /v1/assets': (url: URL) => {
            const wanted = (url.searchParams.get('ids') ?? '').split(',');
            const data = assets().filter((asset) => wanted.includes(asset.id));

            return { body: { data, meta: { page: 1, perPage: 100, total: data.length, lastPage: 1 } } };
        },
        'GET /v1/globals': (url: URL) => ({
            body: {
                data: globals(),
                meta: {
                    release: url.searchParams.has('release') ? Number(url.searchParams.get('release')) : null,
                    revision: url.searchParams.has('revision') ? Number(url.searchParams.get('revision')) : null,
                },
            },
        }),
    };
}
