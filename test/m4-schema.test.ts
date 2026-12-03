import { describe, expect, expectTypeOf, it } from 'vitest';
import {
    defineConfig,
    defineContentType,
    defineGlobal,
    defineMenu,
    defineSiteSettings,
    f,
    toSchemaJson,
    SchemaDefinitionError,
} from '../src/schema/index.js';
import type { InferEntry, InferGlobal, ResolvedAsset, ResolvedLink } from '../src/index.js';

const page = defineContentType({
    name: 'page',
    routable: true,
    tree: true,
    path: '/{slug}',
    fields: { intro: f.text() },
});

const post = defineContentType({
    name: 'post',
    routable: true,
    path: '/blog/{slug}',
    structuredData: 'BlogPosting',
    jsonLd: (entry: { title: string }) => ({ '@type': 'Thing', name: entry.title }),
    fields: { date: f.date({ required: true }) },
});

describe('M4 schema helpers', () => {
    it('adds the time field type', () => {
        const hours = defineGlobal({ name: 'hours', fields: { opens: f.time({ default: '08:00' }), closes: f.time() } });
        const json = toSchemaJson(defineConfig({ contentTypes: [], globals: [hours] }));

        expect(json.globals[0]!.fields).toEqual({ opens: { type: 'time', default: '08:00' }, closes: { type: 'time' } });
        expectTypeOf<InferGlobal<typeof hours>['content']['opens']>().toEqualTypeOf<string>();
        expectTypeOf<InferGlobal<typeof hours>['content']['closes']>().toEqualTypeOf<string | null>();
        expect(() => toSchemaJson({ contentTypes: [], globals: [defineGlobal({ name: 'x', fields: { t: f.time({ default: '25:00' }) } })] })).toThrow(/time like/);
    });

    it('builds menus with nested items down to maxDepth', () => {
        const menu = defineMenu({ name: 'mainMenu', label: 'Main navigation', maxDepth: 3, itemFields: { highlight: f.boolean() } });
        const json = toSchemaJson(defineConfig({ contentTypes: [], globals: [menu] })).globals[0]!;
        const level1 = (json.fields.items as unknown as { fields: Record<string, { type: string; fields?: Record<string, unknown> }> }).fields;
        const level2 = (level1.children!.fields as Record<string, { type: string; fields?: Record<string, unknown> }>);
        const level3 = level2.children!.fields as Record<string, unknown>;

        expect(json.menu).toEqual({ maxDepth: 3 });
        expect(Object.keys(level1)).toEqual(['label', 'link', 'highlight', 'children']);
        expect(level1.label).toEqual({ type: 'text', label: 'Label', required: true });
        expect(level1.link).toEqual({ type: 'link', label: 'Link', required: true });
        expect(Object.keys(level3)).toEqual(['label', 'link', 'highlight']);

        type Menu = InferGlobal<typeof menu>['content'];
        expectTypeOf<Menu['items'][number]['label']>().toEqualTypeOf<string>();
        expectTypeOf<Menu['items'][number]['link']>().toEqualTypeOf<ResolvedLink | null>();
        expectTypeOf<Menu['items'][number]['children'][number]['children'][number]['highlight']>().toEqualTypeOf<boolean>();

        const flat = defineMenu({ name: 'footer', maxDepth: 1 });
        expect(Object.keys((flat.fields.items as { fields: object }).fields)).toEqual(['label', 'link']);
        expect(() => defineMenu({ name: 'x', maxDepth: 5 as 4 })).toThrow(/maxDepth/);
        expect(() => defineMenu({ name: 'x', itemFields: { children: f.text() } })).toThrow(/built-in/);
    });

    it('builds the site settings global', () => {
        const settings = defineSiteSettings({ businessTypes: ['Bakery'], fields: { claim: f.text() } });
        const json = toSchemaJson(defineConfig({ contentTypes: [], globals: [settings] })).globals[0]!;

        expect(json).toMatchObject({ name: 'settings', label: 'Site settings', siteSettings: true });
        expect(Object.keys(json.fields)).toEqual([
            'name', 'organizationType', 'description', 'logo', 'defaultImage', 'phone', 'email', 'address', 'geo', 'openingHours', 'socialProfiles', 'priceRange', 'claim',
        ]);
        expect(json.fields.organizationType).toMatchObject({ options: [{ value: 'Organization' }, { value: 'LocalBusiness' }, { value: 'Bakery' }], default: 'Organization' });
        expect((json.fields.openingHours as unknown as { fields: Record<string, unknown> }).fields).toMatchObject({ opens: { type: 'time' }, closes: { type: 'time' } });

        type Settings = InferGlobal<typeof settings>['content'];
        expectTypeOf<Settings['organizationType']>().toEqualTypeOf<'Organization' | 'LocalBusiness' | 'Bakery'>();
        expectTypeOf<Settings['logo']>().toEqualTypeOf<ResolvedAsset | null>();
        expectTypeOf<Settings['claim']>().toEqualTypeOf<string | null>();
        expect(() => defineSiteSettings({ fields: { name: f.text() } })).toThrow(/built-in/);
        expect(() => toSchemaJson({ contentTypes: [], globals: [settings, defineSiteSettings({ name: 'more' })] })).toThrow(/Only one global/);
    });

    it('never pushes the built-in seo group or jsonLd functions', () => {
        const json = toSchemaJson(defineConfig({ contentTypes: [page, post] }));

        expect(Object.keys(json.contentTypes[0]!.fields)).toEqual(['intro']);
        expect(json.contentTypes[1]).toMatchObject({ structuredData: 'BlogPosting' });
        expect(JSON.stringify(json)).not.toContain('jsonLd');
        expect(JSON.stringify(json)).not.toContain('"seo"');
    });

    it('types content.seo on routable types only', () => {
        const member = defineContentType({ name: 'member', fields: { role: f.text() } });

        expectTypeOf<InferEntry<typeof page>['content']['seo']['title']>().toEqualTypeOf<string | null>();
        expectTypeOf<InferEntry<typeof page>['content']['seo']['noindex']>().toEqualTypeOf<boolean>();
        expectTypeOf<InferEntry<typeof page>['content']['seo']['image']>().toEqualTypeOf<ResolvedAsset | null>();
        expectTypeOf<InferEntry<typeof page>['system']>().toEqualTypeOf<'notFound' | null>();
        expectTypeOf<keyof InferEntry<typeof member>['content']>().toEqualTypeOf<'role'>();
    });

    it('rejects a seo field and structuredData where they do not belong', () => {
        const own = defineContentType({ name: 'page', routable: true, path: '/{slug}', fields: { seo: f.text() } });
        const notRoutable = defineContentType({ name: 'member', structuredData: 'Article', fields: {} });

        expect(() => toSchemaJson({ contentTypes: [own] })).toThrow(SchemaDefinitionError);
        expect(() => toSchemaJson({ contentTypes: [own] })).toThrow(/"seo" is reserved/);
        expect(() => toSchemaJson({ contentTypes: [notRoutable] })).toThrow(/structuredData needs a routable/);
        // seo is fine on non-routable types (no built-in group there).
        expect(() => toSchemaJson({ contentTypes: [defineContentType({ name: 'member', fields: { seo: f.text() } })] })).not.toThrow();
    });
});
