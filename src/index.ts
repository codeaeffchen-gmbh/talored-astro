/*
 * Pure helpers usable anywhere (pages, components, Node). The loader lives in
 * `@talored/astro/loader`, schema helpers in `@talored/astro/schema`, components in
 * `@talored/astro/components`.
 */
export { urlToParams, routeParams } from './routes.js';
export type {
    RichTextDoc,
    RichTextNode,
    RichTextMark,
    ResolvedLink,
    ResolvedReference,
    ResolvedAsset,
    EntryData,
    GlobalData,
    InferEntry,
    InferGlobal,
    InferBlock,
    InferFields,
} from './schema/infer.js';
