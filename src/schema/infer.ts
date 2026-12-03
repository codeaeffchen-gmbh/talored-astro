import type { SeoFields } from './seo.js';
import type {
    BlockDefinition,
    ContentTypeDefinition,
    Field,
    Fields,
    GlobalDefinition,
    SelectOption,
} from './types.js';

/* Data types of content as the loader hands it to Astro (after resolution). */

export interface RichTextMark {
    type: string;
    attrs?: Record<string, unknown>;
}

export interface RichTextNode {
    type: string;
    attrs?: Record<string, unknown>;
    content?: RichTextNode[];
    marks?: RichTextMark[];
    text?: string;
}

export interface RichTextDoc {
    type: 'doc';
    content?: RichTextNode[];
}

/** A `link` field after resolution: `href` is the URL to render. */
export type ResolvedLink =
    | {
          type: 'entry';
          entry: string;
          anchor?: string;
          newTab?: boolean;
          /** URL of the entry (incl. `#anchor`); null when the target is missing or not routable. */
          href: string | null;
      }
    | { type: 'url'; url: string; newTab?: boolean; href: string };

/** A `reference` field after resolution. Pass it to `getEntry(ref.collection, ref.id)`. */
export interface ResolvedReference<C extends string = string> {
    id: string;
    collection: C;
    /** null for non-routable content types. */
    url: string | null;
}

/**
 * An `asset` field after resolution. `url` is the file in the CMS (signed, stable);
 * pass the asset to `<TaloredImage>` (or `src`/`width`/`height` to astro:assets'
 * `<Image>`) so it is downloaded and optimised at build time.
 */
export interface ResolvedAsset {
    id: string;
    url: string;
    filename: string;
    mimeType: string;
    /** Pixels; null for files without dimensions (PDF, SVG without size). */
    width: number | null;
    height: number | null;
    /** Alt text from the asset library ('' when none was set). */
    alt: string;
    /** 0..1 from the left / top: keep this spot visible when cropping. */
    focalPoint: { x: number; y: number } | null;
}

type HasDefault<F> = F extends { default: unknown } ? true : false;
type IsRequired<F> = F extends { required: true } ? true : false;

/** Required or defaulted → never null (the loader fills in an empty value and warns). */
type NonNullWhen<F, T> =
    HasDefault<F> extends true
        ? T
        : IsRequired<F> extends true
          ? T
          : T | null;

type OptionValue<O> = O extends string
    ? O
    : O extends { value: infer V extends string }
      ? V
      : never;

type SelectValue<F> = F extends { options: readonly (infer O extends SelectOption)[] }
    ? OptionValue<O>
    : string;

type BlockOf<A> = A extends BlockDefinition<infer N, infer BF>
    ? { _type: N; _key: string } & InferFields<BF>
    : A extends string
      ? { _type: A; _key: string; [field: string]: unknown }
      : never;

type BlocksValue<F> = F extends { allowed: readonly (infer A)[] }
    ? BlockOf<A>
    : { _type: string; _key: string; [field: string]: unknown };

type ReferenceTarget<F> = F extends { to: readonly (infer T extends string)[] }
    ? T
    : string;

type ReferenceValue<F> = F extends { multiple: true }
    ? ResolvedReference<ReferenceTarget<F>>[]
    : ResolvedReference<ReferenceTarget<F>> | null;

export type InferField<F extends Field> = F extends { type: 'text' | 'textarea' }
    ? NonNullWhen<F, string>
    : F extends { type: 'richtext' }
      ? NonNullWhen<F, RichTextDoc>
      : F extends { type: 'number' }
        ? NonNullWhen<F, number>
        : F extends { type: 'boolean' }
          ? boolean
          : F extends { type: 'date' | 'time' }
            ? HasDefault<F> extends true
                ? string
                : string | null
            : F extends { type: 'select' }
              ? NonNullWhen<F, SelectValue<F>>
              : F extends { type: 'asset' }
                ? ResolvedAsset | null
                : F extends { type: 'link' }
                  ? ResolvedLink | null
                  : F extends { type: 'group'; fields: infer GF extends Fields }
                    ? InferFields<GF>
                    : F extends { type: 'list'; fields: infer LF extends Fields }
                      ? ({ _key: string } & InferFields<LF>)[]
                      : F extends { type: 'blocks' }
                        ? BlocksValue<F>[]
                        : F extends { type: 'reference' }
                          ? ReferenceValue<F>
                          : unknown;

export type InferFields<F extends Fields> = {
    [K in keyof F]: InferField<F[K]>;
};

/** `content.seo` of routable content types (added by the CMS). */
export type SeoData = InferFields<SeoFields>;

/** Another entry of the same translation group in this build (`entry.data.translations`). */
export interface TranslationData {
    locale: string;
    id: string;
    /** Route path like `entry.data.url` (no base); null when it has no URL in this state. */
    url: string | null;
}

/**
 * A locale without a translation, at whose URL this (default-locale) entry is
 * rendered too (space setting "fall back to the default language").
 */
export interface FallbackData {
    locale: string;
    url: string;
}

/** `entry.data` of a content type collection. */
export interface EntryData<
    N extends string = string,
    F extends Fields = Fields,
    R extends boolean = boolean,
> {
    id: string;
    type: N;
    locale: string;
    translationGroup: string | null;
    title: string;
    slug: string;
    /** Parent entry ID (page trees); null at the top level and for other types. */
    parent: string | null;
    /** Computed by the CMS. Always set for routable types. */
    url: R extends true ? string : null;
    content: R extends true ? InferFields<F> & { seo: SeoData } : InferFields<F>;
    /** `notFound`: the 404 page of its locale (build it as `404.html`, never index it). */
    system: 'notFound' | null;
    /** The other translations in this build, ordered by locale. */
    translations: TranslationData[];
    /** Only default-locale entries, only with the fallback setting: extra URLs to render this entry at. */
    fallbacks: FallbackData[];
    version: number;
    schemaVersion: number;
    updatedAt: Date;
}

/** `entry.data` of a global collection (entry ID = locale). */
export interface GlobalData<N extends string = string, F extends Fields = Fields> {
    id: string;
    name: N;
    /** Locale of the content: the default locale when this is a fallback. */
    locale: string;
    /** No global in this locale: the default locale's is used (space setting "fall back to the default language"). */
    fallback: boolean;
    content: InferFields<F>;
    version: number;
    schemaVersion: number;
    updatedAt: Date;
}

export type InferEntry<C> =
    C extends ContentTypeDefinition<infer N, infer F, infer R>
        ? EntryData<N, F, R>
        : never;

export type InferGlobal<G> =
    G extends GlobalDefinition<infer N, infer F> ? GlobalData<N, F> : never;

export type InferBlock<B> =
    B extends BlockDefinition<infer N, infer F>
        ? { _type: N; _key: string } & InferFields<F>
        : never;
