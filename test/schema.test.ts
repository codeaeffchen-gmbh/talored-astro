import { describe, expect, it } from 'vitest';
import { defineBlock, defineConfig, defineContentType, f, toSchemaJson, SchemaDefinitionError } from '../src/schema/index.js';
import config from './fixtures/config.js';

describe('toSchemaJson', () => {
    const json = toSchemaJson(config);

    it('produces format version 1 with blocks found in blocks fields', () => {
        expect(json.formatVersion).toBe(1);
        expect(json.blocks.map((block) => block.name)).toEqual(['hero', 'richText', 'faq']);
        expect(json.contentTypes.map((type) => type.name)).toEqual(['page', 'blogPost', 'teamMember']);
        expect(json.globals.map((global) => global.name)).toEqual(['settings']);
    });

    it('serialises fields exactly, keeping their order and leaving out undefined keys', () => {
        const hero = json.blocks[0]!;

        expect(hero).toEqual({
            name: 'hero',
            label: 'Hero',
            fields: {
                headline: { type: 'text', label: 'Headline', required: true, max: 80 },
                tagline: { type: 'textarea', label: 'Tagline' },
                image: { type: 'asset', label: 'Image', accept: 'image/*' },
                background: {
                    type: 'select',
                    label: 'Background',
                    options: ['peach', 'yellow', 'lime', 'blue', 'lavender'].map((value) => ({ value, label: value })),
                    default: 'lavender',
                },
                buttonText: { type: 'text', label: 'Button text' },
                buttonLink: { type: 'link', label: 'Button link' },
            },
        });
        expect(Object.keys(hero.fields)).toEqual(['headline', 'tagline', 'image', 'background', 'buttonText', 'buttonLink']);
    });

    it('serialises content types, routing, nested and block fields', () => {
        const [page, blogPost, teamMember] = json.contentTypes;

        expect(page).toEqual({
            name: 'page',
            label: 'Page',
            routable: true,
            path: '/{slug}',
            fields: { body: { type: 'blocks', label: 'Content', allowed: ['hero', 'richText', 'faq'] } },
        });
        expect(blogPost!.fields.author).toEqual({ type: 'reference', label: 'Author', to: ['teamMember'] });
        expect(teamMember).toEqual({
            name: 'teamMember',
            label: 'Team member',
            routable: false,
            fields: { role: { type: 'text', label: 'Role' }, bio: { type: 'textarea', label: 'Bio' } },
        });
        expect(json.blocks[2]!.fields.items).toEqual({
            type: 'list',
            label: 'Questions',
            min: 1,
            fields: {
                question: { type: 'text', label: 'Question', required: true },
                answer: { type: 'richtext', label: 'Answer', marks: ['bold', 'italic', 'link'], nodes: ['paragraph', 'bulletList'] },
            },
        });
    });

    it('keeps select options given as objects and fills the label', () => {
        const block = defineBlock({
            name: 'x',
            fields: { size: f.select({ options: [{ value: 's', label: 'Small' }, { value: 'm' }], renamedFrom: 'format' }) },
        });
        const out = toSchemaJson(defineConfig({ blocks: [block], contentTypes: [] }));

        expect(out.blocks[0]!.fields.size).toEqual({
            type: 'select',
            options: [{ value: 's', label: 'Small' }, { value: 'm', label: 'm' }],
            renamedFrom: 'format',
        });
    });

    it('is plain JSON', () => {
        expect(JSON.parse(JSON.stringify(json))).toEqual(json);
    });
});

describe('local validation', () => {
    it('rejects routable types without a {slug} path, unknown references and duplicate names', () => {
        const broken = defineConfig({
            contentTypes: [
                defineContentType({ name: 'page', routable: true, path: '/pages', fields: {} }),
                defineContentType({ name: 'post', fields: { author: f.reference({ to: ['person'] }) } }),
                defineContentType({ name: 'post', fields: { _secret: f.text() } }),
            ],
        });

        expect(() => toSchemaJson(broken)).toThrowError(SchemaDefinitionError);
        expect(() => toSchemaJson(broken)).toThrowError(/contains \{slug\}[\s\S]*unknown content type "person"[\s\S]*used twice[\s\S]*field names must match/);
    });

    it('rejects two different blocks with the same name', () => {
        const a = defineBlock({ name: 'hero', fields: {} });
        const b = defineBlock({ name: 'hero', fields: { x: f.text() } });

        expect(() =>
            toSchemaJson(defineConfig({ contentTypes: [defineContentType({ name: 'page', fields: { body: f.blocks({ allowed: [a, b] }) } })] })),
        ).toThrowError(/Two different blocks are named "hero"/);
    });

    it('sends tree: true for page trees and rejects it on non-routable types', () => {
        const json = toSchemaJson(
            defineConfig({ contentTypes: [defineContentType({ name: 'page', routable: true, tree: true, path: '/{slug}', fields: {} })] }),
        );

        expect(json.contentTypes[0]).toEqual({ name: 'page', routable: true, tree: true, path: '/{slug}', fields: {} });
        expect(() => toSchemaJson(defineConfig({ contentTypes: [defineContentType({ name: 'team', tree: true, fields: {} })] }))).toThrowError(
            /only routable content types can be a page tree/,
        );
    });
});
