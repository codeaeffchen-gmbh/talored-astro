import type {
    BlockDefinition,
    BlocksField,
    Field,
    Fields,
    ReferenceField,
    SelectField,
} from '../schema/types.js';
import type { ApiAsset } from '../api/client.js';
import type { ResolvedAsset, RichTextDoc, RichTextNode } from '../schema/infer.js';

export interface IndexedEntry {
    type: string;
    url: string | null;
    title: string;
}

export interface ResolveContext {
    /** Every entry of the snapshot by ID (all content types). */
    index: Map<string, IndexedEntry>;
    /** All blocks of the config by name. */
    blocks: Map<string, BlockDefinition>;
    /** e.g. `page "Home" (01J…)`, used in warnings. */
    label: string;
    warn: (message: string) => void;
    /** Assets used by the content (`GET /v1/assets`), by ID. */
    assets?: Map<string, ApiAsset>;
    /**
     * Astro's `base` (e.g. `/_preview` for preview builds): added to the URLs the
     * site links to (`href`, reference `url`). Entry URLs (`entry.data.url`) stay
     * as they are: they are route paths, and Astro adds the base to routes itself.
     */
    base?: string;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const join = (path: string, key: string | number) =>
    path === '' ? String(key) : `${path}.${key}`;

/**
 * Turns API content (raw IDs) into the data the site renders: defaults and empty
 * values for required fields, `href` on links, resolved references and rich text
 * links. Problems become build warnings, never errors.
 */
export function resolveFields(
    fields: Fields,
    value: unknown,
    context: ResolveContext,
    path = '',
): Json {
    const source = isObject(value) ? value : {};
    const result: Json = {};

    for (const [name, field] of Object.entries(fields)) {
        result[name] = resolveField(field, source[name], context, join(path, name));
    }

    return result;
}

export function resolveField(
    field: Field,
    value: unknown,
    context: ResolveContext,
    path: string,
): unknown {
    if ((value === undefined || value === null) && 'default' in field && field.default !== undefined) {
        value = field.default;
    }

    switch (field.type) {
        case 'text':
        case 'textarea':
            return typeof value === 'string'
                ? value
                : emptyRequired(field, '', context, path);
        case 'number':
            return typeof value === 'number'
                ? value
                : emptyRequired(field, 0, context, path);
        case 'boolean':
            return typeof value === 'boolean' ? value : false;
        case 'date':
        case 'time':
            // No sensible empty value: null even when required (like asset, link).
            return typeof value === 'string' ? value : null;
        case 'select':
            return resolveSelect(field, value, context, path);
        case 'richtext':
            return isObject(value) && value.type === 'doc'
                ? resolveRichText(value as unknown as RichTextDoc, context, path)
                : emptyRequired(field, { type: 'doc', content: [] }, context, path);
        case 'asset':
            return resolveAsset(
                typeof value === 'string' ? value : isObject(value) && typeof value.id === 'string' ? value.id : null,
                context,
                path,
            );
        case 'link':
            return resolveLink(value, context, path);
        case 'group':
            return resolveFields(field.fields, value, context, path);
        case 'list':
            return (Array.isArray(value) ? value : []).map((item, index) => ({
                _key: isObject(item) && typeof item._key === 'string' ? item._key : String(index),
                ...resolveFields(field.fields, item, context, join(path, index)),
            }));
        case 'blocks':
            return resolveBlocks(field, value, context, path);
        case 'reference':
            return resolveReference(field, value, context, path);
    }
}

function emptyRequired<T>(
    field: Field,
    empty: T,
    context: ResolveContext,
    path: string,
): T | null {
    if (!field.required) return null;

    context.warn(
        `${context.label}: required field \`${path}\` has no value (added after the content was written?); using an empty value.`,
    );

    return empty;
}

function resolveSelect(
    field: SelectField,
    value: unknown,
    context: ResolveContext,
    path: string,
): string | null {
    const values = field.options.map((option) =>
        typeof option === 'string' ? option : option.value,
    );

    if (typeof value === 'string' && values.includes(value)) return value;

    if (typeof value === 'string') {
        context.warn(
            `${context.label}: field \`${path}\` has the value "${value}", which is not an option of the local schema (push the schema?).`,
        );
    }

    if (field.default !== undefined && values.includes(field.default)) return field.default;

    return values[0] !== undefined ? emptyRequired(field, values[0], context, path) : null;
}

function entryUrl(
    id: string,
    anchor: unknown,
    context: ResolveContext,
    path: string,
): string | null {
    const target = context.index.get(id);

    if (!target) {
        context.warn(
            `${context.label}: field \`${path}\` links to entry ${id}, which is not part of this build (not published, or deleted).`,
        );

        return null;
    }

    if (target.url === null) {
        context.warn(
            `${context.label}: field \`${path}\` links to ${target.type} "${target.title}", which has no URL (not routable).`,
        );

        return null;
    }

    const url = withBase(target.url, context);

    return typeof anchor === 'string' && anchor !== '' ? `${url}#${anchor}` : url;
}

/** `/ueber-uns` → `/_preview/ueber-uns` when the site is built with a base; other URLs unchanged. */
export function withBase(url: string, context: Pick<ResolveContext, 'base'>): string {
    const base = (context.base ?? '').replace(/\/+$/, '');

    if (base === '' || !url.startsWith('/') || url.startsWith('//') || url === base || url.startsWith(`${base}/`)) {
        return url;
    }

    return url === '/' ? `${base}/` : `${base}${url}`;
}

function resolveAsset(id: string | null, context: ResolveContext, path: string): ResolvedAsset | null {
    if (id === null || id === '') return null;

    const asset = context.assets?.get(id);

    if (!asset) {
        context.warn(
            `${context.label}: field \`${path}\` uses asset ${id}, which is not part of this build (deleted, or only used by unpublished content).`,
        );

        return null;
    }

    return {
        id: asset.id,
        url: asset.url,
        filename: asset.filename,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
        alt: asset.alt ?? '',
        focalPoint: asset.focalPoint,
    };
}

function resolveLink(value: unknown, context: ResolveContext, path: string): Json | null {
    if (!isObject(value)) return null;

    if (value.type === 'entry' && typeof value.entry === 'string') {
        return { ...value, href: entryUrl(value.entry, value.anchor, context, path) };
    }

    if (value.type === 'url' && typeof value.url === 'string') {
        return { ...value, href: withBase(value.url, context) };
    }

    context.warn(`${context.label}: field \`${path}\` has a link the loader does not understand; ignored.`);

    return null;
}

function resolveBlocks(
    field: BlocksField,
    value: unknown,
    context: ResolveContext,
    path: string,
): Json[] {
    const allowed = field.allowed?.map((block) => (typeof block === 'string' ? block : block.name));
    const blocks: Json[] = [];

    (Array.isArray(value) ? value : []).forEach((item, index) => {
        const itemPath = join(path, index);
        const type = isObject(item) ? item._type : undefined;
        const block = typeof type === 'string' ? context.blocks.get(type) : undefined;

        if (!isObject(item) || typeof type !== 'string' || !block || (allowed && !allowed.includes(type))) {
            context.warn(
                `${context.label}: block \`${itemPath}\` of type "${String(type)}" is not allowed here by the local schema; skipped.`,
            );

            return;
        }

        blocks.push({
            _type: type,
            _key: typeof item._key === 'string' ? item._key : String(index),
            ...resolveFields(block.fields, item, context, itemPath),
        });
    });

    return blocks;
}

function resolveReference(
    field: ReferenceField,
    value: unknown,
    context: ResolveContext,
    path: string,
): unknown {
    const one = (id: unknown, itemPath: string) => {
        if (typeof id !== 'string' || id === '') return null;

        const target = context.index.get(id);

        if (!target) {
            context.warn(
                `${context.label}: field \`${itemPath}\` references entry ${id}, which is not part of this build (not published, or deleted).`,
            );

            return null;
        }

        if (field.to && !field.to.includes(target.type)) {
            context.warn(
                `${context.label}: field \`${itemPath}\` references a ${target.type}, but only ${field.to.join(', ')} are allowed; skipped.`,
            );

            return null;
        }

        return { id, collection: target.type, url: target.url === null ? null : withBase(target.url, context) };
    };

    if (field.multiple) {
        return (Array.isArray(value) ? value : [])
            .map((id, index) => one(id, join(path, index)))
            .filter((reference) => reference !== null);
    }

    return one(Array.isArray(value) ? value[0] : value, path);
}

function resolveRichText(doc: RichTextDoc, context: ResolveContext, path: string): RichTextDoc {
    const walk = (node: RichTextNode): RichTextNode => {
        const next: RichTextNode = { ...node };

        if (node.marks) {
            next.marks = node.marks.map((mark) => {
                if (mark.type !== 'link' || typeof mark.attrs?.entry !== 'string') return mark;

                return {
                    ...mark,
                    attrs: {
                        ...mark.attrs,
                        href: entryUrl(mark.attrs.entry, mark.attrs.anchor, context, path),
                    },
                };
            });
        }

        if (node.type === 'image') {
            const id = typeof node.attrs?.asset === 'string' ? node.attrs.asset : null;
            const asset = resolveAsset(id, context, path);

            if (!asset) return { type: 'image', attrs: { ...node.attrs, src: null } };

            next.attrs = {
                ...node.attrs,
                src: asset.url,
                width: asset.width,
                height: asset.height,
                alt: typeof node.attrs?.alt === 'string' && node.attrs.alt !== '' ? node.attrs.alt : asset.alt,
            };
        }

        if (node.content) next.content = node.content.map(walk);

        return next;
    };

    return walk(doc as RichTextNode) as RichTextDoc;
}
