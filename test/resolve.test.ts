import { describe, expect, it } from 'vitest';
import { resolveFields, type ResolveContext } from '../src/loader/resolve.js';
import { collectBlocks } from '../src/schema/index.js';
import config, { blogPost, page, settings } from './fixtures/config.js';
import { assets, entries, ids } from './fixtures/api.js';

function context(warnings: string[], extra: Partial<ResolveContext> = {}): ResolveContext {
    return {
        assets: new Map(assets().map((asset) => [asset.id, asset])),
        ...extra,
        index: new Map(entries().map((entry) => [entry.id, { type: entry.type, url: entry.url, title: entry.title }])),
        blocks: new Map(collectBlocks(config).map((block) => [block.name, block])),
        label: 'page "Startseite" (home)',
        warn: (message) => warnings.push(message),
    };
}

describe('resolveFields', () => {
    it('adds hrefs to links and rich text links, and wraps assets', () => {
        const warnings: string[] = [];
        const content = resolveFields(page.fields, entries()[0]!.content, context(warnings)) as any;
        const [hero, text] = content.body;

        expect(hero.buttonLink).toEqual({ type: 'entry', entry: ids.about, anchor: 'team', href: '/ueber-uns#team' });
        expect(hero.image).toEqual({
            id: ids.asset,
            url: assets()[0]!.url,
            filename: 'brot.jpg',
            mimeType: 'image/jpeg',
            width: 1600,
            height: 900,
            alt: 'Ein Brot',
            focalPoint: { x: 0.5, y: 0.25 },
        });
        expect(text.body.content[0].content[1].marks[0].attrs).toEqual({ entry: ids.post, href: '/blog/neues-brot' });
        expect(warnings).toEqual([]);
    });

    it('adds the base to site URLs (preview builds under /_preview), not to external ones', () => {
        const content = resolveFields(page.fields, entries()[0]!.content, context([], { base: '/_preview/' })) as any;
        const [hero, text] = content.body;

        expect(hero.buttonLink.href).toBe('/_preview/ueber-uns#team');
        expect(text.body.content[0].content[1].marks[0].attrs.href).toBe('/_preview/blog/neues-brot');

        const links = resolveFields(
            page.fields,
            { body: [{ _type: 'hero', _key: 'a', headline: 'x', buttonLink: { type: 'url', url: 'https://example.com/' } }] },
            context([], { base: '/_preview' }),
        ) as any;

        expect(links.body[0].buttonLink.href).toBe('https://example.com/');
    });

    it('resolves rich text images and warns about assets the build cannot see', () => {
        const warnings: string[] = [];
        const doc = {
            type: 'doc',
            content: [
                { type: 'image', attrs: { asset: ids.asset } },
                { type: 'image', attrs: { asset: 'missing', alt: 'x' } },
            ],
        };
        const content = resolveFields(blogPost.fields, { date: '2026-01-01', body: doc }, context(warnings)) as any;

        expect(content.body.content[0].attrs).toEqual({ asset: ids.asset, src: assets()[0]!.url, width: 1600, height: 900, alt: 'Ein Brot' });
        expect(content.body.content[1].attrs.src).toBeNull();
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain('asset missing');
    });

    it('resolves references to { id, collection, url }', () => {
        const content = resolveFields(blogPost.fields, entries()[2]!.content, context([])) as any;

        expect(content.author).toEqual({ id: ids.ada, collection: 'teamMember', url: null });
    });

    it('turns broken links and references into warnings with the field path', () => {
        const warnings: string[] = [];
        const content = resolveFields(
            page.fields,
            {
                body: [
                    { _type: 'hero', _key: 'a', headline: 'Hi', buttonLink: { type: 'entry', entry: ids.draftOnly } },
                    { _type: 'hero', _key: 'b', headline: 'Hi', buttonLink: { type: 'entry', entry: ids.ada } },
                ],
            },
            context(warnings),
        ) as any;

        expect(content.body[0].buttonLink.href).toBeNull();
        expect(content.body[1].buttonLink.href).toBeNull();
        expect(warnings).toEqual([
            `page "Startseite" (home): field \`body.0.buttonLink\` links to entry ${ids.draftOnly}, which is not part of this build (not published, or deleted).`,
            'page "Startseite" (home): field `body.1.buttonLink` links to teamMember "Ada", which has no URL (not routable).',
        ]);

        const post = resolveFields(blogPost.fields, { date: '2026-01-01', author: ids.draftOnly }, context(warnings)) as any;

        expect(post.author).toBeNull();
        expect(warnings.at(-1)).toMatch(/field `author` references entry/);
    });

    it('applies defaults, fills required fields with empty values and warns', () => {
        const warnings: string[] = [];
        const content = resolveFields(page.fields, { body: [{ _type: 'hero', _key: 'x' }] }, context(warnings)) as any;

        expect(content.body[0]).toMatchObject({ headline: '', tagline: null, background: 'lavender', image: null, buttonLink: null });
        expect(warnings).toEqual([
            'page "Startseite" (home): required field `body.0.headline` has no value (added after the content was written?); using an empty value.',
        ]);
    });

    it('skips blocks the local schema does not allow and drops orphaned fields', () => {
        const warnings: string[] = [];
        const content = resolveFields(
            page.fields,
            { body: [{ _type: 'gallery', _key: 'g' }, { _type: 'faq', _key: 'f', items: [{ question: 'Q?', old: 1 }] }], orphan: true },
            context(warnings),
        ) as any;

        expect(content).toEqual({
            body: [{ _type: 'faq', _key: 'f', heading: null, items: [{ _key: '0', question: 'Q?', answer: null }] }],
        });
        expect(warnings).toEqual(['page "Startseite" (home): block `body.0` of type "gallery" is not allowed here by the local schema; skipped.']);
    });

    it('uses the first option for a required select without value', () => {
        const warnings: string[] = [];
        const content = resolveFields(settings.fields, { companyName: 'X', openingHours: [{ _key: 'k', day: 'someday' }] }, context(warnings)) as any;

        expect(content.openingHours).toEqual([{ _key: 'k', day: 'mon', from: null, to: null }]);
        expect(warnings).toHaveLength(2);
    });
});
