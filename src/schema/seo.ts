import { f } from './fields.js';
import { formFields } from './form.js';
import type { ContentTypeDefinition, Fields } from './types.js';

/**
 * The SEO group every routable content type has (docs/schema-format.md, *SEO*).
 * The CMS adds it; the repo never defines or pushes it. These definitions mirror
 * the CMS's, so the loader can resolve and type `content.seo`.
 */
export const seoFields = {
    title: f.text({ label: 'Meta title', max: 120 }),
    description: f.textarea({ label: 'Meta description', max: 320 }),
    image: f.asset({ label: 'Social image', accept: 'image/*' }),
    noindex: f.boolean({ label: 'Hide from search engines' }),
    canonical: f.link({ label: 'Canonical URL' }),
};

export type SeoFields = typeof seoFields;

export const SEO_FIELD = 'seo';

export const seoField = f.group({ label: 'SEO', fields: seoFields });

/**
 * The fields of a content type as delivered: its own, plus `seo` when routable,
 * plus the form builder's fields for form types (`pageTypes`: the routable
 * content types of the config, the privacy page may be one of them).
 */
export function contentFields(type: ContentTypeDefinition, pageTypes: readonly string[] = []): Fields {
    if (type.form) return { ...type.fields, ...formFields(type.form.fieldTypes, pageTypes) };

    return type.routable ? { ...type.fields, [SEO_FIELD]: seoField } : type.fields;
}

/** Names of the routable content types of a config, in config order. */
export function pageTypesOf(config: { contentTypes: readonly ContentTypeDefinition[] }): string[] {
    return config.contentTypes.filter((type) => type.routable).map((type) => type.name);
}
