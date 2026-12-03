import { z } from 'astro/zod';
import type {
    BlockDefinition,
    ContentTypeDefinition,
    Field,
    Fields,
    GlobalDefinition,
} from '../schema/types.js';
import type { InferEntry, InferGlobal, RichTextDoc } from '../schema/infer.js';
import { contentFields } from '../schema/seo.js';

/*
 * Zod schemas for the resolved data (after resolve.ts), built with Astro's own zod
 * instance. The static types come from schema/infer.ts; the zod schemas only have
 * to accept exactly those shapes.
 */

const richTextDoc = z.custom<RichTextDoc>(
    (value) =>
        typeof value === 'object' &&
        value !== null &&
        (value as { type?: unknown }).type === 'doc',
    { message: 'Expected a rich text document' },
);

const asset = z.object({
    id: z.string(),
    url: z.string(),
    filename: z.string(),
    mimeType: z.string(),
    width: z.number().nullable(),
    height: z.number().nullable(),
    alt: z.string(),
    focalPoint: z.object({ x: z.number(), y: z.number() }).nullable(),
});

const link = z.union([
    z
        .object({
            type: z.literal('entry'),
            entry: z.string(),
            anchor: z.string().optional(),
            newTab: z.boolean().optional(),
            href: z.string().nullable(),
        })
        .loose(),
    z
        .object({
            type: z.literal('url'),
            url: z.string(),
            newTab: z.boolean().optional(),
            href: z.string(),
        })
        .loose(),
]);

const reference = z.object({
    id: z.string(),
    collection: z.string(),
    url: z.string().nullable(),
});

function fieldsShape(
    fields: Fields,
    blocks: Map<string, BlockDefinition>,
): Record<string, z.ZodType> {
    return Object.fromEntries(
        Object.entries(fields).map(([name, field]) => [name, fieldSchema(field, blocks)]),
    );
}

export function fieldsSchema(
    fields: Fields,
    blocks: Map<string, BlockDefinition>,
): z.ZodType {
    return z.object(fieldsShape(fields, blocks));
}

function nullableUnless(field: Field, schema: z.ZodType): z.ZodType {
    const hasDefault = 'default' in field && field.default !== undefined;

    return hasDefault || field.required ? schema : schema.nullable();
}

export function fieldSchema(field: Field, blocks: Map<string, BlockDefinition>): z.ZodType {
    switch (field.type) {
        case 'text':
        case 'textarea':
            return nullableUnless(field, z.string());
        case 'number':
            return nullableUnless(field, z.number());
        case 'boolean':
            return z.boolean();
        case 'date':
        case 'time':
            return field.default !== undefined ? z.string() : z.string().nullable();
        case 'select': {
            const values = field.options.map((option) =>
                typeof option === 'string' ? option : option.value,
            );

            return nullableUnless(field, z.enum(values as [string, ...string[]]));
        }
        case 'richtext':
            return nullableUnless(field, richTextDoc);
        case 'asset':
            return asset.nullable();
        case 'link':
            return link.nullable();
        case 'group':
            return fieldsSchema(field.fields, blocks);
        case 'list':
            return z.array(
                z.object({ _key: z.string(), ...fieldsShape(field.fields, blocks) }),
            );
        case 'blocks': {
            const names = field.allowed
                ? field.allowed.map((block) => (typeof block === 'string' ? block : block.name))
                : [...blocks.keys()];
            const members = names
                .map((name) => blocks.get(name))
                .filter((block): block is BlockDefinition => block !== undefined)
                .map((block) =>
                    z.object({
                        _type: z.literal(block.name),
                        _key: z.string(),
                        ...fieldsShape(block.fields, blocks),
                    }),
                );

            if (members.length === 0) return z.array(z.never());
            if (members.length === 1) return z.array(members[0]!);

            return z.array(
                z.discriminatedUnion(
                    '_type',
                    members as [(typeof members)[number], ...(typeof members)[number][]],
                ),
            );
        }
        case 'reference':
            return field.multiple ? z.array(reference) : reference.nullable();
    }
}

const entryBase = {
    id: z.string(),
    locale: z.string(),
    version: z.number(),
    schemaVersion: z.number(),
    updatedAt: z.coerce.date(),
};

export function entrySchema<C extends ContentTypeDefinition>(
    type: C,
    blocks: Map<string, BlockDefinition>,
    pageTypes: readonly string[] = [],
): z.ZodType<InferEntry<C>> {
    return z.object({
        ...entryBase,
        type: z.literal(type.name),
        translationGroup: z.string().nullable(),
        title: z.string(),
        slug: z.string(),
        parent: z.string().nullable(),
        url: type.routable ? z.string() : z.null(),
        content: fieldsSchema(contentFields(type, pageTypes), blocks),
        system: z.enum(['notFound']).nullable(),
        translations: z.array(z.object({ locale: z.string(), id: z.string(), url: z.string().nullable() })),
        fallbacks: z.array(z.object({ locale: z.string(), url: z.string() })),
    }) as unknown as z.ZodType<InferEntry<C>>;
}

export function globalSchema<G extends GlobalDefinition>(
    global: G,
    blocks: Map<string, BlockDefinition>,
): z.ZodType<InferGlobal<G>> {
    return z.object({
        ...entryBase,
        name: z.literal(global.name),
        fallback: z.boolean(),
        content: fieldsSchema(global.fields, blocks),
    }) as unknown as z.ZodType<InferGlobal<G>>;
}
