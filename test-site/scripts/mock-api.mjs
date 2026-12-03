/**
 * A tiny stand-in for the Talored Delivery API (shapes from openapi/v1.yaml), so the
 * site can be built without the CMS. Tokens:
 *   mock-delivery  → release 2 (published content)
 *   mock-preview   → revision 9 (drafts: one more page, changed headline)
 *
 *   node scripts/mock-api.mjs [port]
 */
import { createServer } from 'node:http';

const ids = {
    home: '01JMOCKHOME0000000000000000',
    about: '01JMOCKABOUT000000000000000',
    draft: '01JMOCKDRAFT000000000000000',
    post: '01JMOCKPOST0000000000000000',
    ada: '01JMOCKADA00000000000000000',
};
const at = '2026-12-02T10:00:00Z';
const base = { locale: 'de', translationGroup: null, parent: null, schemaVersion: 1, updatedAt: at };
const doc = (...content) => ({ type: 'doc', content });
const p = (...content) => ({ type: 'paragraph', content });
const t = (text, marks) => (marks ? { type: 'text', text, marks } : { type: 'text', text });

function entries(drafts) {
    const list = [
        {
            ...base,
            id: ids.home,
            type: 'page',
            title: 'Startseite',
            slug: '',
            url: '/',
            version: drafts ? 3 : 2,
            content: {
                body: [
                    {
                        _type: 'hero',
                        _key: 'hero1',
                        headline: drafts ? 'Frisch gebacken (Entwurf)' : 'Frisch gebacken',
                        tagline: 'Jeden Morgen ab 6 Uhr.',
                        image: '01JMOCKASSET000000000000000',
                        background: 'peach',
                        buttonText: 'Über uns',
                        buttonLink: { type: 'entry', entry: ids.about, anchor: 'team' },
                    },
                    {
                        _type: 'richText',
                        _key: 'text1',
                        heading: 'Unser Brot',
                        body: doc(
                            p(t('Sauerteig, '), t('48 Stunden', [{ type: 'bold' }]), t(' Ruhezeit. Mehr im '), t('Blog', [{ type: 'link', attrs: { entry: ids.post } }]), t('.')),
                            { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Roggen'))] }, { type: 'listItem', content: [p(t('Dinkel', [{ type: 'italic' }]))] }] },
                        ),
                    },
                    {
                        _type: 'faq',
                        _key: 'faq1',
                        heading: 'Fragen',
                        items: [{ _key: 'q1', question: 'Habt ihr sonntags offen?', answer: doc(p(t('Ja, von 8 bis 11 Uhr.'))) }],
                    },
                ],
            },
        },
        { ...base, id: ids.about, type: 'page', title: 'Über uns', slug: 'ueber-uns', url: '/ueber-uns', version: 1, content: { body: [{ _type: 'hero', _key: 'h', headline: 'Seit 1921', tagline: null, image: null, background: 'lavender', buttonText: null, buttonLink: null }] } },
        {
            ...base,
            id: ids.post,
            type: 'blogPost',
            title: 'Neues Brot',
            slug: 'neues-brot',
            url: '/blog/neues-brot',
            version: 1,
            content: { date: '2026-11-30', excerpt: 'Ab Montag im Regal.', body: doc(p(t('Zurück zur '), t('Startseite', [{ type: 'link', attrs: { entry: ids.home } }]))), author: ids.ada },
        },
        { ...base, id: ids.ada, type: 'teamMember', title: 'Ada', slug: 'ada', url: null, version: 1, content: { role: 'Bäckermeisterin', bio: null } },
    ];

    if (drafts) {
        list.push({ ...base, id: ids.draft, type: 'page', title: 'Neu', slug: 'neu', url: '/neu', version: 1, content: { body: [{ _type: 'hero', _key: 'n', headline: 'Nur im Entwurf', tagline: null, image: null, background: 'lime', buttonText: null, buttonLink: null }] } });
    }

    return list.sort((a, b) => a.id.localeCompare(b.id));
}

const globals = [
    {
        id: '01JMOCKSETTINGS000000000000',
        name: 'settings',
        locale: 'de',
        version: 1,
        schemaVersion: 1,
        updatedAt: at,
        content: {
            companyName: 'Bäckerei Demo',
            phone: '+49 9261 1234',
            address: 'Marktplatz 1\n96317 Kronach',
            openingHours: [
                { _key: 'a', day: 'mon', from: '06:00', to: '18:00' },
                { _key: 'b', day: 'sun', from: '08:00', to: '11:00' },
            ],
        },
    },
];

const tokens = { 'mock-delivery': 'delivery', 'mock-preview': 'preview' };
const RELEASE = 2;
const REVISION = 9;

export function handle(request) {
    const url = new URL(request.url, 'http://mock');
    const scope = tokens[(request.headers.authorization ?? '').replace(/^Bearer /, '')];

    if (!scope) return [401, { message: 'Unauthenticated.' }];

    const release = url.searchParams.get('release');
    const revision = url.searchParams.get('revision');

    if (url.pathname === '/v1/space') {
        return [200, { data: { id: '01JMOCKSPACE000000000000000', name: 'Bakery Website (mock)', defaultLocale: 'de', locales: ['de'], release: { number: RELEASE, publishedAt: at }, revision: scope === 'preview' ? REVISION : null, schemaVersion: 1, token: { scope } } }];
    }

    if (revision !== null && scope !== 'preview') return [403, { message: 'Drafts need a preview token.' }];
    if (release !== null && Number(release) !== RELEASE) return [404, { message: 'Unknown release.' }];

    const pin = { release: revision === null ? RELEASE : null, revision: revision === null ? null : Number(revision) };
    const drafts = revision !== null;

    if (url.pathname === '/v1/entries') {
        const page = Number(url.searchParams.get('page') ?? 1);
        const perPage = Number(url.searchParams.get('perPage') ?? 100);
        const all = entries(drafts);

        return [200, { data: all.slice((page - 1) * perPage, page * perPage), meta: { ...pin, page, perPage, total: all.length, lastPage: Math.max(1, Math.ceil(all.length / perPage)) } }];
    }

    if (url.pathname === '/v1/globals') return [200, { data: globals, meta: pin }];

    if (url.pathname === '/v1/assets') {
        // An SVG: rendered as it is (no download / optimisation needed without the CMS).
        const origin = `http://${request.headers.host ?? '127.0.0.1'}`;
        const asset = {
            id: '01JMOCKASSET000000000000000',
            filename: 'brot.svg',
            mimeType: 'image/svg+xml',
            size: 120,
            width: 160,
            height: 90,
            alt: 'Ein Brot',
            focalPoint: null,
            hash: '0'.repeat(64),
            url: `${origin}/files/brot.svg`,
            published: true,
            updatedAt: at,
        };
        const data = (url.searchParams.get('ids') ?? '').split(',').includes(asset.id) ? [asset] : [];

        return [200, { data, meta: { page: 1, perPage: 100, total: data.length, lastPage: 1 } }];
    }

    return [404, { message: 'Not found.' }];
}

export function startMockApi(port = 0) {
    const server = createServer((request, response) => {
        const [status, body] = handle(request);
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(body));
    });

    return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const server = await startMockApi(Number(process.argv[2] ?? 4322));
    console.log(`Mock Talored API on http://127.0.0.1:${server.address().port} (tokens: mock-delivery, mock-preview)`);
}
