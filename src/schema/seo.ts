import { f } from './fields.js';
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

/** The fields of a content type as delivered: its own, plus `seo` when routable. */
export function contentFields(type: ContentTypeDefinition): Fields {
    return type.routable ? { ...type.fields, [SEO_FIELD]: seoField } : type.fields;
}
