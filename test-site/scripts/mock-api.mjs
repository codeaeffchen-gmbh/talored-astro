/**
 * A tiny stand-in for the Talored Delivery API (shapes from openapi/v1.yaml), so the
 * site can be built without the CMS. Tokens:
 *   mock-delivery  → release 2 (published content)
 *   mock-preview   → revision 9 (drafts: one more page, changed headline)
 * Two locales (de, en: the home page and the 404 page are translated; the
 * space falls back to German for the rest), a main menu, site settings, two redirects
 * and a contact form on the home page (the draft adds a phone field).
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
    homeEn: '01JMOCKHOMEEN00000000000000',
    notFound: '01JMOCKNOTFOUND000000000000',
    notFoundEn: '01JMOCKNOTFOUNDEN0000000000',
    logo: '01JMOCKLOGO0000000000000000',
    photo: '01JMOCKPHOTO000000000000000',
    form: '01JMOCKFORM0000000000000000',
};

// Files the mock serves (signed like real CMS file URLs; the signature must never reach the built site).
const files = {
    'brot.svg': ['image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#c8843a"/></svg>')],
    'logo.svg': ['image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="30" fill="#3b2a1a"/></svg>')],
    'brot.png': ['image/png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')],
};
const at = '2026-12-02T10:00:00Z';
const base = { locale: 'de', translationGroup: null, parent: null, schemaVersion: 1, updatedAt: at, system: null, translations: [], fallbacks: [] };
const seo = (overrides = {}) => ({ seo: { title: null, description: null, image: null, noindex: false, canonical: null, ...overrides } });
const hero = (key, headline) => ({ _type: 'hero', _key: key, headline, tagline: null, image: null, background: 'lavender', buttonText: null, buttonLink: null });
const doc = (...content) => ({ type: 'doc', content });
const p = (...content) => ({ type: 'paragraph', content });
const field = (key, type, label, fieldKey, extra = {}) => ({ _key: key, type, label, key: fieldKey, placeholder: null, help: null, required: false, options: [], ...extra });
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
            translationGroup: 'home',
            translations: [{ locale: 'en', id: ids.homeEn, url: '/en' }],
            version: drafts ? 3 : 2,
            content: {
                ...seo({ description: 'Frisches Brot aus Kronach.' }),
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
                    { _type: 'contactForm', _key: 'cf1', heading: 'Schreiben Sie uns', form: ids.form },
                ],
            },
        },
        { ...base, id: ids.about, type: 'page', title: 'Über uns', slug: 'ueber-uns', url: '/ueber-uns', fallbacks: [{ locale: 'en', url: '/en/ueber-uns' }], version: 1, content: { ...seo(), body: [hero('h', 'Seit 1921')] } },
        { ...base, id: ids.homeEn, type: 'page', locale: 'en', title: 'Home', slug: '', url: '/en', translationGroup: 'home', translations: [{ locale: 'de', id: ids.home, url: '/' }], version: 1, content: { ...seo(), body: [hero('e', 'Freshly baked')] } },
        { ...base, id: ids.notFound, type: 'page', title: 'Seite nicht gefunden', slug: '404', url: '/404', system: 'notFound', translationGroup: 'nf', translations: [{ locale: 'en', id: ids.notFoundEn, url: '/en/404' }], version: 1, content: { ...seo(), body: [hero('n', 'Diese Seite gibt es nicht')] } },
        { ...base, id: ids.notFoundEn, type: 'page', locale: 'en', title: 'Page not found', slug: '404', url: '/en/404', system: 'notFound', translationGroup: 'nf', translations: [{ locale: 'de', id: ids.notFound, url: '/404' }], version: 1, content: { ...seo(), body: [hero('m', 'This page does not exist')] } },
        {
            ...base,
            id: ids.post,
            type: 'blogPost',
            title: 'Neues Brot',
            slug: 'neues-brot',
            url: '/blog/neues-brot',
            fallbacks: [{ locale: 'en', url: '/en/blog/neues-brot' }],
            version: 1,
            content: { ...seo(), date: '2026-11-30', excerpt: 'Ab Montag im Regal.', body: doc(p(t('Zurück zur '), t('Startseite', [{ type: 'link', attrs: { entry: ids.home } }]))), author: ids.ada },
        },
        {
            ...base,
            id: ids.form,
            type: 'form',
            title: 'Kontakt',
            slug: 'kontakt',
            url: null,
            version: drafts ? 2 : 1,
            content: {
                fields: [
                    field('f1', 'text', 'Name', 'name', { required: true }),
                    field('f2', 'email', 'E-Mail', 'eMail', { required: true, placeholder: 'name@beispiel.de' }),
                    ...(drafts ? [field('f6', 'phone', 'Telefon', 'telefon')] : []),
                    field('f3', 'select', 'Thema', 'thema', { options: [{ _key: 'o1', label: 'Bestellung' }, { _key: 'o2', label: 'Sonstiges' }] }),
                    field('f4', 'textarea', 'Nachricht', 'nachricht', { required: true, help: 'Wir antworten innerhalb eines Tages.' }),
                    field('f5', 'checkbox', 'Newsletter abonnieren', 'newsletter'),
                ],
                privacy: { label: 'Ich stimme zu, dass meine Angaben zur Beantwortung meiner Anfrage verwendet werden.', page: ids.about },
                recipients: [{ _key: 'r1', email: 'info@baeckerei.example' }],
                subject: null,
                submitLabel: 'Absenden',
                successMessage: 'Danke! Wir melden uns bald.',
            },
        },
        { ...base, id: ids.ada, type: 'teamMember', title: 'Ada', slug: 'ada', url: null, version: 1, content: { role: 'Bäckermeisterin', bio: null } },
    ];

    if (drafts) {
        list.push({ ...base, id: ids.draft, type: 'page', title: 'Neu', slug: 'neu', url: '/neu', version: 1, content: { ...seo(), body: [{ ...hero('n', 'Nur im Entwurf'), background: 'lime' }] } });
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
    ...['de', 'en'].map((locale) => ({
        id: `01JMOCKMENU${locale.toUpperCase()}00000000000000`,
        name: 'mainMenu',
        locale,
        version: 1,
        schemaVersion: 1,
        updatedAt: at,
        content: {
            items: [
                { _key: 'm1', label: locale === 'de' ? 'Über uns' : 'About', link: { type: 'entry', entry: ids.about }, children: [] },
                { _key: 'm2', label: 'Blog', link: { type: 'entry', entry: ids.post }, children: [{ _key: 'm3', label: 'Instagram', link: { type: 'url', url: 'https://instagram.com/baeckerei', newTab: true } }] },
            ],
        },
    })),
    {
        id: '01JMOCKSITE0000000000000000',
        name: 'site',
        locale: 'de',
        version: 1,
        schemaVersion: 1,
        updatedAt: at,
        content: {
            name: 'Bäckerei Demo',
            organizationType: 'Bakery',
            description: null,
            logo: ids.logo,
            defaultImage: ids.photo,
            phone: '+49 9261 1234',
            email: null,
            address: { street: 'Marktplatz 1', postalCode: '96317', city: 'Kronach', region: null, country: 'DE' },
            geo: { latitude: 50.2412, longitude: 11.3279 },
            openingHours: [
                { _key: 'a', day: 'Monday', opens: '06:00', closes: '18:00' },
                { _key: 'b', day: 'Tuesday', opens: '06:00', closes: '18:00' },
                { _key: 'c', day: 'Sunday', opens: '08:00', closes: '11:00' },
            ],
            socialProfiles: [{ _key: 's', url: 'https://instagram.com/baeckerei' }],
            priceRange: '€',
        },
    },
];

const redirects = [
    { from: '/alte-seite', to: '/ueber-uns', status: 301 },
    { from: '/en/old', to: '/en', status: 301 },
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
        return [200, { data: { id: '01JMOCKSPACE000000000000000', name: 'Bakery Website (mock)', siteUrl: 'https://baeckerei.example', missingTranslations: 'defaultLocale', hosting: 'apache', defaultLocale: 'de', locales: ['de', 'en'], release: { number: RELEASE, publishedAt: at }, revision: scope === 'preview' ? REVISION : null, schemaVersion: 1, token: { scope }, forms: { delivery: 'php', spamProtection: 'honeypot', recaptchaSiteKey: null, endpoint: `http://${request.headers.host ?? '127.0.0.1'}/v1/forms` } } }];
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
    if (url.pathname === '/v1/redirects') return [200, { data: redirects, meta: pin }];

    if (url.pathname === '/v1/assets') {
        // SVGs are downloaded into the build as they are, the PNG is optimised by astro:assets.
        const origin = `http://${request.headers.host ?? '127.0.0.1'}`;
        const asset = (id, filename, width, height, alt) => ({
            id,
            filename,
            mimeType: files[filename][0],
            size: files[filename][1].length,
            width,
            height,
            alt,
            focalPoint: null,
            hash: '0'.repeat(64),
            url: `${origin}/files/${id.toLowerCase()}/${filename}?signature=mock-secret-signature`,
            published: true,
            updatedAt: at,
        });
        const all = [
            asset('01JMOCKASSET000000000000000', 'brot.svg', 160, 90, 'Ein Brot'),
            asset(ids.logo, 'logo.svg', 64, 64, 'Logo'),
            asset(ids.photo, 'brot.png', 1, 1, 'Brot im Ofen'),
        ];
        const wanted = (url.searchParams.get('ids') ?? '').split(',');
        const data = all.filter((item) => wanted.includes(item.id));

        return [200, { data, meta: { page: 1, perPage: 100, total: data.length, lastPage: 1 } }];
    }

    return [404, { message: 'Not found.' }];
}

export function startMockApi(port = 0) {
    const server = createServer((request, response) => {
        const file = /^\/files\/[^/]+\/([^/?]+)$/.exec(new URL(request.url, 'http://mock').pathname);

        if (file && files[file[1]] && new URL(request.url, 'http://mock').searchParams.get('signature') === 'mock-secret-signature') {
            response.writeHead(200, { 'Content-Type': files[file[1]][0] });
            response.end(files[file[1]][1]);

            return;
        }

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
