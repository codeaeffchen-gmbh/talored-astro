import type {
    AssetOptions,
    BlockDefinition,
    BlocksOptions,
    BooleanOptions,
    ContentTypeDefinition,
    DateOptions,
    Fields,
    GlobalDefinition,
    GroupOptions,
    LinkOptions,
    ListOptions,
    NumberOptions,
    ReferenceOptions,
    RichTextOptions,
    SelectOptions,
    TaloredConfig,
    TextOptions,
} from './types.js';

/* eslint-disable @typescript-eslint/no-empty-object-type */

/**
 * Field helpers. Options are kept as literal types (`const` type parameters), so
 * `required: true`, select options and allowed blocks flow into the data types.
 */
export const f = {
    text: <const O extends TextOptions = {}>(options?: O) =>
        ({ type: 'text', ...options }) as { type: 'text' } & O,
    textarea: <const O extends TextOptions = {}>(options?: O) =>
        ({ type: 'textarea', ...options }) as { type: 'textarea' } & O,
    richtext: <const O extends RichTextOptions = {}>(options?: O) =>
        ({ type: 'richtext', ...options }) as { type: 'richtext' } & O,
    number: <const O extends NumberOptions = {}>(options?: O) =>
        ({ type: 'number', ...options }) as { type: 'number' } & O,
    boolean: <const O extends BooleanOptions = {}>(options?: O) =>
        ({ type: 'boolean', ...options }) as { type: 'boolean' } & O,
    date: <const O extends DateOptions = {}>(options?: O) =>
        ({ type: 'date', ...options }) as { type: 'date' } & O,
    select: <const O extends SelectOptions>(options: O) =>
        ({ type: 'select', ...options }) as { type: 'select' } & O,
    asset: <const O extends AssetOptions = {}>(options?: O) =>
        ({ type: 'asset', ...options }) as { type: 'asset' } & O,
    link: <const O extends LinkOptions = {}>(options?: O) =>
        ({ type: 'link', ...options }) as { type: 'link' } & O,
    group: <const O extends GroupOptions>(options: O) =>
        ({ type: 'group', ...options }) as { type: 'group' } & O,
    list: <const O extends ListOptions>(options: O) =>
        ({ type: 'list', ...options }) as { type: 'list' } & O,
    blocks: <const O extends BlocksOptions = {}>(options?: O) =>
        ({ type: 'blocks', ...options }) as { type: 'blocks' } & O,
    reference: <const O extends ReferenceOptions = {}>(options?: O) =>
        ({ type: 'reference', ...options }) as { type: 'reference' } & O,
};

export function defineBlock<const N extends string, const F extends Fields>(
    definition: Omit<BlockDefinition<N, F>, 'kind'>,
): BlockDefinition<N, F> {
    return { kind: 'block', ...definition };
}

export function defineContentType<
    const N extends string,
    const F extends Fields,
    const R extends boolean = false,
>(
    definition: Omit<ContentTypeDefinition<N, F, R>, 'kind' | 'routable'> & {
        routable?: R;
    },
): ContentTypeDefinition<N, F, R> {
    return {
        kind: 'contentType',
        ...definition,
        routable: (definition.routable ?? false) as R,
    };
}

export function defineGlobal<const N extends string, const F extends Fields>(
    definition: Omit<GlobalDefinition<N, F>, 'kind'>,
): GlobalDefinition<N, F> {
    return { kind: 'global', ...definition };
}

/** The `talored.config.ts` of a site: every content type and global it uses. */
export function defineConfig<
    const C extends readonly ContentTypeDefinition[],
    const G extends readonly GlobalDefinition[] = readonly [],
>(config: TaloredConfig<C, G>): TaloredConfig<C, G> {
    return config;
}
