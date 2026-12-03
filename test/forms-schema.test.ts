import { describe, expect, expectTypeOf, it } from 'vitest';
import {
    contentFields,
    defineConfig,
    defineContentType,
    defineForm,
    f,
    formFields,
    pageTypesOf,
    toSchemaJson,
    SchemaDefinitionError,
} from '../src/schema/index.js';
import type { InferEntry, ResolvedReference } from '../src/index.js';
import { conformance } from './fixtures/forms.js';

const page = defineContentType({ name: 'page', routable: true, path: '/{slug}', fields: { intro: f.text() } });
const post = defineContentType({ name: 'post', routable: true, path: '/blog/{slug}', fields: {} });
const member = defineContentType({ name: 'member', fields: { name: f.text() } });

describe('formFields()', () => {
    for (const item of conformance.injectedFields) {
        it(`matches the CMS: ${item.name}`, () => {
            expect(formFields(item.fieldTypes, item.pageTypes)).toEqual(item.expected);
        });
    }
});

describe('defineForm()', () => {
    it('defaults to "form" with all nine field types and no own fields', () => {
        const form = defineForm();

        expect(form).toMatchObject({ kind: 'contentType', name: 'form', label: 'Form', routable: false, fields: {} });
        expect(form.form.fieldTypes).toEqual(['text', 'email', 'phone', 'textarea', 'select', 'checkbox', 'radio', 'date', 'number']);
    });

    it('is pushed with form.fieldTypes and without the CMS fields', () => {
        const form = defineForm({ fieldTypes: ['textarea', 'email'], fields: { intro: f.textarea({ label: 'Intro' }) } });
        const json = toSchemaJson(defineConfig({ contentTypes: [page, member, form] }));

        expect(json.contentTypes[2]).toEqual({
            name: 'form',
            label: 'Form',
            routable: false,
            form: { fieldTypes: ['textarea', 'email'] },
            fields: { intro: { type: 'textarea', label: 'Intro' } },
        });
    });

    it('rejects built-in field names', () => {
        expect(() => defineForm({ fields: { recipients: f.text() } })).toThrow(/built-in field/);
    });

    it('delivers the CMS fields after its own, with the routable types for the privacy page', () => {
        const form = defineForm({ fields: { intro: f.text() } });
        const config = defineConfig({ contentTypes: [page, member, post, form] });
        const fields = contentFields(form, pageTypesOf(config));

        expect(Object.keys(fields)).toEqual(['intro', 'fields', 'privacy', 'recipients', 'subject', 'submitLabel', 'successMessage']);
        expect(fields.privacy).toMatchObject({ fields: { page: { type: 'reference', to: ['page', 'post'] } } });
        expect(contentFields(form)).not.toHaveProperty('seo');
    });

    it('types form entries', () => {
        const form = defineForm({ fields: { intro: f.text() } });
        type Form = InferEntry<typeof form>;

        expectTypeOf<Form['content']['intro']>().toEqualTypeOf<string | null>();
        expectTypeOf<Form['content']['fields'][number]['label']>().toEqualTypeOf<string>();
        expectTypeOf<Form['content']['fields'][number]['key']>().toEqualTypeOf<string | null>();
        expectTypeOf<Form['content']['fields'][number]['options'][number]['label']>().toEqualTypeOf<string>();
        expectTypeOf<Form['content']['privacy']['page']>().toEqualTypeOf<ResolvedReference | null>();
        expectTypeOf<Form['content']['submitLabel']>().toEqualTypeOf<string>();
        expectTypeOf<Form['content']['recipients'][number]['email']>().toEqualTypeOf<string>();
        expectTypeOf<Form['url']>().toEqualTypeOf<null>();
    });
});

describe('validateConfig() for forms', () => {
    const push = (contentTypes: Parameters<typeof defineConfig>[0]['contentTypes']) => () => toSchemaJson(defineConfig({ contentTypes }));

    it('allows one form type only', () => {
        expect(push([defineForm(), defineForm({ name: 'other' })])).toThrow(/Only one content type can be a form type/);
    });

    it('rejects unknown, duplicate and missing field types', () => {
        const bad = { ...defineForm(), form: { fieldTypes: ['text', 'text', 'file'] } } as unknown as ReturnType<typeof defineForm>;

        expect(push([bad])).toThrow(SchemaDefinitionError);
        expect(push([bad])).toThrow(/unknown form field type "file"/);
        expect(push([bad])).toThrow(/lists a type twice/);
        expect(push([defineForm({ fieldTypes: [] })])).toThrow(/at least one field type/);
    });

    it('rejects routable form types and reserved fields', () => {
        const routable = { ...defineForm(), routable: true, path: '/forms/{slug}' } as unknown as ReturnType<typeof defineForm>;
        const reserved = { ...defineForm(), fields: { privacy: f.text() } } as unknown as ReturnType<typeof defineForm>;

        expect(push([routable])).toThrow(/can't be routable/);
        expect(push([reserved])).toThrow(/"privacy" is reserved on form types/);
    });
});
